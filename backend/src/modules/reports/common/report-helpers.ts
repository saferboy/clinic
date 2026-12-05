import { Prisma, PrismaClient } from '@prisma/client';
import { NON_BILLABLE_STATUSES } from '../../../common/finance/visit-finance';

type Db = PrismaClient | Prisma.TransactionClient;

const D = (v: Prisma.Decimal | number | string | null | undefined) => new Prisma.Decimal(v ?? 0);

/** Hisobotlarda hisobga olinadigan visitlar sharti (o'chirilmagan, CANCELLED/NO_SHOW emas) */
export const billableVisitWhere = (extra: Prisma.VisitWhereInput = {}): Prisma.VisitWhereInput => ({
  deleted_at: null,
  status: { notIn: NON_BILLABLE_STATUSES },
  ...extra,
});

/**
 * Davr bo'yicha pul oqimi — To'lovlar sahifasi (payments/summary) bilan bir xil formula:
 * - kirim  = Payment INCOME + ClientPaid (mijoz/oldindan to'lov) + OtherPaid INCOME
 * - chiqim = Payment OUTCOME (qaytarish) + OtherPaid OUTCOME (xarajat)
 * Avansdan visitga yo'naltirish yangi pul yaratmaydi (ClientPaid qatori visitga bog'lanadi), shuning uchun ikki marta sanalmaydi.
 * doctorId berilsa — faqat shu shifokor visitlariga bog'langan to'lovlar (OtherPaid kirmaydi).
 */
export async function computeCashFlow(
  prisma: Db,
  dateRange: Prisma.DateTimeFilter,
  doctorId?: number,
) {
  const visitFilter = doctorId ? { visit: { doctor_id: doctorId } } : {};
  const [payIn, payOut, clientPaid, otherIn, otherOut] = await Promise.all([
    prisma.payment.aggregate({
      where: { payment_date: dateRange, payment_type: 'INCOME', deleted_at: null, ...visitFilter },
      _sum: { amount: true },
    }),
    prisma.payment.aggregate({
      where: { payment_date: dateRange, payment_type: 'OUTCOME', deleted_at: null, ...visitFilter },
      _sum: { amount: true },
    }),
    prisma.clientPaid.aggregate({
      where: { payment_date: dateRange, deleted_at: null, ...visitFilter },
      _sum: { amount: true },
    }),
    doctorId
      ? Promise.resolve({ _sum: { amount: null } })
      : prisma.otherPaid.aggregate({
          where: { payment_date: dateRange, type: 'INCOME', deleted_at: null },
          _sum: { amount: true },
        }),
    doctorId
      ? Promise.resolve({ _sum: { amount: null } })
      : prisma.otherPaid.aggregate({
          where: { payment_date: dateRange, type: 'OUTCOME', deleted_at: null },
          _sum: { amount: true },
        }),
  ]);

  const paymentIncome = money(payIn._sum.amount);
  const prepaidIncome = money(clientPaid._sum.amount);
  const otherIncome = money(otherIn._sum.amount);
  const refunds = money(payOut._sum.amount);
  const otherOutcome = money(otherOut._sum.amount);
  const totalIncome = paymentIncome + prepaidIncome + otherIncome;
  const totalOutcome = refunds + otherOutcome;

  return { paymentIncome, prepaidIncome, otherIncome, refunds, otherOutcome, totalIncome, totalOutcome, profit: totalIncome - totalOutcome };
}

export interface CommissionResult {
  /** doctor_id → komissiya */
  byDoctor: Map<number, Prisma.Decimal>;
  /** visit_id → komissiya */
  byVisit: Map<number, Prisma.Decimal>;
  /** `${doctor_id}:${service_id}` → komissiya */
  byDoctorService: Map<string, Prisma.Decimal>;
}

/**
 * Shifokor komissiyalarini hisoblash (N+1 so'rovlarsiz).
 *
 * - Faqat hisobga olinadigan visitlar (o'chirilmagan, CANCELLED/NO_SHOW emas) va o'chirilmagan visit_services
 * - FIXED: value × quantity
 * - PERCENT: VisitService.total (tarixiy summa, joriy Service.price emas) × value / 100
 * - ServiceUser qatorlari bir marta yuklanadi va `${service_id}:${user_id}` kaliti bo'yicha Map'ga joylanadi
 */
export async function computeCommissions(
  prisma: Db,
  visitWhere: Prisma.VisitWhereInput,
): Promise<CommissionResult> {
  const visitServices = await prisma.visitService.findMany({
    where: {
      deleted_at: null,
      service_id: { not: null },
      visit: billableVisitWhere({ doctor_id: { not: null }, ...visitWhere }),
    },
    select: {
      visit_id: true,
      service_id: true,
      quantity: true,
      total: true,
      visit: { select: { doctor_id: true } },
    },
  });

  const result: CommissionResult = {
    byDoctor: new Map(),
    byVisit: new Map(),
    byDoctorService: new Map(),
  };
  if (visitServices.length === 0) return result;

  const serviceIds = [...new Set(visitServices.map((vs) => vs.service_id!))];
  const doctorIds = [...new Set(visitServices.map((vs) => vs.visit!.doctor_id!))];

  const serviceUsers = await prisma.serviceUser.findMany({
    where: {
      service_id: { in: serviceIds },
      user_id: { in: doctorIds },
      status: 'ACTIVE',
      deleted_at: null,
    },
    select: { service_id: true, user_id: true, type: true, value: true },
  });
  const suMap = new Map(serviceUsers.map((su) => [`${su.service_id}:${su.user_id}`, su]));

  const add = <K>(map: Map<K, Prisma.Decimal>, key: K, v: Prisma.Decimal) =>
    map.set(key, (map.get(key) ?? D(0)).plus(v));

  for (const vs of visitServices) {
    const doctorId = vs.visit!.doctor_id!;
    const su = suMap.get(`${vs.service_id}:${doctorId}`);
    if (!su) continue;

    let c: Prisma.Decimal;
    if (su.type === 'FIXED') {
      c = D(su.value).times(vs.quantity);
    } else {
      c = D(vs.total).times(su.value).dividedBy(100);
    }

    add(result.byDoctor, doctorId, c);
    if (vs.visit_id) add(result.byVisit, vs.visit_id, c);
    add(result.byDoctorService, `${doctorId}:${vs.service_id}`, c);
  }

  return result;
}

