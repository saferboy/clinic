import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { GetDashboardMetricsDto, DashboardPeriod } from './dto/get-dashboard-metrics.dto';
import * as ExcelJS from 'exceljs';
import { NON_BILLABLE_STATUSES } from '../../../common/finance/visit-finance';
import { endOfDay, startOfDay, toLocalDateString } from '../../../common/utils/date.util';
import { billableVisitWhere, computeCashFlow, money } from '../common/report-helpers';

@Injectable()
export class DashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getDashboardMetrics(dto: GetDashboardMetricsDto, currentUserId: number, currentUserRole: string) {
    const periodType = dto.period || DashboardPeriod.MONTH;
    const { from, to } = this.getDateRange(periodType, dto.from, dto.to);
    const filters = this.getRoleFilters(currentUserId, currentUserRole);

    const [kpis, charts, alerts] = await Promise.all([
      this.calculateKPIs(from, to, filters),
      this.calculateCharts(from, to, filters),
      this.calculateAlerts(from, filters),
    ]);

    return {
      period: { from, to, type: periodType },
      kpis,
      charts,
      alerts,
      lastUpdated: new Date(),
    };
  }

  private getDateRange(periodType: string, fromStr?: string, toStr?: string) {
    const now = new Date();
    let from = new Date();
    let to = now;

    switch (periodType) {
      case 'today':
        from.setHours(0, 0, 0, 0);
        break;
      case 'week':
        from.setDate(now.getDate() - 7);
        break;
      case 'month':
        from.setMonth(now.getMonth() - 1);
        break;
      case 'year':
        from.setFullYear(now.getFullYear() - 1);
        break;
      case 'custom':
        // Mahalliy (Asia/Tashkent) kun chegaralari: from → 00:00, to → 23:59:59.999
        from = fromStr ? startOfDay(fromStr) : startOfDay(now);
        to = toStr ? endOfDay(toStr) : now;
        if (from > to) {
          throw new BadRequestException('RPT_001');
        }
        break;
    }

    return { from, to };
  }

  /** Visit modeliga qo'llanadigan filtr (Doctor faqat o'z tashriflarini ko'radi) */
  private getRoleFilters(userId: number, role: string) {
    const filters: { doctor_id?: number } = {};
    if (role === 'Doctor' && userId) {
      filters.doctor_id = userId;
    }
    return filters;
  }

  /** Client modelida doctor_id yo'q — shu doktorga tashrif buyurganlar */
  private clientFilter(filters: { doctor_id?: number }) {
    return filters.doctor_id
      ? { visits: { some: { doctor_id: filters.doctor_id, deleted_at: null } } }
      : {};
  }

  private async calculateKPIs(from: Date, to: Date, filters: any) {
    const [visitStats, paymentStats, clientStats, roomStats, debtStats] = await Promise.all([
      this.getVisitStats(from, to, filters),
      this.getPaymentStats(from, to, filters),
      this.getClientStats(from, to, filters),
      this.getRoomStats(from, to, filters),
      this.getDebtStats(from, to, filters),
    ]);

    const averageCheck = visitStats.billableVisits > 0
      ? Math.round((visitStats.totalRevenue / visitStats.billableVisits) * 100) / 100
      : 0;

    const retentionRate = await this.calculateRetentionRate(from, to, filters);
    // Hozir band xonalar / jami faol xonalar (≤ 100%)
    const occupancyRate = roomStats.totalRooms > 0
      ? Math.min(Math.round((roomStats.occupiedRooms / roomStats.totalRooms) * 100 * 10) / 10, 100)
      : 0;

    const debtRate = visitStats.totalRevenue > 0
      ? Math.round((debtStats.totalDebt / visitStats.totalRevenue) * 100 * 10) / 10
      : 0;

    return {
      totalVisits: visitStats.totalVisits,
      completedVisits: visitStats.completedVisits,
      totalRevenue: paymentStats.totalRevenue,
      averageCheck,
      retentionRate,
      occupancyRate,
      debtRate,
      totalClients: clientStats.totalClients,
      newClients: clientStats.newClients,
      totalDoctors: clientStats.activeDoctors,
    };
  }

  private async getVisitStats(from: Date, to: Date, filters: any) {
    const totalVisits = await this.prisma.visit.count({
      where: { visit_date: { gte: from, lt: to }, deleted_at: null, ...filters },
    });

    const visitsByStatus = await this.prisma.visit.groupBy({
      by: ['status'],
      _count: { id: true },
      where: { visit_date: { gte: from, lt: to }, deleted_at: null, ...filters },
    });

    const completedVisits = visitsByStatus
      .filter((v) => v.status === 'COMPLETED' || v.status === 'DONE')
      .reduce((sum, v) => sum + v._count.id, 0);

    // Hisobga olinadigan visitlar (CANCELLED/NO_SHOW emas) summasi
    const billable = await this.prisma.visit.aggregate({
      where: billableVisitWhere({ visit_date: { gte: from, lt: to }, ...filters }),
      _sum: { total_amount: true },
      _count: { id: true },
    });
    const totalRevenue = billable._sum.total_amount?.toNumber() || 0;

    return { totalVisits, completedVisits, totalRevenue, billableVisits: billable._count.id };
  }

  private async getPaymentStats(from: Date, to: Date, filters: any) {
    // To'lovlar sahifasidagi "Jami kirim" bilan bir xil: visit to'lovlari + mijoz (oldindan) to'lovlari + boshqa kirimlar
    const cash = await computeCashFlow(this.prisma, { gte: from, lt: to }, filters.doctor_id);
    return { totalRevenue: cash.totalIncome };
  }

  private async getClientStats(from: Date, to: Date, filters: any) {
    // Shifokor uchun — faqat unga tashrif buyurgan mijozlar (newClients bilan bir xil filtr)
    const totalClients = await this.prisma.client.count({
      where: { deleted_at: null, status: 'ACTIVE', ...this.clientFilter(filters) },
    });
    const newClients = await this.prisma.client.count({
      where: { created_at: { gte: from, lt: to }, deleted_at: null, ...this.clientFilter(filters) },
    });

    // Shifokorlar hisoboti bilan bir xil: tashrif biriktiriladigan xodimlar (Doctor + Nurse), faqat faollari
    const activeDoctors = await this.prisma.user.count({
      where: { role: { name: { in: ['Doctor', 'Nurse'] } }, status: 'ACTIVE', deleted_at: null },
    });

    return { totalClients, newClients, activeDoctors };
  }

  private async getRoomStats(from: Date, to: Date, filters: any) {
    const activeRoomWhere = { record_status: 'ACTIVE' as const, deleted_at: null };
    const totalRooms = await this.prisma.room.count({ where: activeRoomWhere });

    // Hozir band xonalar: status = OCCUPIED yoki faol (ASSIGNED/IN_USE) VisitRoom'i bor — noyob room_id
    const [occupiedByStatus, activeVisitRooms] = await Promise.all([
      this.prisma.room.findMany({
        where: { ...activeRoomWhere, status: 'OCCUPIED' },
        select: { id: true },
      }),
      this.prisma.visitRoom.findMany({
        where: {
          status: { in: ['ASSIGNED', 'IN_USE'] },
          deleted_at: null,
          room: activeRoomWhere,
          visit: { deleted_at: null },
        },
        select: { room_id: true },
        distinct: ['room_id'],
      }),
    ]);
    const occupied = new Set<number>(occupiedByStatus.map((r) => r.id));
    activeVisitRooms.forEach((vr) => vr.room_id != null && occupied.add(vr.room_id));
    const occupiedRooms = Math.min(occupied.size, totalRooms);

    return { totalRooms, occupiedRooms };
  }

  private async getDebtStats(from: Date, to: Date, filters: any) {
    const totalDebt = (await this.prisma.visit.aggregate({
      where: billableVisitWhere({ visit_date: { gte: from, lt: to }, debt_amount: { gt: 0 }, ...filters }),
      _sum: { debt_amount: true },
    }))._sum.debt_amount?.toNumber() || 0;

    return { totalDebt };
  }

  private async calculateRetentionRate(from: Date, to: Date, filters: any) {
    const previousFrom = new Date(from);
    previousFrom.setDate(previousFrom.getDate() - 30);

    const previousClients = await this.prisma.client.findMany({
      where: { created_at: { gte: previousFrom, lt: from }, deleted_at: null, ...this.clientFilter(filters) },
      select: { id: true },
    });

    // Qaytgan mijozlar soni — tashriflar emas, alohida mijozlar
    const returned = await this.prisma.visit.groupBy({
      by: ['client_id'],
      where: {
        visit_date: { gte: from, lt: to },
        client_id: { in: previousClients.map((c) => c.id) },
        deleted_at: null,
        ...filters,
      },
    });
    const returnedClients = returned.length;

    return previousClients.length > 0
      ? Math.round((returnedClients / previousClients.length) * 100 * 10) / 10
      : 0;
  }

  private async calculateCharts(from: Date, to: Date, filters: any) {
    // Trend: mahalliy kun bo'yicha guruhlash (visit_date timestamp bo'yicha emas)
    const trendVisits = await this.prisma.visit.findMany({
      where: { visit_date: { gte: from, lt: to }, deleted_at: null, ...filters },
      select: { visit_date: true, total_amount: true, status: true },
    });
    const trendMap = new Map<string, { count: number; revenue: Prisma.Decimal }>();
    for (const v of trendVisits) {
      const day = toLocalDateString(v.visit_date);
      const item = trendMap.get(day) ?? { count: 0, revenue: new Prisma.Decimal(0) };
      item.count += 1;
      if (!NON_BILLABLE_STATUSES.includes(v.status)) {
        item.revenue = item.revenue.plus(v.total_amount);
      }
      trendMap.set(day, item);
    }
    // Davrdagi har bir kun (tashrif bo'lmagan kunlar 0) — aks holda grafik siyrak nuqtalar orasini silliq chizib yuboradi
    const visitTrend: { date: string; count: number; revenue: number }[] = [];
    const lastDay = toLocalDateString(to);
    for (let d = startOfDay(from); ; d.setDate(d.getDate() + 1)) {
      const day = toLocalDateString(d);
      const v = trendMap.get(day);
      visitTrend.push({ date: day, count: v?.count ?? 0, revenue: v ? money(v.revenue) : 0 });
      if (day >= lastDay) break;
    }

    // Xizmatlar taqsimoti: o'chirilgan va CANCELLED/NO_SHOW visitlar chiqarib tashlanadi
    const serviceDistribution = await this.prisma.visitService.groupBy({
      by: ['service_id'],
      _count: { id: true },
      _sum: { total: true },
      where: {
        created_at: { gte: from, lt: to },
        deleted_at: null,
        service_id: { not: null },
        visit: billableVisitWhere({ ...filters }),
      },
    });

    const topServices = serviceDistribution
      .sort(
        (a, b) =>
          b._count.id - a._count.id ||
          (b._sum.total?.toNumber() || 0) - (a._sum.total?.toNumber() || 0),
      )
      .slice(0, 10);

    return {
      visitTrend,
      serviceDistribution: topServices.map((s) => ({
        serviceId: s.service_id!,
        count: s._count.id,
        revenue: s._sum.total?.toNumber() || 0,
      })),
    };
  }

  private async calculateAlerts(from: Date, filters: any) {
    const now = new Date();
    const todayStart = new Date(now.setHours(0, 0, 0, 0));
    const todayEnd = new Date(now.setHours(23, 59, 59, 999));

    const scheduledVisits = await this.prisma.visit.count({
      where: { visit_date: { gte: todayStart, lt: todayEnd }, status: 'SCHEDULED', deleted_at: null, ...filters },
    });

    const debtClients = await this.prisma.client.count({
      where: {
        visits: { some: billableVisitWhere({ debt_amount: { gt: 0 }, ...filters }) },
        deleted_at: null,
      },
    });

    const availableRooms = await this.prisma.room.count({
      where: { status: 'AVAILABLE', record_status: 'ACTIVE', deleted_at: null },
    });

    // Xizmat ko'rsatilgan, lekin to'lanmagan — zudlik bilan undirish kerak.
    // (DONE da qarz bo'lmaydi: qarz 0 bo'lsa COMPLETED → DONE, to'lov o'chsa DONE → COMPLETED)
    const pendingPayments = await this.prisma.visit.count({
      where: { debt_amount: { gt: 0 }, status: 'COMPLETED', deleted_at: null, ...filters },
    });

    // Hali yakunlanmagan, qarzi bor — to'lov kutilmoqda (odatiy holat, ma'lumot uchun)
    const upcomingPayments = await this.prisma.visit.count({
      where: { debt_amount: { gt: 0 }, status: { in: ['SCHEDULED', 'IN_PROGRESS'] }, deleted_at: null, ...filters },
    });

    return { scheduledVisits, debtClients, availableRooms, pendingPayments, upcomingPayments };
  }

  async exportDashboard(dto: any): Promise<Buffer> {
    const metrics = await this.getDashboardMetrics({ period: dto.period }, 1, 'Admin');
    return this.generateExcel(metrics);
  }

  private async generateExcel(metrics: any): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    // workbook.properties.created = new Date();
    // workbook.properties.creator = 'Klinika CRM';

    const kpiSheet = workbook.addWorksheet('KPIs');
    kpiSheet.columns = [
      { header: 'Ko\'rsatkich', key: 'metric', width: 30 },
      { header: 'Qiymat', key: 'value', width: 20 },
    ];
    kpiSheet.addRows([
      { metric: 'Jami Visitlar', value: metrics.kpis.totalVisits },
      { metric: 'Jami Kirim', value: metrics.kpis.totalRevenue },
      { metric: 'O\'rtacha Check', value: metrics.kpis.averageCheck },
      { metric: 'Mijoz Qaytish', value: `${metrics.kpis.retentionRate}%` },
      { metric: 'Xona Bandligi', value: `${metrics.kpis.occupancyRate}%` },
      { metric: 'Qarzdorlik', value: `${metrics.kpis.debtRate}%` },
    ]);

    const alertsSheet = workbook.addWorksheet('Tezkor Xabarlar');
    alertsSheet.columns = [
      { header: 'Xabar', key: 'alert', width: 30 },
      { header: 'Son', key: 'count', width: 15 },
    ];
    alertsSheet.addRows([
      { alert: 'Rejalashtirilgan Visitlar', count: metrics.alerts.scheduledVisits },
      { alert: 'Qarzdor Mijozlar', count: metrics.alerts.debtClients },
      { alert: 'Bo\'sh Xonalar', count: metrics.alerts.availableRooms },
      { alert: "To'lanmagan tashriflar (yakunlangan)", count: metrics.alerts.pendingPayments },
      { alert: "To'lov kutilmoqda (yakunlanmagan)", count: metrics.alerts.upcomingPayments },
    ]);

    return Buffer.from(await workbook.xlsx.writeBuffer() as any);
  }
}
