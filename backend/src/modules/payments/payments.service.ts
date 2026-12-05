import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { buildXlsx } from '../../common/utils/excel.util';
import {
  NON_BILLABLE_STATUSES,
  assertPayable,
  computeClientBalance,
  lockVisit,
  recalculateVisit,
  updateClientBalance,
} from '../../common/finance/visit-finance';
import { CreatePaymentDto } from './dto/create-payment.dto';
import { CreateClientPaidDto } from './dto/create-client-paid.dto';
import { CreateOtherPaidGroupDto, UpdateOtherPaidGroupDto } from './dto/create-other-paid-group.dto';
import { CreateOtherPaidDto } from './dto/create-other-paid.dto';

import { startOfDay, endOfDay } from '../../common/utils/date.util';
@Injectable()
export class PaymentsService {
  constructor(private readonly prisma: PrismaService) {}

  // ----------------------------------------------------------------
  // Payment
  // ----------------------------------------------------------------

  async createPayment(dto: CreatePaymentDto, userId: number) {
    // Hech kimga bog'lanmagan to'lov bo'lmasin:
    // - Kirim faqat visit qarziga (avans uchun — ClientPaid, boshqa kirim — OtherPaid)
    // - Chiqim visit yoki mijoz avansidan
    if (dto.payment_type === 'INCOME' && !dto.visit_id) {
      throw new BadRequestException(
        "Kirim tashrifga bog'lanishi kerak. Avans uchun 'Mijoz to'lovlari', boshqa kirim uchun 'Boshqa to'lovlar' bo'limidan foydalaning",
      );
    }
    if (dto.payment_type === 'OUTCOME' && !dto.visit_id && !dto.client_id) {
      throw new BadRequestException("Qaytarish uchun tashrif yoki mijoz ko'rsatilishi kerak");
    }

    const payment = await this.prisma.$transaction(async (tx) => {
      let clientId = dto.client_id;

      if (dto.visit_id) {
        // Visit bloklanadi va qarz yangidan hisoblanadi (eskirgan debt_amount ga ishonilmaydi)
        await lockVisit(tx, dto.visit_id);
        const visit = await recalculateVisit(tx, dto.visit_id);

        // client_id visitdan olinadi; boshqa mijoz yuborilsa — xato
        if (dto.client_id && visit.client_id && dto.client_id !== visit.client_id) {
          throw new BadRequestException("client_id visit mijoziga mos kelmaydi");
        }
        clientId = visit.client_id ?? undefined;

        if (dto.payment_type === 'INCOME') {
          assertPayable(visit, dto.amount);
        } else {
          // OUTCOME (qaytarish) to'langan summadan oshmasligi kerak
          if (new Prisma.Decimal(dto.amount).gt(visit.paid_amount)) {
            throw new BadRequestException(
              `Qaytarish summasi to'langan summadan oshmasligi kerak. To'langan: ${visit.paid_amount.toFixed(0)} so'm`,
            );
          }
          // Bekor qilingan / kelinmagan visit puli mijoz avansiga aylangan — qaytarish avansdan oshmasin,
          // aks holda mijozning boshqa visitlardagi qarzi oshib ketadi
          if (NON_BILLABLE_STATUSES.includes(visit.status) && visit.client_id) {
            await tx.$queryRaw`SELECT id FROM clients WHERE id = ${visit.client_id} FOR UPDATE`;
            const { balance } = await computeClientBalance(tx, visit.client_id);
            const advance = Prisma.Decimal.max(balance, 0);
            if (new Prisma.Decimal(dto.amount).gt(advance)) {
              throw new BadRequestException(
                `Qaytarish summasi mijoz avansidan oshmasligi kerak. Joriy avans: ${advance.toFixed(0)} so'm`,
              );
            }
          }
        }
      } else if (clientId) {
        const client = await tx.client.findFirst({ where: { id: clientId, deleted_at: null } });
        if (!client) throw new NotFoundException('Mijoz topilmadi');
        // Tashrifsiz qaytarish — faqat mijoz avansidan (qarz hosil qilmasin)
        await tx.$queryRaw`SELECT id FROM clients WHERE id = ${clientId} FOR UPDATE`;
        const { balance } = await computeClientBalance(tx, clientId);
        const advance = Prisma.Decimal.max(balance, 0);
        if (new Prisma.Decimal(dto.amount).gt(advance)) {
          throw new BadRequestException(
            `Qaytarish summasi mijoz avansidan oshmasligi kerak. Joriy avans: ${advance.toFixed(0)} so'm`,
          );
        }
      }

      const created = await tx.payment.create({
        data: {
          payment_type: dto.payment_type,
          amount: dto.amount,
          description: dto.description,
          client_id: clientId,
          visit_id: dto.visit_id,
          // Pulni qabul qilgan xodim — joriy foydalanuvchi (agar boshqasi ko'rsatilmagan bo'lsa)
          user_id: dto.user_id ?? userId,
          payment_date: dto.payment_date ? new Date(dto.payment_date) : new Date(),
          registered_by: userId,
        },
        include: {
          client: {
            select: { id: true, full_name: true, phone: true },
          },
          register_user: {
            select: { id: true, full_name: true },
          },
        },
      });

      if (dto.visit_id) {
        await recalculateVisit(tx, dto.visit_id);
      }
      await updateClientBalance(tx, clientId);
      return created;
    });

    return {
      success: true,
      message: "To'lov muvaffaqiyatli yaratildi",
      data: payment,
    };
  }

