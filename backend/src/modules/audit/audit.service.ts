import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';

export type AuditAction =
  | 'LOGIN_SUCCESS'
  | 'LOGIN_FAILED'
  | 'LOGOUT'
  | 'PASSWORD_CHANGED'
  | 'PASSWORD_RESET'
  | 'USER_CREATED'
  | 'USER_UPDATED'
  | 'USER_DELETED'
  | 'ROLE_CREATED'
  | 'ROLE_UPDATED'
  | 'ROLE_DELETED';

export interface AuditEntry {
  action: AuditAction;
  userId?: number | null;
  login?: string | null;
  entity?: string;
  entityId?: number;
  success?: boolean;
  details?: Record<string, unknown>;
  ip?: string | null;
  userAgent?: string | null;
}

/**
 * Audit jurnali. Yozishdagi xato asosiy amalni buzmasligi uchun xatolar faqat log qilinadi.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger(AuditService.name);

  constructor(private readonly prisma: PrismaService) {}

  async log(entry: AuditEntry): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          action: entry.action,
          user_id: entry.userId ?? null,
          login: entry.login?.slice(0, 50) ?? null,
          entity: entry.entity,
          entity_id: entry.entityId,
          success: entry.success ?? true,
          details: (entry.details ?? undefined) as Prisma.InputJsonValue | undefined,
          ip: entry.ip?.slice(0, 64) ?? null,
          user_agent: entry.userAgent?.slice(0, 255) ?? null,
        },
      });
    } catch (e) {
      this.logger.error(`Audit yozilmadi (${entry.action}): ${(e as Error).message}`);
    }
  }

  async findMany(query: { page?: number; limit?: number; action?: string; user_id?: number; date_from?: Date; date_to?: Date }) {
    const page = Math.max(1, query.page ?? 1);
    const limit = Math.min(Math.max(1, query.limit ?? 50), 200);
    const where: Prisma.AuditLogWhereInput = {
      ...(query.action ? { action: query.action } : {}),
      ...(query.user_id ? { user_id: query.user_id } : {}),
      ...(query.date_from || query.date_to
        ? { created_at: { gte: query.date_from, lte: query.date_to } }
        : {}),
    };
    const [data, total] = await Promise.all([
      this.prisma.auditLog.findMany({ where, orderBy: { created_at: 'desc' }, skip: (page - 1) * limit, take: limit }),
      this.prisma.auditLog.count({ where }),
    ]);
    return { success: true, data, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } };
  }
}
