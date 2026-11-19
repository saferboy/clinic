import { Injectable, ForbiddenException, NotFoundException, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import * as ExcelJS from 'exceljs';
import { NON_BILLABLE_STATUSES } from '../../../common/finance/visit-finance';
import { computeCommissions, money } from '../common/report-helpers';

/** Visitlarda doctor_id sifatida ishlatilishi mumkin bo'lgan rollar */
const DOCTOR_ROLES = ['Doctor', 'Nurse'];

@Injectable()
export class DoctorPerformanceService {
  private readonly logger = new Logger(DoctorPerformanceService.name);

  constructor(private readonly prisma: PrismaService) {}

  async getDoctorPerformance(
    doctorId: number,
    startDate: Date,
    endDate: Date,
    currentUserId: number,
    currentUserRole: string,
  ) {
    if (!['SuperAdmin', 'Admin', 'Accountant'].includes(currentUserRole) && currentUserId !== doctorId) {
      throw new ForbiddenException('DR_001');
    }

    const doctor = await this.prisma.user.findUnique({
      where: { id: doctorId },
      include: { role: true },
    });

    // Visitlarda Nurse ham shifokor (doctor_id) sifatida biriktirilishi mumkin
    if (!doctor || doctor.deleted_at || !DOCTOR_ROLES.includes(doctor.role?.name ?? '')) {
      throw new NotFoundException('DR_002');
    }

    const visits = await this.prisma.visit.findMany({
      where: {
        doctor_id: doctorId,
        visit_date: { gte: startDate, lt: endDate },
        deleted_at: null,
      },
      include: {
        client: { select: { id: true, created_at: true } },
        visit_services: { where: { deleted_at: null } },
      },
    });

    const [basicMetrics, financialMetrics, timeMetrics] = await Promise.all([
      this.calculateBasicMetrics(visits, doctorId, startDate, endDate),
      this.calculateFinancialMetrics(visits, doctorId, startDate, endDate),
      this.calculateTimeMetrics(visits),
    ]);
    const serviceMetrics = await this.calculateServiceMetrics(visits, financialMetrics.commissionByService);
    const visitStatusMetrics = this.calculateVisitStatusMetrics(visits);

    return {
      doctorId,
      doctorName: doctor.full_name,
      period: { from: startDate, to: endDate },
      basicMetrics,
      financialMetrics: {
        totalRevenue: financialMetrics.totalRevenue,
        commission: financialMetrics.commission,
        averageCheck: financialMetrics.averageCheck,
        averageCommission: financialMetrics.averageCommission,
      },
      serviceMetrics,
      timeMetrics,
      visitStatusMetrics,
    };
  }

  private async calculateBasicMetrics(visits: any[], doctorId: number, startDate: Date, endDate: Date) {
    const totalVisits = visits.length;
    const completedVisits = visits.filter((v) => v.status === 'COMPLETED' || v.status === 'DONE').length;
    const cancelledVisits = visits.filter((v) => v.status === 'CANCELLED').length;
    const noShowVisits = visits.filter((v) => v.status === 'NO_SHOW').length;

    // Davrdagi noyob mijozlar (visitlar soni emas)
    const uniquePatients = new Set<number>(
      visits.map((v) => v.client_id).filter((id: number | null): id is number => id != null),
    );
    const totalPatients = uniquePatients.size;

    // "Qaytgan" = shu shifokorda davr boshlanishidan oldin kamida bitta o'chirilmagan visiti bor mijoz.
    // "Yangi" = qolganlari (shu shifokorga birinchi marta kelganlar). Har doim 0 ≤ returning ≤ total.
    const priorRows = uniquePatients.size
      ? await this.prisma.visit.findMany({
          where: {
            doctor_id: doctorId,
            client_id: { in: Array.from(uniquePatients) },
            visit_date: { lt: startDate },
            deleted_at: null,
          },
          select: { client_id: true },
          distinct: ['client_id'],
        })
      : [];

    const returningPatients = priorRows.length;
    const newPatients = totalPatients - returningPatients;

    return { totalVisits, completedVisits, cancelledVisits, noShowVisits, totalPatients, newPatients, returningPatients };
  }

  private async calculateFinancialMetrics(visits: any[], doctorId: number, startDate: Date, endDate: Date) {
    // Faqat hisobga olinadigan visitlar (CANCELLED/NO_SHOW emas)
    const billable = visits.filter((v) => !NON_BILLABLE_STATUSES.includes(v.status));
    const revenueDec = billable.reduce(
      (sum: Prisma.Decimal, v) => sum.plus(v.total_amount),
      new Prisma.Decimal(0),
    );

    const commissions = await computeCommissions(this.prisma, {
      doctor_id: doctorId,
      visit_date: { gte: startDate, lt: endDate },
    });
    const commissionDec = commissions.byDoctor.get(doctorId) ?? new Prisma.Decimal(0);

    const totalRevenue = money(revenueDec);
    const commission = money(commissionDec);
    const averageCheck = billable.length > 0 ? money(revenueDec.dividedBy(billable.length)) : 0;
    const averageCommission = billable.length > 0 ? money(commissionDec.dividedBy(billable.length)) : 0;

    const commissionByService = new Map<number, number>();
    for (const [key, val] of commissions.byDoctorService) {
      const [, serviceId] = key.split(':');
      commissionByService.set(Number(serviceId), money(val));
    }

    return { totalRevenue, commission, averageCheck, averageCommission, commissionByService };
  }

  private async calculateServiceMetrics(visits: any[], commissionByService: Map<number, number>) {
    const serviceStats = new Map();
    for (const visit of visits) {
      if (NON_BILLABLE_STATUSES.includes(visit.status)) continue;
      for (const vs of visit.visit_services) {
        if (!serviceStats.has(vs.service_id)) {
          serviceStats.set(vs.service_id, { count: 0, revenue: 0 });
        }
        const stat = serviceStats.get(vs.service_id);
        stat.count += vs.quantity;
        stat.revenue += vs.total.toNumber();
      }
    }

    const topServices = await Promise.all(
      Array.from(serviceStats.entries())
        .sort((a: any, b: any) => b[1].count - a[1].count)
        .slice(0, 5)
        .map(async ([serviceId, stat]: [any, any]) => {
          const service = await this.prisma.service.findUnique({
            where: { id: serviceId },
            select: { id: true, name: true },
          });

          return {
            serviceId,
            serviceName: service?.name || 'Noma\'lum',
            count: stat.count,
            revenue: Math.round(stat.revenue * 100) / 100,
            commission: commissionByService.get(serviceId) ?? 0,
          };
        }),
    );

    return {
      totalServices: visits
        .filter((v) => !NON_BILLABLE_STATUSES.includes(v.status))
        .reduce((sum, v) => sum + v.visit_services.length, 0),
      topServices,
    };
  }

  private async calculateTimeMetrics(visits: any[]) {
    const visitRooms = await this.prisma.visitRoom.findMany({
      where: { visit_id: { in: visits.map((v: any) => v.id) }, deleted_at: null },
      select: { started_at: true, ended_at: true },
    });

    let totalMinutes = 0;
    let validRooms = 0;

    for (const room of visitRooms) {
      if (room.started_at && room.ended_at) {
        const duration = (new Date(room.ended_at).getTime() - new Date(room.started_at).getTime()) / 60000;
        totalMinutes += duration;
        validRooms++;
      }
    }

    const averageVisitDuration = validRooms > 0 ? Math.round((totalMinutes / validRooms) * 10) / 10 : 0;
    const workingDays = 30;
    const workingHours = workingDays * 8;
    const efficiency = workingHours > 0 ? Math.min(Math.round((totalMinutes / 60 / workingHours) * 100 * 10) / 10, 100) : 0;

    return { averageVisitDuration, workingHours, efficiency };
  }

  private calculateVisitStatusMetrics(visits: any[]) {
    const total = visits.length;
    const completed = visits.filter((v) => v.status === 'COMPLETED' || v.status === 'DONE').length;
    const cancelled = visits.filter((v) => v.status === 'CANCELLED').length;
    const noShow = visits.filter((v) => v.status === 'NO_SHOW').length;

    return {
      completionRate: total > 0 ? Math.round((completed / total) * 100 * 10) / 10 : 0,
      cancellationRate: total > 0 ? Math.round((cancelled / total) * 100 * 10) / 10 : 0,
      noShowRate: total > 0 ? Math.round((noShow / total) * 100 * 10) / 10 : 0,
    };
  }

  async getDoctorRanking(startDate: Date, endDate: Date, limit: number = 10) {
    // Visitlarda doctor_id sifatida ishlatilgan barcha foydalanuvchilarni olamiz
    const doctorVisitRows = await this.prisma.visit.findMany({
      where: {
        visit_date: { gte: startDate, lte: endDate },
        deleted_at: null,
        doctor_id: { not: null },
      },
      select: { doctor_id: true },
      distinct: ['doctor_id'],
    });

    const doctorIds = doctorVisitRows.map((v) => v.doctor_id!);

    const doctors = doctorIds.length
      ? await this.prisma.user.findMany({
          where: { id: { in: doctorIds }, deleted_at: null },
          select: { id: true, full_name: true },
        })
      : [];

    // Bitta shifokor xatosi (masalan, roli o'zgargan) butun reytingni yiqitmasligi uchun allSettled
    const settled = await Promise.allSettled(
      doctors.map(async (doctor) => {
        const performance = await this.getDoctorPerformance(doctor.id, startDate, endDate, doctor.id, 'Admin');
        const score = this.calculateDoctorScore(performance);

        return {
          doctorId: doctor.id,
          doctorName: doctor.full_name,
          totalVisits: performance.basicMetrics.totalVisits,
          totalRevenue: performance.financialMetrics.totalRevenue,
          commission: performance.financialMetrics.commission,
          completionRate: performance.visitStatusMetrics.completionRate,
          score,
        };
      }),
    );

    const rankings = settled
      .filter((r): r is PromiseFulfilledResult<any> => {
        if (r.status === 'rejected') {
          this.logger.warn(`Doctor ranking: shifokor o'tkazib yuborildi — ${r.reason?.message ?? r.reason}`);
          return false;
        }
        return true;
      })
      .map((r) => r.value);

    rankings.sort((a, b) => b.score - a.score);

    return {
      period: { from: startDate, to: endDate },
      rankings: rankings.slice(0, limit).map((item, index) => ({ ...item, rank: index + 1 })),
    };
  }

  private calculateDoctorScore(performance: any): number {
    const weights = { visits: 0.3, revenue: 0.3, completion: 0.2, efficiency: 0.2 };
    const visitScore = Math.min(performance.basicMetrics.totalVisits / 10, 100);
    const revenueScore = Math.min(performance.financialMetrics.totalRevenue / 10000000, 100);
    const completionScore = performance.visitStatusMetrics.completionRate;
    const efficiencyScore = performance.timeMetrics.efficiency;

    return Math.round(visitScore * weights.visits + revenueScore * weights.revenue + completionScore * weights.completion + efficiencyScore * weights.efficiency) * 10 / 10;
  }

  async exportDoctorPerformance(dto: any, currentUserId: number, currentUserRole: string): Promise<Buffer> {
    const performance = await this.getDoctorPerformance(
      Number(dto.doctorId),
      new Date(dto.start_date + 'T00:00:00'),
      new Date(dto.end_date + 'T23:59:59.999'),
      currentUserId,
      currentUserRole,
    );
    return this.generateExcel(performance);
  }

  private async generateExcel(performance: any): Promise<Buffer> {
    const workbook = new ExcelJS.Workbook();
    // workbook.properties.created = new Date();
    // workbook.properties.creator = 'Klinika CRM';

    const summarySheet = workbook.addWorksheet('Umumiy');
    summarySheet.columns = [
      { header: 'Ko\'rsatkich', key: 'metric', width: 30 },
      { header: 'Qiymat', key: 'value', width: 20 },
    ];
    summarySheet.addRows([
      { metric: 'Shifokor', value: performance.doctorName },
      { metric: 'Jami Visitlar', value: performance.basicMetrics.totalVisits },
      { metric: 'Jami Daromad', value: performance.financialMetrics.totalRevenue },
      { metric: 'Komissiya', value: performance.financialMetrics.commission },
      { metric: 'Yakunlash Foizi', value: `${performance.visitStatusMetrics.completionRate}%` },
    ]);

    return Buffer.from(await workbook.xlsx.writeBuffer() as any);
  }
}
