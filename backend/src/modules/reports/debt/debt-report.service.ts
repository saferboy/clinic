import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { DebtFollowupType, Prisma } from '@prisma/client';
import {
  GetDebtReportDto,
  GetDebtClientsDto,
  CreateFollowupDto,
  GetFollowupsDto,
} from './dto/get-debt-report.dto';
import * as ExcelJS from 'exceljs';

import { startOfDay, toLocalDateString } from '../../../common/utils/date.util';
import { billableVisitWhere, money } from '../common/report-helpers';

export interface DebtSummary {
  totalDebt: number;
  totalClients: number;
  averageDebt: number;
  debtRate: number;
  overdueDebt: number;
  overdueClients: number;
}

export interface DebtAging {
  ageRange: string;
  minDays: number;
  maxDays: number;
  amount: number;
  count: number;
  percentage: number;
}

export interface TopDebtor {
  clientId: number;
  clientName: string;
  phone: string;
  totalDebt: number;
  visitCount: number;
  oldestDebtDate: Date;
  daysOverdue: number;
}

export interface DebtTrendData {
  date: Date;
  debtAmount: number;
  collectedAmount: number;
  netDebt: number;
}

export interface CollectionStats {
  totalCollected: number;
  collectionRate: number;
  followupCount: number;
  smsSent: number;
  callsMade: number;
}

export interface DebtReport {
  period: {
    from: Date;
    to: Date;
  };
  summary: DebtSummary;
  aging: DebtAging[];
  topDebtors: TopDebtor[];
  trendData: DebtTrendData[];
  collectionStats: CollectionStats;
}

export interface DebtClient {
  clientId: number;
  clientName: string;
  phone: string;
  totalDebt: number;
  visitCount: number;
  oldestDebtDate: Date;
  newestDebtDate: Date;
  daysOverdue: number;
  lastPaymentDate: Date | null;
  lastPaymentAmount: number;
  contactAttempts: number;
  status: string;
}

export interface DebtClientList {
  period: {
    from: Date;
    to: Date;
  };
  totalClients: number;
  totalDebt: number;
  clients: DebtClient[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
    hasNextPage: boolean;
    hasPrevPage: boolean;
  };
}

