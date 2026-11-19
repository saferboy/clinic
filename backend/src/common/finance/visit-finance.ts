import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma, VisitStatus } from '@prisma/client';

/**
 * Tashrif va mijoz moliyaviy hisob-kitoblari uchun yagona joy.
 *
 * Qoidalar:
 * - Barcha summalar Prisma.Decimal bilan hisoblanadi (float xatolari yo'q)
 * - visit.total_amount = SUM(visit_services.total)
 * - visit.paid_amount  = SUM(payments INCOME) + SUM(client_paid) − SUM(payments OUTCOME)   (shu visit bo'yicha)
 * - visit.debt_amount  = total_amount − paid_amount
 * - client.balance = (barcha INCOME + ClientPaid − OUTCOME) − SUM(hisobga olinadigan visitlar total_amount)
 *   ya'ni musbat = avans (mijoz haqdor), manfiy = qarz.
 *   CANCELLED / NO_SHOW / o'chirilgan visitlar summasi hisobga olinmaydi (ularning to'lovi avansga aylanadi).
 * - Pul yozuvlari visit qatorini `SELECT ... FOR UPDATE` bilan bloklagan holda tranzaksiyada yaratiladi.
 */

export type Tx = Prisma.TransactionClient;

const D = (v: Prisma.Decimal | number | string | null | undefined) => new Prisma.Decimal(v ?? 0);

/** To'lovsiz (hisobga olinmaydigan) visit statuslari */
export const NON_BILLABLE_STATUSES: VisitStatus[] = ['CANCELLED', 'NO_SHOW'];

/**
 * Visit status o'tish qoidalari (texnik-hujjat §4.2).
 * DONE ga faqat qarz 0 bo'lganda o'tiladi (avtomatik ham).
 */
export const VISIT_TRANSITIONS: Record<VisitStatus, VisitStatus[]> = {
  SCHEDULED: ['IN_PROGRESS', 'COMPLETED', 'CANCELLED', 'NO_SHOW'],
  IN_PROGRESS: ['COMPLETED', 'CANCELLED'],
  COMPLETED: ['DONE'],
  DONE: [],
  CANCELLED: [],
  NO_SHOW: [],
};

export function assertTransition(from: VisitStatus, to: VisitStatus) {
  if (from === to) return;
  if (!VISIT_TRANSITIONS[from]?.includes(to)) {
    throw new BadRequestException(`Statusni ${from} → ${to} ga o'zgartirib bo'lmaydi`);
  }
}

/** Visit qatorini bloklash (parallel to'lovlarda poyga holatini oldini olish) */
export async function lockVisit(tx: Tx, visitId: number) {
  await tx.$queryRaw`SELECT id FROM visits WHERE id = ${visitId} FOR UPDATE`;
  const visit = await tx.visit.findUnique({ where: { id: visitId } });
  if (!visit || visit.deleted_at) {
    throw new NotFoundException('Visit topilmadi');
  }
  return visit;
}

/**
 * Visit summalarini qayta hisoblaydi va statusni moslaydi:
 * - COMPLETED va qarz ≤ 0 → DONE
 * - DONE va qarz > 0 (to'lov o'chirilgan) → COMPLETED
 */
export async function recalculateVisit(tx: Tx, visitId: number) {
  const [services, income, outcome, clientPaid, visit] = await Promise.all([
    tx.visitService.aggregate({ where: { visit_id: visitId, deleted_at: null }, _sum: { total: true } }),
    tx.payment.aggregate({
      where: { visit_id: visitId, deleted_at: null, payment_type: 'INCOME' },
      _sum: { amount: true },
    }),
    tx.payment.aggregate({
      where: { visit_id: visitId, deleted_at: null, payment_type: 'OUTCOME' },
      _sum: { amount: true },
    }),
    tx.clientPaid.aggregate({ where: { visit_id: visitId, deleted_at: null }, _sum: { amount: true } }),
    tx.visit.findUnique({ where: { id: visitId }, select: { status: true } }),
  ]);

  const total = D(services._sum.total);
  const paid = D(income._sum.amount).plus(D(clientPaid._sum.amount)).minus(D(outcome._sum.amount));
  const debt = total.minus(paid);

  let status: VisitStatus | undefined;
  if (visit?.status === 'COMPLETED' && debt.lte(0)) status = 'DONE';
  if (visit?.status === 'DONE' && debt.gt(0)) status = 'COMPLETED';

  return tx.visit.update({
    where: { id: visitId },
    data: {
      total_amount: total,
      paid_amount: paid,
      debt_amount: debt,
      ...(status ? { status } : {}),
      updated_at: new Date(),
    },
  });
}

/** Mijoz balansini hisoblaydi (saqlamaydi) */
export async function computeClientBalance(tx: Tx | Prisma.TransactionClient, clientId: number) {
  const [income, outcome, clientPaid, charges] = await Promise.all([
    tx.payment.aggregate({
      where: { client_id: clientId, deleted_at: null, payment_type: 'INCOME' },
      _sum: { amount: true },
      _count: { id: true },
    }),
    tx.payment.aggregate({
      where: { client_id: clientId, deleted_at: null, payment_type: 'OUTCOME' },
      _sum: { amount: true },
    }),
    tx.clientPaid.aggregate({
      where: { client_id: clientId, deleted_at: null },
      _sum: { amount: true },
      _count: { id: true },
    }),
    tx.visit.aggregate({
      where: { client_id: clientId, deleted_at: null, status: { notIn: NON_BILLABLE_STATUSES } },
      _sum: { total_amount: true, paid_amount: true, debt_amount: true },
    }),
  ]);

  const totalPaid = D(income._sum.amount);
  const totalRefund = D(outcome._sum.amount);
  const totalPrepaid = D(clientPaid._sum.amount);
  const totalCharged = D(charges._sum.total_amount);
  const balance = totalPaid.plus(totalPrepaid).minus(totalRefund).minus(totalCharged);

  return {
    balance,
    totalPaid,
    totalRefund,
    totalPrepaid,
    totalCharged,
    visitPaidAmount: D(charges._sum.paid_amount),
    visitDebtAmount: D(charges._sum.debt_amount),
    paymentCount: income._count.id,
    prepaidCount: clientPaid._count.id,
  };
}

export async function updateClientBalance(tx: Tx, clientId: number | null | undefined) {
  if (!clientId) return;
  const { balance } = await computeClientBalance(tx, clientId);
  await tx.client.update({ where: { id: clientId }, data: { balance, updated_at: new Date() } });
}

/**
 * Visitga pul qabul qilish mumkinligini tekshiradi va joriy qarzni qaytaradi
 * (visit bloklangan va qayta hisoblangan bo'lishi kerak).
 */
export function assertPayable(
  visit: { status: VisitStatus; debt_amount: Prisma.Decimal },
  amount: Prisma.Decimal | number,
) {
  if (NON_BILLABLE_STATUSES.includes(visit.status)) {
    throw new BadRequestException("Bekor qilingan yoki kelinmagan visitga to'lov qabul qilinmaydi");
  }
  const debt = D(visit.debt_amount);
  const amt = D(amount);
  if (amt.lte(0)) {
    throw new BadRequestException("To'lov summasi musbat bo'lishi kerak");
  }
  if (debt.lte(0)) {
    throw new BadRequestException("Visit to'liq to'langan, qarz qolmagan");
  }
  if (amt.gt(debt)) {
    throw new BadRequestException(`To'lov summasi qarzdan oshmasligi kerak. Joriy qarz: ${debt.toFixed(0)} so'm`);
  }
}