/** Decimal → 2 xonali number (faqat javob uchun) */
export const money = (v: Prisma.Decimal | null | undefined): number =>
  v ? v.toDecimalPlaces(2).toNumber() : 0;

export interface RoomUsageItem {
  roomId: number;
  roomName: string;
  roomNumber: string | null;
  usageCount: number;
  totalMinutes: number;
  /** totalMinutes / davr daqiqalari × 100 (≤ 100) */
  occupancyRate: number;
}

export interface RoomUsageResult {
  periodMinutes: number;
  totalRooms: number;
  usedRooms: number;
  totalUsage: number;
  totalMinutes: number;
  /** Barcha faol xonalar bo'yicha o'rtacha bandlik (%) */
  averageOccupancyRate: number;
  rooms: RoomUsageItem[];
}

/**
 * Xona bandligini VisitRoom.started_at/ended_at bo'yicha hisoblash.
 *
 * - ended_at null → hozirgi vaqt (xona hali band)
 * - har bir interval davr chegarasiga qirqiladi
 * - usageCount: davrda yaratilgan yoki davr bilan kesishgan VisitRoom qatorlari soni
 * - occupancyRate = minutes / davr daqiqalari × 100 (har xona uchun, ≤ 100)
 */
export async function computeRoomUsage(
  prisma: Db,
  start: Date,
  end: Date,
  includeAllRooms = false,
): Promise<RoomUsageResult> {
  const now = new Date();
  const periodMs = Math.max(end.getTime() - start.getTime(), 0);
  const periodMinutes = periodMs / 60000;

  const [activeRooms, visitRooms] = await Promise.all([
    prisma.room.findMany({
      where: { record_status: 'ACTIVE', deleted_at: null },
      select: { id: true, name: true, room_number: true },
    }),
    prisma.visitRoom.findMany({
      where: {
        deleted_at: null,
        room_id: { not: null },
        OR: [
          { created_at: { gte: start, lte: end } },
          {
            started_at: { not: null, lte: end },
            OR: [{ ended_at: null }, { ended_at: { gte: start } }],
          },
        ],
      },
      select: { room_id: true, started_at: true, ended_at: true },
    }),
  ]);

  const agg = new Map<number, { count: number; ms: number }>();
  for (const vr of visitRooms) {
    const item = agg.get(vr.room_id!) ?? { count: 0, ms: 0 };
    item.count += 1;
    if (vr.started_at) {
      const s = Math.max(vr.started_at.getTime(), start.getTime());
      const e = Math.min((vr.ended_at ?? now).getTime(), end.getTime());
      if (e > s) item.ms += e - s;
    }
    agg.set(vr.room_id!, item);
  }

  const roomInfo = new Map(activeRooms.map((r) => [r.id, r]));
  const missingIds = [...agg.keys()].filter((id) => !roomInfo.has(id));
  if (missingIds.length) {
    const extra = await prisma.room.findMany({
      where: { id: { in: missingIds } },
      select: { id: true, name: true, room_number: true },
    });
    extra.forEach((r) => roomInfo.set(r.id, r));
  }

  const ids = includeAllRooms ? [...new Set([...activeRooms.map((r) => r.id), ...agg.keys()])] : [...agg.keys()];

  const round1 = (n: number) => Math.round(n * 10) / 10;
  const rooms: RoomUsageItem[] = ids.map((id) => {
    const a = agg.get(id) ?? { count: 0, ms: 0 };
    const minutes = a.ms / 60000;
    const info = roomInfo.get(id);
    return {
      roomId: id,
      roomName: info?.name || "Noma'lum",
      roomNumber: info?.room_number ?? null,
      usageCount: a.count,
      totalMinutes: Math.round(minutes),
      occupancyRate: periodMinutes > 0 ? Math.min(round1((minutes / periodMinutes) * 100), 100) : 0,
    };
  });
  rooms.sort((a, b) => b.totalMinutes - a.totalMinutes || b.usageCount - a.usageCount);

  const totalMs = [...agg.values()].reduce((s, a) => s + a.ms, 0);
  const totalRooms = activeRooms.length;
  const averageOccupancyRate =
    totalRooms > 0 && periodMinutes > 0
      ? Math.min(round1((totalMs / 60000 / (periodMinutes * totalRooms)) * 100), 100)
      : 0;

  return {
    periodMinutes: Math.round(periodMinutes),
    totalRooms,
    usedRooms: agg.size,
    totalUsage: visitRooms.length,
    totalMinutes: Math.round(totalMs / 60000),
    averageOccupancyRate,
    rooms,
  };
}
