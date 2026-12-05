import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, Visit, VisitStatus } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { buildXlsx } from '../../common/utils/excel.util';
import { CreateVisitDto } from './dto/create-visit.dto';
import {
  UpdateVisitDto,
  UpdateVisitStatusDto,
  AddVisitServiceDto,
  AssignVisitRoomDto,
  LinkVisitReferralDto,
  CreateVisitPaymentDto,
  UpdateVisitServiceDto,
} from './dto/update-visit.dto';
import {
  Tx,
  assertPayable,
  assertTransition,
  lockVisit,
  recalculateVisit,
  updateClientBalance,
} from '../../common/finance/visit-finance';

import { startOfDay, endOfDay } from '../../common/utils/date.util';
const visitSelect = {
  id: true,
  client_id: true,
  doctor_id: true,
  status: true,
  total_amount: true,
  paid_amount: true,
  debt_amount: true,
  description: true,
  visit_date: true,
  created_at: true,
  updated_at: true,
  deleted_at: true,
  registered_by: true,
  modified_by: true,
  client: {
    select: {
      id: true,
      full_name: true,
      phone: true,
      source: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  },
  doctor: {
    select: {
      id: true,
      full_name: true,
    },
  },
} satisfies Prisma.VisitSelect;

@Injectable()
export class VisitsService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Yangi visit yaratish
   */
  async create(dto: CreateVisitDto, userId: number) {
    // 1. Client mavjudligini tekshirish
    const client = await this.prisma.client.findUnique({
      where: { id: dto.client_id },
    });

    if (!client || client.deleted_at) {
      throw new NotFoundException('Mijoz topilmadi');
    }

    // 2. Doctor mavjudligini tekshirish (agar kiritilgan bo'lsa)
    if (dto.doctor_id) {
      await this.assertDoctor(dto.doctor_id);
    }

    // 3. Boshlang'ich status: faqat SCHEDULED yoki IN_PROGRESS
    const initialStatus = dto.status || 'SCHEDULED';
    if (!['SCHEDULED', 'IN_PROGRESS'].includes(initialStatus)) {
      throw new BadRequestException("Yangi visit faqat SCHEDULED yoki IN_PROGRESS statusida yaratiladi");
    }

    // 4. Xizmatlar: takrorlarni olib tashlash, faqat faol xizmatlar
    const serviceIds = [...new Set(dto.service_ids ?? [])];
    const services = serviceIds.length
      ? await this.prisma.service.findMany({
          where: { id: { in: serviceIds }, deleted_at: null, status: 'ACTIVE' },
        })
      : [];
    if (services.length !== serviceIds.length) {
      throw new NotFoundException("Ba'zi xizmatlar topilmadi yoki faol emas");
    }

    // 5. Hammasi bitta tranzaksiyada
    const visitId = await this.prisma.$transaction(async (tx) => {
      const visit = await tx.visit.create({
        data: {
          client_id: dto.client_id,
          doctor_id: dto.doctor_id,
          status: initialStatus,
          visit_date: dto.visit_date ? new Date(dto.visit_date) : new Date(),
          description: dto.description,
          total_amount: 0,
          paid_amount: 0,
          debt_amount: 0,
          registered_by: userId,
          modified_by: userId,
        },
      });

      if (dto.room_id) {
        await this.occupyRoom(tx, dto.room_id);
        await tx.visitRoom.create({
          data: {
            visit_id: visit.id,
            room_id: dto.room_id,
            status: initialStatus === 'IN_PROGRESS' ? 'IN_USE' : 'ASSIGNED',
            started_at: new Date(),
            registered_by: userId,
          },
        });
      }

      for (const service of services) {
        await tx.visitService.create({
          data: {
            visit_id: visit.id,
            service_id: service.id,
            price: service.price,
            quantity: 1,
            total: service.price,
            registered_by: userId,
          },
        });
      }

      await recalculateVisit(tx, visit.id);
      await updateClientBalance(tx, dto.client_id);
      return visit.id;
    });

    const updatedVisit = await this.prisma.visit.findUnique({
      where: { id: visitId },
      select: visitSelect,
    });

    return {
      success: true,
      message: 'Visit muvaffaqiyatli yaratildi',
      data: updatedVisit,
    };
  }

  /**
   * Visitlar ro'yxatini olish (pagination bilan)
   */
  /** Ro'yxat va eksport uchun umumiy filtr */
  private buildListWhere(query: any): Prisma.VisitWhereInput {
    const where: Prisma.VisitWhereInput = { deleted_at: null };

    // Client filter
    if (query.client_id) {
      where.client_id = Number(query.client_id);
    }

    // Doctor filter
    if (query.doctor_id) {
      where.doctor_id = Number(query.doctor_id);
    }

    // Status filter
    if (query.status) {
      where.status = query.status;
    }

    // Qidiruv: mijoz ismi yoki telefoni
    if (query.search && String(query.search).trim()) {
      const search = String(query.search).trim();
      where.client = {
        OR: [
          { full_name: { contains: search, mode: 'insensitive' } },
          { phone: { contains: search } },
        ],
      };
    }

    // Date range filter
    if (query.date_from || query.date_to) {
      where.visit_date = {
        gte: query.date_from ? startOfDay(query.date_from) : undefined,
        lt: query.date_to ? endOfDay(query.date_to) : undefined,
      };
    }

    return where;
  }

  async findMany(query: any) {
    const where = this.buildListWhere(query);

    // Pagination
    const page = parseInt(query.page) || 1;
    const limit = Math.min(parseInt(query.limit) || 20, 100);
    const skip = (page - 1) * limit;

    // Sorting
    const orderBy = {
      [['id', 'visit_date', 'created_at', 'status', 'total_amount', 'debt_amount'].includes(query.sortBy) ? query.sortBy : 'visit_date']:
        query.sortOrder === 'asc' ? 'asc' : 'desc',
    };

    const [data, total] = await Promise.all([
      this.prisma.visit.findMany({
        where,
        skip,
        take: limit,
        orderBy,
        select: {
          ...visitSelect,
          // Ro'yxatdagi "Xizmatlar" ustuni uchun (nomlar)
          visit_services: {
            where: { deleted_at: null },
            select: { id: true, service: { select: { id: true, name: true } } },
            orderBy: { id: 'asc' },
          },
          _count: {
            select: {
              visit_services: { where: { deleted_at: null } },
              payments: { where: { deleted_at: null } },
            },
          },
        },
      }),
      this.prisma.visit.count({ where }),
    ]);

    return {
      success: true,
      message: 'Visitlar ro\'yxati muvaffaqiyatli olindi',
      data,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNextPage: skip + limit < total,
        hasPrevPage: page > 1,
      },
    };
  }

  /**
   * Visitlarni Excel ga eksport (filtrlar findMany bilan bir xil, max 10 000 qator)
   */
  async exportAll(query: any): Promise<Buffer> {
    const where = this.buildListWhere(query);
    const visits = await this.prisma.visit.findMany({
      where,
      orderBy: { visit_date: 'desc' },
      take: 10_000,
      select: {
        ...visitSelect,
        visit_services: {
          where: { deleted_at: null },
          select: { service: { select: { name: true } } },
        },
      },
    });
    return buildXlsx(
      'Tashriflar',
      [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Sana', key: 'date', width: 18 },
        { header: 'Mijoz', key: 'client', width: 28 },
        { header: 'Telefon', key: 'phone', width: 16 },
        { header: 'Shifokor', key: 'doctor', width: 24 },
        { header: 'Xizmatlar', key: 'services', width: 40 },
        { header: 'Status', key: 'status', width: 14 },
        { header: 'Jami', key: 'total', width: 14 },
        { header: "To'langan", key: 'paid', width: 14 },
        { header: 'Qarz', key: 'debt', width: 14 },
      ],
      visits.map((v) => ({
        id: v.id,
        date: v.visit_date ? new Date(v.visit_date).toLocaleString('uz-UZ') : '',
        client: v.client?.full_name ?? '',
        phone: v.client?.phone ?? '',
        doctor: v.doctor?.full_name ?? '',
        services: v.visit_services.map((vs) => vs.service?.name).filter(Boolean).join(', '),
        status: v.status,
        total: Number(v.total_amount),
        paid: Number(v.paid_amount),
        debt: Number(v.debt_amount),
      })),
    );
  }

  /**
   * Bitta visitni olish
   */
  async findOne(id: number) {
    const visit = await this.prisma.visit.findUnique({
      where: { id },
      select: {
        ...visitSelect,
        visit_services: {
          where: { deleted_at: null },
          include: {
            service: {
              select: {
                id: true,
                name: true,
              },
            },
          },
        },
        visit_rooms: {
          where: { deleted_at: null },
          include: {
            room: {
              select: {
                id: true,
                name: true,
                room_number: true,
              },
            },
          },
        },
        visit_referrals: {
          where: { deleted_at: null },
          include: {
            referral: {
              select: {
                id: true,
                full_name: true,
                phone: true,
              },
            },
          },
        },
        payments: {
          where: { deleted_at: null },
          orderBy: { payment_date: 'desc' },
          take: 10,
        },
        _count: {
          select: {
            visit_services: { where: { deleted_at: null } },
            visit_rooms: { where: { deleted_at: null } },
            visit_referrals: { where: { deleted_at: null } },
            payments: { where: { deleted_at: null } },
          },
        },
      },
    });

    if (!visit || visit.deleted_at) {
      throw new NotFoundException('Visit topilmadi');
    }

    return {
      success: true,
      message: 'Visit ma\'lumotlari olindi',
      data: visit,
    };
  }

  /**
   * Visit yangilash (faqat doctor_id, visit_date, description)
   */
  async update(id: number, dto: UpdateVisitDto, userId: number) {
    const visit = await this.findRaw(id);

    if (['DONE', 'CANCELLED', 'NO_SHOW'].includes(visit.status)) {
      throw new BadRequestException("Yakunlangan yoki bekor qilingan visitni tahrirlab bo'lmaydi");
    }

    if (dto.doctor_id && dto.doctor_id !== visit.doctor_id) {
      await this.assertDoctor(dto.doctor_id);
    }

    const updated = await this.prisma.visit.update({
      where: { id },
      data: {
        doctor_id: dto.doctor_id,
        description: dto.description,
        visit_date: dto.visit_date ? new Date(dto.visit_date) : undefined,
        updated_at: new Date(),
        modified_by: userId,
      },
      select: visitSelect,
    });

    return {
      success: true,
      message: 'Visit muvaffaqiyatli yangilandi',
      data: updated,
    };
  }

  /**
   * Visit status o'zgartirish (state machine §4.2)
   */
  async updateStatus(id: number, dto: UpdateVisitStatusDto, userId: number) {
    const target = dto.status as VisitStatus;

    await this.prisma.$transaction(async (tx) => {
      const visit = await lockVisit(tx, id);
      assertTransition(visit.status, target);
      await this.applyStatus(tx, visit, target, userId);
    });

    const updated = await this.prisma.visit.findUnique({ where: { id }, select: visitSelect });

    return {
      success: true,
      message: 'Visit status muvaffaqiyatli o\'zgartirildi',
      data: updated,
    };
  }

  /**
   * Helper: Visitni raw formatda topish
   */
  private async findRaw(id: number): Promise<Visit> {
    const row = await this.prisma.visit.findUnique({
      where: { id },
    });
    if (!row || row.deleted_at) throw new NotFoundException('Visit topilmadi');
    return row;
  }

  /** Visitga xizmat qo'shish/o'zgartirish mumkin bo'lgan statuslar */
  private assertEditable(visit: Visit) {
    if (!['SCHEDULED', 'IN_PROGRESS'].includes(visit.status)) {
      throw new BadRequestException("Xizmatlarni faqat SCHEDULED yoki IN_PROGRESS visitda o'zgartirish mumkin");
    }
  }

  /**
   * Visitga xizmat qo'shish
   */
  async addService(visitId: number, dto: AddVisitServiceDto, userId: number) {
    const service = await this.prisma.service.findUnique({
      where: { id: dto.service_id },
    });

    if (!service || service.deleted_at || service.status !== 'ACTIVE') {
      throw new NotFoundException('Xizmat topilmadi yoki faol emas');
    }

    const visitService = await this.prisma.$transaction(async (tx) => {
      const visit = await lockVisit(tx, visitId);
      this.assertEditable(visit);

      const quantity = dto.quantity ?? 1;
      // price = 0 (bepul xizmat) ham ruxsat etiladi
      const price = dto.price !== undefined ? new Prisma.Decimal(dto.price) : service.price;

      const created = await tx.visitService.create({
        data: {
          visit_id: visitId,
          service_id: dto.service_id,
          price,
          quantity,
          total: price.mul(quantity),
          registered_by: userId,
        },
        include: {
          service: { select: { id: true, name: true } },
        },
      });

      await recalculateVisit(tx, visitId);
      await updateClientBalance(tx, visit.client_id);
      return created;
    });

    return {
      success: true,
      message: 'Xizmat muvaffaqiyatli qo\'shildi',
      data: visitService,
    };
  }

  /**
   * Visit xizmatini tahrirlash (miqdor/narx)
   */
  async updateService(visitId: number, visitServiceId: number, dto: UpdateVisitServiceDto, userId: number) {
    const updated = await this.prisma.$transaction(async (tx) => {
      const visit = await lockVisit(tx, visitId);
      this.assertEditable(visit);

      const line = await tx.visitService.findFirst({
        where: { id: visitServiceId, visit_id: visitId, deleted_at: null },
      });
      if (!line) throw new NotFoundException('Visit xizmati topilmadi');

      const quantity = dto.quantity ?? line.quantity;
      const price = dto.price !== undefined ? new Prisma.Decimal(dto.price) : line.price;

      const row = await tx.visitService.update({
        where: { id: visitServiceId },
        data: { quantity, price, total: price.mul(quantity), modified_by: userId },
        include: { service: { select: { id: true, name: true } } },
      });

      await recalculateVisit(tx, visitId);
      await updateClientBalance(tx, visit.client_id);
      return row;
    });

    return { success: true, message: 'Visit xizmati yangilandi', data: updated };
  }

  /**
   * Visit xizmatini o'chirish (soft delete)
   */
  async removeService(visitId: number, visitServiceId: number, userId: number) {
    await this.prisma.$transaction(async (tx) => {
      const visit = await lockVisit(tx, visitId);
      this.assertEditable(visit);

      const line = await tx.visitService.findFirst({
        where: { id: visitServiceId, visit_id: visitId, deleted_at: null },
      });
      if (!line) throw new NotFoundException('Visit xizmati topilmadi');

      await tx.visitService.update({
        where: { id: visitServiceId },
        data: { deleted_at: new Date(), modified_by: userId },
      });

      const recalculated = await recalculateVisit(tx, visitId);
      if (recalculated.debt_amount.lt(0)) {
        throw new BadRequestException(
          "Xizmatni o'chirib bo'lmaydi: to'langan summa yangi jami summadan oshib ketadi. Avval to'lovni qaytaring",
        );
      }
      await updateClientBalance(tx, visit.client_id);
    });

    return { success: true, message: "Visit xizmati o'chirildi", data: null };
  }

  /**
   * Visitga xona ajratish
   */
  async assignRoom(visitId: number, dto: AssignVisitRoomDto, userId: number) {
    const visitRoom = await this.prisma.$transaction(async (tx) => {
      const visit = await lockVisit(tx, visitId);
      if (!['SCHEDULED', 'IN_PROGRESS'].includes(visit.status)) {
        throw new BadRequestException('Bu statusdagi visitga xona ajratib bo\'lmaydi');
      }

      let roomId = dto.room_id;
      if (!roomId) {
        const availableRoom = await tx.room.findFirst({
          where: { status: 'AVAILABLE', record_status: 'ACTIVE', deleted_at: null },
          orderBy: { id: 'asc' },
        });
        if (!availableRoom) {
          throw new BadRequestException('Bo\'sh xona topilmadi');
        }
        roomId = availableRoom.id;
      }

      // Xona AVAILABLE bo'lsagina band qilinadi (atomik)
      await this.occupyRoom(tx, roomId);

      return tx.visitRoom.create({
        data: {
          visit_id: visitId,
          room_id: roomId,
          status: visit.status === 'IN_PROGRESS' ? 'IN_USE' : 'ASSIGNED',
          started_at: dto.started_at ? new Date(dto.started_at) : new Date(),
          registered_by: userId,
        },
        include: {
          room: { select: { id: true, name: true, room_number: true } },
        },
      });
    });

    return {
      success: true,
      message: 'Xona muvaffaqiyatli ajratildi',
      data: visitRoom,
    };
  }

  /**
   * Visit xonasini bo'shatish
   */
  async releaseRoom(visitId: number, visitRoomId: number, userId: number) {
    await this.prisma.$transaction(async (tx) => {
      await lockVisit(tx, visitId);
      const vr = await tx.visitRoom.findFirst({
        where: { id: visitRoomId, visit_id: visitId, deleted_at: null },
      });
      if (!vr) throw new NotFoundException('Visit xonasi topilmadi');
      if (vr.status === 'COMPLETED') throw new BadRequestException("Xona allaqachon bo'shatilgan");
      await this.releaseVisitRooms(tx, visitId, userId, visitRoomId);
    });

    return { success: true, message: "Xona bo'shatildi", data: null };
  }

  /**
   * Visitga tavsiya biriktirish
   */
  async linkReferral(visitId: number, dto: LinkVisitReferralDto, userId: number) {
    // 1. Visit mavjudligini tekshirish
    await this.findRaw(visitId);

    // 2. Referral mavjudligini tekshirish
    const referral = await this.prisma.referral.findUnique({
      where: { id: dto.referral_id },
    });

    if (!referral || referral.deleted_at) {
      throw new NotFoundException('Tavsiya topilmadi');
    }

    // 3. Duplicate tekshiruvi (bir visitga bir tavsiya)
    const existing = await this.prisma.visitReferral.findFirst({
      where: {
        visit_id: visitId,
        deleted_at: null,
      },
    });

    if (existing) {
      throw new ConflictException('Visitga allaqachon tavsiya biriktirilgan');
    }

    // 4. VisitReferral yaratish
    const visitReferral = await this.prisma.visitReferral.create({
      data: {
        visit_id: visitId,
        referral_id: dto.referral_id,
        registered_by: userId,
      },
      include: {
        referral: {
          select: {
            id: true,
            full_name: true,
            phone: true,
          },
        },
      },
    });

    return {
      success: true,
      message: 'Tavsiya visitga muvaffaqiyatli biriktirildi',
      data: visitReferral,
    };
  }

  /**
   * Visitdan tavsiyani ajratish
   */
  async unlinkReferral(visitId: number, visitReferralId: number, userId: number) {
    await this.findRaw(visitId);
    const vr = await this.prisma.visitReferral.findFirst({
      where: { id: visitReferralId, visit_id: visitId, deleted_at: null },
    });
    if (!vr) throw new NotFoundException('Visit tavsiyasi topilmadi');

    await this.prisma.visitReferral.update({
      where: { id: visitReferralId },
      data: { deleted_at: new Date(), modified_by: userId },
    });

    return { success: true, message: 'Tavsiya visitdan ajratildi', data: null };
  }

  /**
   * Visit yakunlash
   */
  async complete(visitId: number, userId: number) {
    await this.prisma.$transaction(async (tx) => {
      const visit = await lockVisit(tx, visitId);
      if (visit.status === 'COMPLETED' || visit.status === 'DONE') {
        throw new BadRequestException('Visit allaqachon yakunlangan');
      }
      assertTransition(visit.status, 'COMPLETED');
      await this.applyStatus(tx, visit, 'COMPLETED', userId);
    });

    const updatedVisit = await this.prisma.visit.findUnique({
      where: { id: visitId },
      select: visitSelect,
    });

    return {
      success: true,
      message: 'Visit muvaffaqiyatli yakunlandi',
      data: updatedVisit,
    };
  }

  /**
   * Visit to'lov yaratish
   */
  async createPayment(visitId: number, dto: CreateVisitPaymentDto, userId: number) {
    const payment = await this.prisma.$transaction(async (tx) => {
      // Visit qatori bloklanadi — parallel to'lovlar qarzdan oshib ketmaydi
      await lockVisit(tx, visitId);
      const fresh = await recalculateVisit(tx, visitId);
      assertPayable(fresh, dto.amount);

      const created = await tx.payment.create({
        data: {
          visit_id: visitId,
          client_id: fresh.client_id,
          user_id: userId,
          amount: dto.amount,
          payment_type: 'INCOME',
          description: dto.description,
          payment_date: new Date(),
          registered_by: userId,
        },
        include: {
          visit: { select: { id: true, total_amount: true } },
        },
      });

      // Qayta hisoblash: to'liq to'langan COMPLETED visit avtomatik DONE bo'ladi
      await recalculateVisit(tx, visitId);
      await updateClientBalance(tx, fresh.client_id);
      return created;
    });

    return {
      success: true,
      message: 'To\'lov muvaffaqiyatli yaratildi',
      data: payment,
    };
  }

  /**
   * Visitni o'chirish (Soft Delete)
   * To'lovi bor visit o'chirilmaydi — avval to'lovlarni o'chirish/qaytarish kerak.
   */
  async remove(visitId: number, userId: number) {
    await this.prisma.$transaction(async (tx) => {
      const visit = await lockVisit(tx, visitId);

      const [payments, prepaid] = await Promise.all([
        tx.payment.count({ where: { visit_id: visitId, deleted_at: null } }),
        tx.clientPaid.count({ where: { visit_id: visitId, deleted_at: null } }),
      ]);
      if (payments + prepaid > 0) {
        throw new BadRequestException(
          "Bu visitda to'lovlar bor. Visitni o'chirish o'rniga bekor qiling yoki avval to'lovlarni o'chiring",
        );
      }

      await this.releaseVisitRooms(tx, visitId, userId);
      await tx.visit.update({
        where: { id: visitId },
        data: {
          status: 'CANCELLED',
          deleted_at: new Date(),
          modified_by: userId,
          updated_at: new Date(),
        },
      });
      await updateClientBalance(tx, visit.client_id);
    });

    const deleted = await this.prisma.visit.findUnique({ where: { id: visitId }, select: visitSelect });

    return {
      success: true,
      message: 'Visit muvaffaqiyatli bekor qilindi',
      data: deleted,
    };
  }

  /**
   * Visit xizmatlarini olish
   */
  async getServices(visitId: number) {
    await this.findRaw(visitId);

    const data = await this.prisma.visitService.findMany({
      where: { visit_id: visitId, deleted_at: null },
      include: {
        service: {
          select: {
            id: true,
            name: true,
          },
        },
      },
    });

    return {
      success: true,
      message: 'Visit xizmatlari olindi',
      data,
    };
  }

  /**
   * Visit xonalarini olish
   */
  async getRooms(visitId: number) {
    await this.findRaw(visitId);

    const data = await this.prisma.visitRoom.findMany({
      where: { visit_id: visitId, deleted_at: null },
      include: {
        room: {
          select: {
            id: true,
            name: true,
            room_number: true,
          },
        },
      },
    });

    return {
      success: true,
      message: 'Visit xonalari olindi',
      data,
    };
  }

  /**
   * Visit to'lovlarini olish
   */
  async getPayments(visitId: number) {
    await this.findRaw(visitId);

    const data = await this.prisma.payment.findMany({
      where: { visit_id: visitId, deleted_at: null },
      orderBy: { payment_date: 'desc' },
    });

    return {
      success: true,
      message: 'Visit to\'lovlari olindi',
      data,
    };
  }

  // ----------------------------------------------------------------
  // Helpers
  // ----------------------------------------------------------------

  private async assertDoctor(doctorId: number) {
    const doctor = await this.prisma.user.findUnique({
      where: { id: doctorId },
      include: { role: true },
    });

    if (!doctor || doctor.deleted_at || doctor.status !== 'ACTIVE') {
      throw new NotFoundException('Shifokor topilmadi yoki faol emas');
    }
    if (!doctor.role || (doctor.role.name !== 'Doctor' && doctor.role.name !== 'Nurse')) {
      throw new BadRequestException(
        `Foydalanuvchi roli "${doctor.role?.name || 'N/A'}" - faqat Doctor yoki Nurse roli tanlash mumkin`,
      );
    }
  }

  /**
   * Statusni qo'llash va yon ta'sirlar:
   * - IN_PROGRESS: xonalar IN_USE
   * - COMPLETED: xonalar bo'shatiladi, qarz 0 bo'lsa avtomatik DONE
   * - DONE: faqat qarz ≤ 0
   * - CANCELLED / NO_SHOW: xonalar bo'shatiladi, mijoz balansi qayta hisoblanadi
   */
  private async applyStatus(tx: Tx, visit: Visit, target: VisitStatus, userId: number) {
    if (target === 'DONE') {
      const fresh = await recalculateVisit(tx, visit.id);
      if (fresh.debt_amount.gt(0)) {
        throw new BadRequestException(
          `Visit to'liq to'lanmagan. Qarz: ${fresh.debt_amount.toFixed(0)} so'm`,
        );
      }
    }

    await tx.visit.update({
      where: { id: visit.id },
      data: { status: target, modified_by: userId, updated_at: new Date() },
    });

    if (target === 'IN_PROGRESS') {
      await tx.visitRoom.updateMany({
        where: { visit_id: visit.id, deleted_at: null, status: 'ASSIGNED' },
        data: { status: 'IN_USE', updated_at: new Date() },
      });
    }

    if (target === 'COMPLETED' || target === 'CANCELLED' || target === 'NO_SHOW') {
      await this.releaseVisitRooms(tx, visit.id, userId);
    }

    // COMPLETED → (qarz 0 bo'lsa) DONE avtomatik; balans bekor qilishda o'zgaradi
    await recalculateVisit(tx, visit.id);
    await updateClientBalance(tx, visit.client_id);
  }

  /**
   * Xonani band qilish: faqat AVAILABLE + ACTIVE xona (atomik shartli update)
   */
  private async occupyRoom(tx: Tx, roomId: number) {
    const res = await tx.room.updateMany({
      where: { id: roomId, status: 'AVAILABLE', record_status: 'ACTIVE', deleted_at: null },
      data: { status: 'OCCUPIED', updated_at: new Date() },
    });
    if (res.count === 0) {
      const room = await tx.room.findUnique({ where: { id: roomId } });
      if (!room || room.deleted_at || room.record_status !== 'ACTIVE') {
        throw new NotFoundException('Xona topilmadi');
      }
      throw new BadRequestException(`Xona bo'sh emas (holati: ${room.status})`);
    }
  }

  /**
   * Visitning aktiv xonalarini yakunlaydi. Xona boshqa aktiv visitda bo'lmasa AVAILABLE qilinadi.
   */
  private async releaseVisitRooms(tx: Tx, visitId: number, userId: number, onlyVisitRoomId?: number) {
    const active = await tx.visitRoom.findMany({
      where: {
        visit_id: visitId,
        deleted_at: null,
        status: { in: ['ASSIGNED', 'IN_USE'] },
        ...(onlyVisitRoomId ? { id: onlyVisitRoomId } : {}),
      },
    });
    if (active.length === 0) return;

    await tx.visitRoom.updateMany({
      where: { id: { in: active.map((r) => r.id) } },
      data: { status: 'COMPLETED', ended_at: new Date(), updated_at: new Date(), modified_by: userId },
    });

    const roomIds = [...new Set(active.map((r) => r.room_id).filter((id): id is number => !!id))];
    for (const roomId of roomIds) {
      const stillUsed = await tx.visitRoom.count({
        where: { room_id: roomId, deleted_at: null, status: { in: ['ASSIGNED', 'IN_USE'] } },
      });
      if (stillUsed === 0) {
        await tx.room.updateMany({
          where: { id: roomId, status: 'OCCUPIED' },
          data: { status: 'AVAILABLE', updated_at: new Date() },
        });
      }
    }
  }
}