@Injectable()
export class DebtReportService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Qarzdorlik hisobotini olish
   */
  async getDebtReport(dto: GetDebtReportDto): Promise<DebtReport> {
    const startDate = new Date(dto.start_date + 'T00:00:00');
    const endDate = new Date(dto.end_date + 'T23:59:59.999');

    // CANCELLED/NO_SHOW va o'chirilgan visitlar qarzi hisobga olinmaydi
    const debtVisits = await this.prisma.visit.findMany({
      where: billableVisitWhere({
        debt_amount: { gt: 0 },
        visit_date: {
          gte: startDate,
          lt: endDate,
        },
      }),
      include: {
        client: {
          select: {
            id: true,
            full_name: true,
            phone: true,
          },
        },
      },
    });

    const [summary, aging, topDebtors, trendData, collectionStats] =
      await Promise.all([
        this.calculateDebtSummary(debtVisits, startDate, endDate),
        this.calculateDebtAging(debtVisits),
        this.getTopDebtors(debtVisits),
        this.getDebtTrend(debtVisits, startDate, endDate),
        this.getCollectionStats(startDate, endDate),
      ]);

    return {
      period: { from: startDate, to: endDate },
      summary,
      aging,
      topDebtors,
      trendData,
      collectionStats,
    };
  }

  /**
   * Umumiy qarzdorlik statistikasi
   */
  private async calculateDebtSummary(
    debtVisits: any[],
    startDate: Date,
    endDate: Date,
  ): Promise<DebtSummary> {
    const totalDebt = debtVisits.reduce(
      (sum, v) => sum + v.debt_amount.toNumber(),
      0,
    );

    const uniqueClients = new Set(debtVisits.map((v) => v.client_id));
    const totalClients = uniqueClients.size;

    const averageDebt =
      totalClients > 0
        ? Math.round((totalDebt / totalClients) * 100) / 100
        : 0;

    const allVisits = await this.prisma.visit.aggregate({
      where: billableVisitWhere({
        visit_date: { gte: startDate, lt: endDate },
      }),
      _sum: {
        total_amount: true,
        debt_amount: true,
      },
    });

    const totalAmount = allVisits._sum.total_amount?.toNumber() || 0;
    const debtRate =
      totalAmount > 0
        ? Math.round((totalDebt / totalAmount) * 100 * 10) / 10
        : 0;

    const now = new Date();
    const overdueVisits = debtVisits.filter((v) => {
      const daysOverdue = Math.floor(
        (now.getTime() - v.visit_date.getTime()) / (1000 * 60 * 60 * 24),
      );
      return daysOverdue > 30;
    });

    const overdueDebt = overdueVisits.reduce(
      (sum, v) => sum + v.debt_amount.toNumber(),
      0,
    );
    const overdueClients = new Set(overdueVisits.map((v) => v.client_id)).size;

    return {
      totalDebt,
      totalClients,
      averageDebt,
      debtRate,
      overdueDebt,
      overdueClients,
    };
  }

  /**
   * Qarz yoshi (aging) hisoblash
   */
  private async calculateDebtAging(debtVisits: any[]): Promise<DebtAging[]> {
    const now = new Date();

    const aging: DebtAging[] = [
      { ageRange: '0-30 kun', minDays: 0, maxDays: 30, amount: 0, count: 0, percentage: 0 },
      { ageRange: '31-60 kun', minDays: 31, maxDays: 60, amount: 0, count: 0, percentage: 0 },
      { ageRange: '61-90 kun', minDays: 61, maxDays: 90, amount: 0, count: 0, percentage: 0 },
      { ageRange: '90+ kun', minDays: 91, maxDays: 9999, amount: 0, count: 0, percentage: 0 },
    ];

    const totalDebt = debtVisits.reduce(
      (sum, v) => sum + v.debt_amount.toNumber(),
      0,
    );

    for (const visit of debtVisits) {
      const daysOverdue = Math.floor(
        (now.getTime() - visit.visit_date.getTime()) / (1000 * 60 * 60 * 24),
      );
      const debtAmount = visit.debt_amount.toNumber();

      const ageGroup = aging.find(
        (a) => daysOverdue >= a.minDays && daysOverdue <= a.maxDays,
      );
      if (ageGroup) {
        ageGroup.amount += debtAmount;
        ageGroup.count += 1;
      }
    }

    aging.forEach((a) => {
      a.percentage =
        totalDebt > 0 ? Math.round((a.amount / totalDebt) * 100 * 10) / 10 : 0;
    });

    return aging;
  }

  /**
   * Eng ko'p qarzdor mijozlar
   */
  private async getTopDebtors(debtVisits: any[], limit: number = 10): Promise<TopDebtor[]> {
    const clientDebts = new Map<
      number,
      {
        totalDebt: number;
        visitCount: number;
        oldestDate: Date;
        clientName: string;
        phone: string;
      }
    >();

    for (const visit of debtVisits) {
      // client_id null yoki mijoz yozuvi yo'q bo'lsa — o'tkazib yuboramiz
      if (!visit.client_id) continue;
      if (!clientDebts.has(visit.client_id)) {
        clientDebts.set(visit.client_id, {
          totalDebt: 0,
          visitCount: 0,
          oldestDate: visit.visit_date,
          clientName: visit.client?.full_name || 'Noma\'lum',
          phone: visit.client?.phone || '',
        });
      }

      const client = clientDebts.get(visit.client_id)!;
      client.totalDebt += visit.debt_amount.toNumber();
      client.visitCount += 1;

      if (visit.visit_date < client.oldestDate) {
        client.oldestDate = visit.visit_date;
      }
    }

    const now = new Date();

    return Array.from(clientDebts.entries())
      .map(([clientId, data]) => ({
        clientId,
        clientName: data.clientName,
        phone: data.phone,
        totalDebt: data.totalDebt,
        visitCount: data.visitCount,
        oldestDebtDate: data.oldestDate,
        daysOverdue: Math.floor(
          (now.getTime() - data.oldestDate.getTime()) / (1000 * 60 * 60 * 24),
        ),
      }))
      .sort((a, b) => b.totalDebt - a.totalDebt)
      .slice(0, limit);
  }

  /**
   * Vaqt bo'yicha trend
   */
  private async getDebtTrend(
    debtVisits: any[],
    startDate: Date,
    endDate: Date,
  ): Promise<DebtTrendData[]> {
    const dailyStats = new Map<
      string,
      {
        debtAmount: number;
        collectedAmount: number;
      }
    >();

    for (const visit of debtVisits) {
      const dateKey = toLocalDateString(new Date(visit.visit_date));

      if (!dailyStats.has(dateKey)) {
        dailyStats.set(dateKey, {
          debtAmount: 0,
          collectedAmount: 0,
        });
      }

      const stat = dailyStats.get(dateKey)!;
      stat.debtAmount += visit.debt_amount.toNumber();
      stat.collectedAmount += visit.paid_amount.toNumber();
    }

    return Array.from(dailyStats.entries())
      .map(([date, stat]) => ({
        date: new Date(date),
        debtAmount: stat.debtAmount,
        collectedAmount: stat.collectedAmount,
        netDebt: stat.debtAmount - stat.collectedAmount,
      }))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
  }

  /**
   * Undirish statistikasi
   */
  private async getCollectionStats(
    startDate: Date,
    endDate: Date,
  ): Promise<CollectionStats> {
    const payments = await this.prisma.payment.aggregate({
      where: {
        payment_date: { gte: startDate, lt: endDate },
        payment_type: 'INCOME',
        deleted_at: null,
      },
      _sum: { amount: true },
    });

    // Davrdagi follow-up'lar turi bo'yicha
    const followupsByType = await this.prisma.debtFollowup.groupBy({
      by: ['type'],
      _count: { id: true },
      where: {
        created_at: { gte: startDate, lt: endDate },
        deleted_at: null,
      },
    });
    const countOf = (t: DebtFollowupType) =>
      followupsByType.find((f) => f.type === t)?._count.id ?? 0;
    const followupCount = followupsByType.reduce((s, f) => s + f._count.id, 0);

    const totalCollected = payments._sum.amount?.toNumber() || 0;

    const totalDebt = await this.prisma.visit.aggregate({
      where: billableVisitWhere({
        visit_date: { gte: startDate, lt: endDate },
      }),
      _sum: { debt_amount: true },
    });

    const collectionRate =
      (totalDebt._sum.debt_amount?.toNumber() || 0) > 0
        ? Math.round(
            (totalCollected / (totalDebt._sum.debt_amount?.toNumber() || 0)) *
              100 *
              10,
          ) / 10
        : 0;

    return {
      totalCollected,
      collectionRate,
      followupCount,
      smsSent: countOf('SMS'),
      callsMade: countOf('CALL'),
    };
  }

  /**
   * Qarzdor mijozlar ro'yxati.
   *
   * Guruhlash va sahifalash DB'da: visit.groupBy(client_id) → _sum(debt_amount), _min/_max(visit_date).
   * Mijoz ma'lumoti, oxirgi to'lov va follow-up soni faqat joriy sahifadagi mijozlar uchun yuklanadi.
   * - min_debt: mijozning jami qarzi bo'yicha (HAVING SUM(debt_amount) >= min_debt)
   * - days_overdue: eng eski qarzli visit kamida shuncha kun oldin bo'lgan mijozlar
   */
  async getDebtClientList(dto: GetDebtClientsDto): Promise<DebtClientList> {
    const startDate = new Date(dto.start_date + 'T00:00:00');
    const endDate = new Date(dto.end_date + 'T23:59:59.999');
    const page = dto.page || 1;
    const limit = dto.limit || 20;
    const order: Prisma.SortOrder = dto.sort_order === 'asc' ? 'asc' : 'desc';

    const where = billableVisitWhere({
      debt_amount: { gt: 0 },
      client_id: { not: null },
      visit_date: { gte: startDate, lt: endDate },
    });

    const having: Prisma.VisitScalarWhereWithAggregatesInput = {};
    if (dto.min_debt) {
      having.debt_amount = { _sum: { gte: dto.min_debt } };
    }
    if (dto.days_overdue) {
      const threshold = new Date();
      threshold.setDate(threshold.getDate() - dto.days_overdue);
      having.visit_date = { _min: { lte: threshold } };
    }
    const hasHaving = Object.keys(having).length > 0;

    // 1) Jami mijozlar soni va jami qarz (har bir mijoz uchun bitta qator — yengil)
    const allGroups = await this.prisma.visit.groupBy({
      by: ['client_id'],
      where,
      ...(hasHaving && { having }),
      _sum: { debt_amount: true },
      orderBy: { client_id: 'asc' },
    });
    const totalClients = allGroups.length;
    const totalDebt = money(
      allGroups.reduce(
        (s, g) => s.plus(g._sum.debt_amount ?? 0),
        new Prisma.Decimal(0),
      ),
    );

    // 2) Joriy sahifa
    let pageGroups: {
      client_id: number | null;
      _sum: { debt_amount: Prisma.Decimal | null };
      _count: { id: number };
      _min: { visit_date: Date | null };
      _max: { visit_date: Date | null };
    }[];

    if (dto.sort_by === 'client_name') {
      // Ism bo'yicha tartiblash groupBy'da mumkin emas — mijozlar jadvalidan sahifalaymiz
      const ids = allGroups.map((g) => g.client_id!).filter((id) => id != null);
      const pageClients = await this.prisma.client.findMany({
        where: { id: { in: ids } },
        select: { id: true },
        orderBy: { full_name: order },
        skip: (page - 1) * limit,
        take: limit,
      });
      const pageIds = pageClients.map((c) => c.id);
      const groups = pageIds.length
        ? await this.prisma.visit.groupBy({
            by: ['client_id'],
            where: { ...where, client_id: { in: pageIds } },
            _sum: { debt_amount: true },
            _count: { id: true },
            _min: { visit_date: true },
            _max: { visit_date: true },
          })
        : [];
      const byId = new Map(groups.map((g) => [g.client_id, g]));
      pageGroups = pageIds.map((id) => byId.get(id)!).filter(Boolean);
    } else {
      // ko'p kun = eng eski sana → days_overdue desc = _min(visit_date) asc
      const minDateOrder: Prisma.SortOrder = order === 'desc' ? 'asc' : 'desc';
      const orderBy =
        dto.sort_by === 'days_overdue'
          ? [{ _min: { visit_date: minDateOrder } }, { client_id: 'asc' as const }]
          : [{ _sum: { debt_amount: order } }, { client_id: 'asc' as const }];

      // Prisma groupBy generic tiplari dinamik orderBy/having bilan ishlamaydi — argumentni aniq tiplab beramiz
      const args: Prisma.VisitGroupByArgs = {
        by: ['client_id'],
        where,
        ...(hasHaving && { having }),
        _sum: { debt_amount: true },
        _count: { id: true },
        _min: { visit_date: true },
        _max: { visit_date: true },
        orderBy,
        skip: (page - 1) * limit,
        take: limit,
      };
      pageGroups = (await this.prisma.visit.groupBy(args as any)) as unknown as typeof pageGroups;
    }

    const pageIds = pageGroups.map((g) => g.client_id!);

    // 3) Faqat sahifa uchun: mijoz, oxirgi INCOME to'lov, follow-up soni
    const [clientsInfo, lastPayments, followupCounts] = pageIds.length
      ? await Promise.all([
          this.prisma.client.findMany({
            where: { id: { in: pageIds } },
            select: { id: true, full_name: true, phone: true },
          }),
          this.prisma.payment.groupBy({
            by: ['client_id'],
            where: {
              client_id: { in: pageIds },
              payment_type: 'INCOME',
              deleted_at: null,
            },
            _max: { payment_date: true },
          }),
          this.prisma.debtFollowup.groupBy({
            by: ['client_id'],
            where: { client_id: { in: pageIds }, deleted_at: null },
            _count: { id: true },
          }),
        ])
      : [[], [], []];

    // Oxirgi to'lov summasi (client_id, payment_date) juftliklari bo'yicha
    const lastPairs = lastPayments.filter((p) => p.client_id != null && p._max.payment_date);
    const lastPaymentRows = lastPairs.length
      ? await this.prisma.payment.findMany({
          where: {
            payment_type: 'INCOME',
            deleted_at: null,
            OR: lastPairs.map((p) => ({
              client_id: p.client_id,
              payment_date: p._max.payment_date!,
            })),
          },
          select: { client_id: true, payment_date: true, amount: true },
        })
      : [];

    const clientMap = new Map(clientsInfo.map((c) => [c.id, c]));
    const lastPaymentMap = new Map<number, { date: Date; amount: Prisma.Decimal }>();
    for (const row of lastPaymentRows) {
      const prev = lastPaymentMap.get(row.client_id!);
      // Bir vaqtda bir nechta to'lov bo'lsa — yig'amiz
      lastPaymentMap.set(row.client_id!, {
        date: row.payment_date,
        amount: prev ? prev.amount.plus(row.amount) : new Prisma.Decimal(row.amount),
      });
    }
    const followupMap = new Map(followupCounts.map((f) => [f.client_id, f._count.id]));

    const now = new Date();
    const clients: DebtClient[] = pageGroups.map((g) => {
      const id = g.client_id!;
      const info = clientMap.get(id);
      const oldest = g._min.visit_date ?? now;
      const last = lastPaymentMap.get(id);
      const contactAttempts = followupMap.get(id) ?? 0;
      return {
        clientId: id,
        clientName: info?.full_name || 'Noma\'lum',
        phone: info?.phone || '',
        totalDebt: money(g._sum.debt_amount),
        visitCount: g._count.id,
        oldestDebtDate: oldest,
        newestDebtDate: g._max.visit_date ?? oldest,
        daysOverdue: Math.floor((now.getTime() - oldest.getTime()) / (1000 * 60 * 60 * 24)),
        lastPaymentDate: last?.date ?? null,
        lastPaymentAmount: last ? money(last.amount) : 0,
        contactAttempts,
        status: contactAttempts > 0 ? 'CONTACTED' : 'NEW',
      };
    });

    return {
      period: { from: startDate, to: endDate },
      totalClients,
      totalDebt,
      clients,
      pagination: {
        page,
        limit,
        total: totalClients,
        totalPages: Math.ceil(totalClients / limit),
        hasNextPage: page * limit < totalClients,
        hasPrevPage: page > 1,
      },
    };
  }

  /**
   * Follow-up (bog'lanish) yozuvini yaratish
   */
  async createFollowup(
    clientId: number,
    dto: CreateFollowupDto,
    userId: number,
  ) {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
      select: { id: true, deleted_at: true },
    });

    if (!client || client.deleted_at) {
      throw new NotFoundException('Mijoz topilmadi');
    }

    const debtVisit = await this.prisma.visit.findFirst({
      where: billableVisitWhere({
        client_id: clientId,
        debt_amount: { gt: 0 },
      }),
      select: { id: true },
    });

    if (!debtVisit) {
      throw new BadRequestException('Mijozda qarz yo\'q');
    }

    const followup = await this.prisma.debtFollowup.create({
      data: {
        client_id: clientId,
        type: dto.type as DebtFollowupType,
        note: dto.description ?? null,
        promised_amount:
          dto.promisedAmount != null ? new Prisma.Decimal(dto.promisedAmount) : null,
        promised_date: dto.promisedDate ? startOfDay(dto.promisedDate) : null,
        next_followup_date: dto.followupDate ? startOfDay(dto.followupDate) : null,
        registered_by: userId || null,
        modified_by: userId || null,
      },
      include: {
        register_user: { select: { id: true, full_name: true } },
      },
    });

    return this.mapFollowup(followup);
  }

  /**
   * Mijozning follow-up yozuvlari ro'yxati (eng yangisi birinchi)
   */
  async getFollowups(clientId: number, dto: GetFollowupsDto) {
    const client = await this.prisma.client.findUnique({
      where: { id: clientId },
      select: { id: true, full_name: true, phone: true, deleted_at: true },
    });
    if (!client || client.deleted_at) {
      throw new NotFoundException('Mijoz topilmadi');
    }

    const page = dto.page || 1;
    const limit = dto.limit || 20;
    const where: Prisma.DebtFollowupWhereInput = {
      client_id: clientId,
      deleted_at: null,
      ...(dto.type && { type: dto.type as DebtFollowupType }),
    };

    const [items, total] = await Promise.all([
      this.prisma.debtFollowup.findMany({
        where,
        include: { register_user: { select: { id: true, full_name: true } } },
        orderBy: [{ created_at: 'desc' }, { id: 'desc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.debtFollowup.count({ where }),
    ]);

    return {
      client: { id: client.id, fullName: client.full_name, phone: client.phone },
      items: items.map((f) => this.mapFollowup(f)),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
        hasNextPage: page * limit < total,
        hasPrevPage: page > 1,
      },
    };
  }

  private mapFollowup(f: {
    id: number;
    client_id: number;
    type: DebtFollowupType;
    note: string | null;
    promised_date: Date | null;
    promised_amount: Prisma.Decimal | null;
    next_followup_date: Date | null;
    created_at: Date;
    register_user?: { id: number; full_name: string } | null;
  }) {
    return {
      id: f.id,
      client_id: f.client_id,
      type: f.type,
      note: f.note,
      // Eski javob formati bilan moslik uchun
      description: f.note,
      promised_date: f.promised_date,
      promised_amount: f.promised_amount ? money(f.promised_amount) : null,
      next_followup_date: f.next_followup_date,
      created_at: f.created_at,
      created_by: f.register_user ?? null,
    };
  }

  /**
   * Export Excel
   */
  async exportDebtReport(dto: any): Promise<Buffer> {
    const report = await this.getDebtReport({
      start_date: dto.start_date,
      end_date: dto.end_date,
    });

    if (dto.format === 'excel') {
      return this.generateExcel(report);
    }

    throw new BadRequestException('DBT_006');
  }

  private async generateExcel(report: DebtReport): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    // workbook.properties.created = new Date();
    // workbook.properties.creator = 'Klinika CRM';

    const summarySheet = workbook.addWorksheet('Umumiy');
    summarySheet.columns = [
      { header: 'Ko\'rsatkich', key: 'metric', width: 30 },
      { header: 'Qiymat', key: 'value', width: 20 },
    ];
    summarySheet.addRows([
      { metric: 'Umumiy Qarzdorlik', value: report.summary.totalDebt },
      { metric: 'Qarzdor Mijozlar', value: report.summary.totalClients },
      { metric: 'O\'rtacha Qarz', value: report.summary.averageDebt },
      { metric: 'Qarzdorlik Foizi', value: `${report.summary.debtRate}%` },
      { metric: 'Muddati O\'tgan Qarz', value: report.summary.overdueDebt },
    ]);

    const agingSheet = workbook.addWorksheet('Qarz Yoshi');
    agingSheet.columns = [
      { header: 'Yoshi', key: 'age', width: 20 },
      { header: 'Summa', key: 'amount', width: 20 },
      { header: 'Mijozlar', key: 'count', width: 15 },
      { header: 'Ulush (%)', key: 'percentage', width: 15 },
    ];
    agingSheet.addRows(
      report.aging.map((a) => ({
        age: a.ageRange,
        amount: a.amount,
        count: a.count,
        percentage: a.percentage,
      })),
    );

    const debtorsSheet = workbook.addWorksheet('Qarzdor Mijozlar');
    debtorsSheet.columns = [
      { header: 'Mijoz', key: 'name', width: 25 },
      { header: 'Telefon', key: 'phone', width: 15 },
      { header: 'Qarz Summasi', key: 'debt', width: 20 },
      { header: 'Kunlar', key: 'days', width: 15 },
    ];
    debtorsSheet.addRows(
      report.topDebtors.map((d) => ({
        name: d.clientName,
        phone: d.phone,
        debt: d.totalDebt,
        days: d.daysOverdue,
      })),
    );

    return Buffer.from(await workbook.xlsx.writeBuffer() as any);
  }
}
