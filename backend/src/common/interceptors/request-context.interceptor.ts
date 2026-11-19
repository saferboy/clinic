import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable } from 'rxjs';
import { requestContext } from '../context/request-context';

/**
 * So'rov kontekstini (AsyncLocalStorage) o'rnatadi. Interceptorlar pipe'lardan oldin ishlaydi,
 * shuning uchun class-validator validatorlari (masalan IsUnique) `:id` ni o'qiy oladi.
 */
@Injectable()
export class RequestContextInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const req = context.switchToHttp().getRequest();
    const rawId = req?.params?.id;
    const paramId = rawId !== undefined && /^\d+$/.test(String(rawId)) ? Number(rawId) : undefined;

    return new Observable((subscriber) =>
      requestContext.run({ paramId }, () => next.handle().subscribe(subscriber)),
    );
  }
}
