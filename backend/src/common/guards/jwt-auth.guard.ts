import { Injectable, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { ICurrentUser } from '../interfaces/current-user.interface';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

/**
 * Global JWT guard (APP_GUARD). `@Public()` bilan belgilangan endpointlar o'tkazib yuboriladi.
 */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(private readonly reflector: Reflector) {
    super();
  }

  canActivate(context: ExecutionContext) {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;
    return super.canActivate(context);
  }

  handleRequest<TUser = ICurrentUser>(err: any, user: TUser | null): TUser {
    if (err || !user) {
      throw err || new UnauthorizedException('Token noto\'g\'ri yoki amal qilmaydi');
    }
    return user;
  }
}
