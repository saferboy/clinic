import { CallHandler, ExecutionContext, Injectable, NestInterceptor, SetMetadata } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, tap } from 'rxjs';
import { AuditAction, AuditService } from './audit.service';

const AUDIT_KEY = 'audit';

interface AuditMeta {
  action: AuditAction;
  failureAction?: AuditAction;
  entity?: string;
}

/**
 * Endpointni audit jurnaliga yozish.
 * @param action  muvaffaqiyatli bo'lganda
 * @param opts.failureAction xato bo'lganda (masalan LOGIN_FAILED); berilmasa xatolar yozilmaydi
 */
export const Audit = (action: AuditAction, opts: { entity?: string; failureAction?: AuditAction } = {}) =>
  SetMetadata(AUDIT_KEY, { action, ...opts } satisfies AuditMeta);

/** Maxfiy maydonlar jurnalga tushmaydi */
const SECRET_KEYS = /password|token|secret/i;
const scrub = (body: unknown): Record<string, unknown> | undefined => {
  if (!body || typeof body !== 'object') return undefined;
  return Object.fromEntries(
    Object.entries(body as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEYS.test(k) ? '***' : v]),
  );
};

@Injectable()
export class AuditInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly audit: AuditService,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const meta = this.reflector.get<AuditMeta | undefined>(AUDIT_KEY, context.getHandler());
    if (!meta) return next.handle();

    const req = context.switchToHttp().getRequest();
    const base = () => ({
      ip: (req.headers?.['x-forwarded-for'] as string)?.split(',')[0]?.trim() || req.ip || null,
      userAgent: (req.headers?.['user-agent'] as string) || null,
      entity: meta.entity,
      details: scrub(req.body),
    });
    const paramId = req.params?.id && /^\d+$/.test(req.params.id) ? Number(req.params.id) : undefined;

    return next.handle().pipe(
      tap({
        next: (result: any) => {
          // login javobida foydalanuvchi data.user ichida keladi
          const loggedIn = result?.data?.user;
          void this.audit.log({
            ...base(),
            action: meta.action,
            userId: req.user?.id ?? loggedIn?.id ?? null,
            login: req.user?.login ?? loggedIn?.login ?? req.body?.login ?? null,
            entityId: paramId ?? result?.data?.id ?? result?.id,
            success: true,
          });
        },
        error: (err: any) => {
          if (!meta.failureAction) return;
          void this.audit.log({
            ...base(),
            action: meta.failureAction,
            userId: req.user?.id ?? null,
            login: req.user?.login ?? req.body?.login ?? null,
            entityId: paramId,
            success: false,
            details: { ...(scrub(req.body) ?? {}), error: err?.response?.code ?? err?.message },
          });
        },
      }),
    );
  }
}