  async findPayments(query: any) {
    const where: any = { deleted_at: null };

    if (query.payment_type) {
      where.payment_type = query.payment_type;
    }

    if (query.client_id) {
      where.client_id = Number(query.client_id);
    }

    if (query.date_from || query.date_to) {
      where.payment_date = {
        gte: query.date_from ? startOfDay(query.date_from) : undefined,
        lte: query.date_to
          ? endOfDay(query.date_to)
          : undefined,
      };
    }

    const page = parseInt(query.page) || 1;
    const limit = Math.min(parseInt(query.limit) || 20, 100);
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.prisma.payment.findMany({
        where,
        skip,
        take: limit,
        orderBy: { payment_date: 'desc' },
        include: {
          client: {
            select: { id: true, full_name: true, phone: true },
          },
          register_user: {
            select: { id: true, full_name: true },
          },
        },
      }),
      this.prisma.payment.count({ where }),
    ]);

    return {
      success: true,
      message: "To'lovlar ro'yxati muvaffaqiyatli olindi",
      data: {
        data,
        total,
        page,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * To'lovlarni Excel ga eksport (findPayments filtrlari, max 10 000 qator)
   */
  async exportPayments(query: any): Promise<Buffer> {
    const where: any = { deleted_at: null };
    if (query.payment_type) where.payment_type = query.payment_type;
    if (query.client_id) where.client_id = Number(query.client_id);
    if (query.date_from || query.date_to) {
      where.payment_date = {
        gte: query.date_from ? startOfDay(query.date_from) : undefined,
        lte: query.date_to ? endOfDay(query.date_to) : undefined,
      };
    }
    const rows = await this.prisma.payment.findMany({
      where,
      orderBy: { payment_date: 'desc' },
      take: 10_000,
      include: {
        client: { select: { full_name: true, phone: true } },
        user: { select: { full_name: true } },
      },
    });
    return buildXlsx(
      "To'lovlar",
      [
        { header: 'ID', key: 'id', width: 8 },
        { header: 'Sana', key: 'date', width: 18 },
        { header: 'Turi', key: 'type', width: 10 },
        { header: 'Summa', key: 'amount', width: 14 },
        { header: 'Mijoz', key: 'client', width: 28 },
        { header: 'Telefon', key: 'phone', width: 16 },
        { header: 'Visit', key: 'visit', width: 8 },
        { header: 'Qabul qilgan', key: 'user', width: 22 },
        { header: 'Izoh', key: 'description', width: 30 },
      ],
      rows.map((p) => ({
        id: p.id,
        date: new Date(p.payment_date).toLocaleString('uz-UZ'),
        type: p.payment_type === 'INCOME' ? 'Kirim' : 'Chiqim',
        amount: Number(p.amount),
        client: p.client?.full_name ?? '',
        phone: p.client?.phone ?? '',
        visit: p.visit_id ?? '',
        user: p.user?.full_name ?? '',
        description: p.description ?? '',
      })),
    );
  }

  async findPaymentSummary(date_from?: string, date_to?: string) {
    const dateFilter =
      date_from || date_to
        ? {
            gte: date_from ? startOfDay(date_from) : undefined,
            lte: date_to
              ? endOfDay(date_to)
              : undefined,
          }
        : undefined;

    const paymentWhere: any = { deleted_at: null };
    const clientPaidWhere: any = { deleted_at: null };
    const otherPaidWhere: any = { deleted_at: null };

    if (dateFilter) {
      paymentWhere.payment_date = dateFilter;
      clientPaidWhere.payment_date = dateFilter;
      otherPaidWhere.payment_date = dateFilter;
    }

    const [
      paymentIncomeAgg,
      paymentOutcomeAgg,
      clientPaidAgg,
      otherPaidIncomeAgg,
      otherPaidOutcomeAgg,
    ] = await Promise.all([
      this.prisma.payment.aggregate({
        where: { ...paymentWhere, payment_type: 'INCOME' },
        _sum: { amount: true },
        _count: { id: true },
      }),
      this.prisma.payment.aggregate({
        where: { ...paymentWhere, payment_type: 'OUTCOME' },
        _sum: { amount: true },
        _count: { id: true },
      }),
      this.prisma.clientPaid.aggregate({
        where: clientPaidWhere,
        _sum: { amount: true },
        _count: { id: true },
      }),
      this.prisma.otherPaid.aggregate({
        where: { ...otherPaidWhere, type: 'INCOME' },
        _sum: { amount: true },
        _count: { id: true },
      }),
      this.prisma.otherPaid.aggregate({
        where: { ...otherPaidWhere, type: 'OUTCOME' },
        _sum: { amount: true },
        _count: { id: true },
      }),
    ]);

    const paymentIncome = Number(paymentIncomeAgg._sum.amount || 0);
    const paymentOutcome = Number(paymentOutcomeAgg._sum.amount || 0);
    const clientPaidIncome = Number(clientPaidAgg._sum.amount || 0);
    const otherPaidIncome = Number(otherPaidIncomeAgg._sum.amount || 0);
    const otherPaidOutcome = Number(otherPaidOutcomeAgg._sum.amount || 0);

    const totalIncome = paymentIncome + clientPaidIncome + otherPaidIncome;
    const totalOutcome = paymentOutcome + otherPaidOutcome;
    const count =
      (paymentIncomeAgg._count.id || 0) +
      (paymentOutcomeAgg._count.id || 0) +
      (clientPaidAgg._count.id || 0) +
      (otherPaidIncomeAgg._count.id || 0) +
      (otherPaidOutcomeAgg._count.id || 0);

    return {
      success: true,
      message: "To'lov xulosasi olindi",
      data: {
        totalIncome,
        totalOutcome,
        netBalance: totalIncome - totalOutcome,
        count,
        by_type: {
          payment: { income: paymentIncome, outcome: paymentOutcome },
          client_paid: { income: clientPaidIncome, outcome: 0 },
          other_paid: { income: otherPaidIncome, outcome: otherPaidOutcome },
        },
      },
    };
  }

  async findPaymentById(id: number) {
    const payment = await this.prisma.payment.findUnique({
      where: { id },
      include: {
        client: {
          select: { id: true, full_name: true, phone: true },
        },
        register_user: {
          select: { id: true, full_name: true },
        },
      },
    });

    if (!payment || payment.deleted_at) {
      throw new NotFoundException("To'lov topilmadi");
    }

    return {
      success: true,
      message: "To'lov ma'lumotlari olindi",
      data: payment,
    };
  }

  async removePayment(id: number, userId: number) {
    await this.prisma.$transaction(async (tx) => {
      const payment = await tx.payment.findUnique({ where: { id } });
      if (!payment || payment.deleted_at) {
        throw new NotFoundException("To'lov topilmadi");
      }
      if (payment.visit_id) await lockVisit(tx, payment.visit_id).catch(() => undefined);

      await tx.payment.update({
        where: { id },
        data: { deleted_at: new Date(), modified_by: userId },
      });

      // Visit qayta hisoblanadi: qarz paydo bo'lsa DONE → COMPLETED qaytadi
      if (payment.visit_id) await recalculateVisit(tx, payment.visit_id);
      await updateClientBalance(tx, payment.client_id);
    });

    return {
      success: true,
      message: "To'lov muvaffaqiyatli o'chirildi",
      data: null,
    };
  }

  // ----------------------------------------------------------------
  // ClientPaid
  // ----------------------------------------------------------------

  async createClientPaid(dto: CreateClientPaidDto, userId: number) {
    const clientPaid = await this.prisma.$transaction(async (tx) => {
      const client = await tx.client.findFirst({ where: { id: dto.client_id, deleted_at: null } });
      if (!client) throw new NotFoundException('Mijoz topilmadi');

      if (dto.visit_id) {
        await lockVisit(tx, dto.visit_id);
        const visit = await recalculateVisit(tx, dto.visit_id);
        if (visit.client_id !== dto.client_id) {
          throw new BadRequestException('Visit boshqa mijozga tegishli');
        }
        assertPayable(visit, dto.amount);
      } else if (new Prisma.Decimal(dto.amount).lte(0)) {
        throw new BadRequestException("Summa musbat bo'lishi kerak");
      }

      const created = await tx.clientPaid.create({
        data: {
          client_id: dto.client_id,
          amount: dto.amount,
          visit_id: dto.visit_id,
          description: dto.description,
          payment_date: dto.payment_date ? new Date(dto.payment_date) : new Date(),
          registered_by: userId,
        },
        include: {
          client: {
            select: { id: true, full_name: true, phone: true },
          },
        },
      });

      if (dto.visit_id) await recalculateVisit(tx, dto.visit_id);
      await updateClientBalance(tx, dto.client_id);
      return created;
    });

    return {
      success: true,
      message: "Mijoz to'lovi muvaffaqiyatli yaratildi",
      data: clientPaid,
    };
  }

  /**
   * Mijoz avansini (visitga bog'lanmagan ClientPaid) visit qarziga yo'naltirish.
   * Avans summasidan visit qarzigacha bo'lgan qismi visitga bog'langan ClientPaid bo'lib o'tadi.
   */
  async applyAdvanceToVisit(clientId: number, visitId: number, amount: number | undefined, userId: number) {
    const result = await this.prisma.$transaction(async (tx) => {
      await lockVisit(tx, visitId);
      const visit = await recalculateVisit(tx, visitId);
      if (visit.client_id !== clientId) {
        throw new BadRequestException('Visit boshqa mijozga tegishli');
      }

      // Avans = visitga bog'lanmagan ClientPaid yozuvlari (eng eskisidan boshlab ishlatiladi)
      const free = await tx.clientPaid.findMany({
        where: { client_id: clientId, visit_id: null, deleted_at: null, amount: { gt: 0 } },
        orderBy: { payment_date: 'asc' },
      });
      const available = free.reduce((sum, r) => sum.plus(r.amount), new Prisma.Decimal(0));
      if (available.lte(0)) throw new BadRequestException("Mijozda avans yo'q");

      const want =
        amount !== undefined ? new Prisma.Decimal(amount) : Prisma.Decimal.min(available, visit.debt_amount);
      if (want.gt(available)) {
        throw new BadRequestException(`Avans yetarli emas. Mavjud: ${available.toFixed(0)} so'm`);
      }
      assertPayable(visit, want);

      // Avans yozuvlarini visitga bog'lash; oxirgisi kerak bo'lsa ikkiga bo'linadi
      let remaining = want;
      const appliedIds: number[] = [];
      for (const row of free) {
        if (remaining.lte(0)) break;
        if (row.amount.lte(remaining)) {
          await tx.clientPaid.update({ where: { id: row.id }, data: { visit_id: visitId, modified_by: userId } });
          appliedIds.push(row.id);
          remaining = remaining.minus(row.amount);
        } else {
          await tx.clientPaid.update({
            where: { id: row.id },
            data: { amount: row.amount.minus(remaining), modified_by: userId },
          });
          const part = await tx.clientPaid.create({
            data: {
              client_id: clientId,
              visit_id: visitId,
              amount: remaining,
              description: row.description ? `${row.description} (avansdan)` : 'Avansdan to\'lov',
              payment_date: row.payment_date,
              registered_by: userId,
            },
          });
          appliedIds.push(part.id);
          remaining = new Prisma.Decimal(0);
        }
      }

      await recalculateVisit(tx, visitId);
      await updateClientBalance(tx, clientId);
      return { applied: want, clientPaidIds: appliedIds };
    });

    return { success: true, message: "Avans visit qarziga yo'naltirildi", data: result };
  }

  async findClientPaid(query: any) {
    const where: any = { deleted_at: null };

    if (query.client_id) {
      where.client_id = Number(query.client_id);
    }

    if (query.visit_id) {
      where.visit_id = Number(query.visit_id);
    }

    if (query.date_from || query.date_to) {
      where.payment_date = {
        gte: query.date_from ? startOfDay(query.date_from) : undefined,
        lte: query.date_to
          ? endOfDay(query.date_to)
          : undefined,
      };
    }

    const page = parseInt(query.page) || 1;
    const limit = Math.min(parseInt(query.limit) || 20, 100);
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.prisma.clientPaid.findMany({
        where,
        skip,
        take: limit,
        orderBy: { payment_date: 'desc' },
        include: {
          client: {
            select: { id: true, full_name: true, phone: true },
          },
        },
      }),
      this.prisma.clientPaid.count({ where }),
    ]);

    return {
      success: true,
      message: "Mijoz to'lovlari ro'yxati olindi",
      data: { data, total },
    };
  }

  async removeClientPaid(id: number, userId: number) {
    await this.prisma.$transaction(async (tx) => {
      const record = await tx.clientPaid.findUnique({ where: { id } });
      if (!record || record.deleted_at) {
        throw new NotFoundException("Mijoz to'lovi topilmadi");
      }
      if (record.visit_id) await lockVisit(tx, record.visit_id).catch(() => undefined);

      await tx.clientPaid.update({
        where: { id },
        data: { deleted_at: new Date(), modified_by: userId },
      });

      if (record.visit_id) await recalculateVisit(tx, record.visit_id);
      await updateClientBalance(tx, record.client_id);
    });

    return {
      success: true,
      message: "Mijoz to'lovi muvaffaqiyatli o'chirildi",
      data: null,
    };
  }

  // ----------------------------------------------------------------
  // OtherPaidGroup
  // ----------------------------------------------------------------

  /** Guruh nomi: bo'sh joylar tozalanadi, bo'sh va takroriy (katta-kichik harf farqisiz) nom rad etiladi */
  private async normalizeGroupName(name: string, excludeId?: number) {
    const clean = (name ?? '').trim().replace(/\s+/g, ' ');
    if (clean.length < 2) {
      throw new BadRequestException("Guruh nomi kamida 2 belgi bo'lishi kerak");
    }
    const dup = await this.prisma.otherPaidGroup.findFirst({
      where: {
        name: { equals: clean, mode: 'insensitive' },
        deleted_at: null,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (dup) throw new BadRequestException(`"${clean}" nomli guruh allaqachon mavjud`);
    return clean;
  }

  async createOtherPaidGroup(dto: CreateOtherPaidGroupDto, userId: number) {
    const name = await this.normalizeGroupName(dto.name);
    const group = await this.prisma.otherPaidGroup.create({
      data: {
        name,
        description: dto.description?.trim() || null,
        created_at: new Date(),
        updated_at: new Date(),
        registered_by: userId,
      },
    });

    return {
      success: true,
      message: "Guruh muvaffaqiyatli yaratildi",
      data: group,
    };
  }

  async findOtherPaidGroups() {
    const data = await this.prisma.otherPaidGroup.findMany({
      where: { deleted_at: null },
      orderBy: { name: 'asc' },
    });

    return {
      success: true,
      message: "Guruhlar ro'yxati olindi",
      data,
    };
  }

  async updateOtherPaidGroup(id: number, dto: UpdateOtherPaidGroupDto, userId: number) {
    const group = await this.prisma.otherPaidGroup.findUnique({ where: { id } });
    if (!group || group.deleted_at) {
      throw new NotFoundException('Guruh topilmadi');
    }

    const updated = await this.prisma.otherPaidGroup.update({
      where: { id },
      data: {
        ...(dto.name !== undefined && { name: await this.normalizeGroupName(dto.name, id) }),
        ...(dto.description !== undefined && { description: dto.description.trim() || null }),
        updated_at: new Date(),
        modified_by: userId,
      },
    });

    return {
      success: true,
      message: 'Guruh muvaffaqiyatli yangilandi',
      data: updated,
    };
  }

  async removeOtherPaidGroup(id: number, userId: number) {
    const group = await this.prisma.otherPaidGroup.findUnique({ where: { id } });
    if (!group || group.deleted_at) {
      throw new NotFoundException('Guruh topilmadi');
    }

    const used = await this.prisma.otherPaid.count({ where: { group_id: id, deleted_at: null } });
    if (used > 0) {
      throw new BadRequestException(`Bu guruhda ${used} ta to'lov bor. Avval ularni o'chiring`);
    }

    await this.prisma.otherPaidGroup.update({
      where: { id },
      data: { deleted_at: new Date(), modified_by: userId },
    });

    return {
      success: true,
      message: "Guruh muvaffaqiyatli o'chirildi",
      data: null,
    };
  }

  // ----------------------------------------------------------------
  // OtherPaid
  // ----------------------------------------------------------------

  async createOtherPaid(dto: CreateOtherPaidDto, userId: number) {
    if (dto.group_id) {
      const group = await this.prisma.otherPaidGroup.findFirst({ where: { id: dto.group_id, deleted_at: null } });
      if (!group) throw new NotFoundException('Guruh topilmadi');
    }

    const record = await this.prisma.otherPaid.create({
      data: {
        type: dto.type,
        amount: dto.amount,
        group_id: dto.group_id,
        description: dto.description,
        payment_date: dto.payment_date ? new Date(dto.payment_date) : new Date(),
        created_at: new Date(),
        updated_at: new Date(),
        registered_by: userId,
      },
      include: {
        group: true,
      },
    });

    return {
      success: true,
      message: "Boshqa to'lov muvaffaqiyatli yaratildi",
      data: record,
    };
  }

  async findOtherPaid(query: any) {
    const where: any = { deleted_at: null };

    if (query.type) {
      where.type = query.type;
    }

    if (query.group_id) {
      where.group_id = Number(query.group_id);
    }

    if (query.date_from || query.date_to) {
      where.payment_date = {
        gte: query.date_from ? startOfDay(query.date_from) : undefined,
        lte: query.date_to
          ? endOfDay(query.date_to)
          : undefined,
      };
    }

    const page = parseInt(query.page) || 1;
    const limit = Math.min(parseInt(query.limit) || 20, 100);
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.prisma.otherPaid.findMany({
        where,
        skip,
        take: limit,
        orderBy: { payment_date: 'desc' },
        include: {
          group: true,
        },
      }),
      this.prisma.otherPaid.count({ where }),
    ]);

    return {
      success: true,
      message: "Boshqa to'lovlar ro'yxati olindi",
      data: { data, total },
    };
  }

  async removeOtherPaid(id: number, userId: number) {
    const record = await this.prisma.otherPaid.findUnique({ where: { id } });
    if (!record || record.deleted_at) {
      throw new NotFoundException("Boshqa to'lov topilmadi");
    }

    await this.prisma.otherPaid.update({
      where: { id },
      data: { deleted_at: new Date(), modified_by: userId },
    });

    return {
      success: true,
      message: "Boshqa to'lov muvaffaqiyatli o'chirildi",
      data: null,
    };
  }
}
