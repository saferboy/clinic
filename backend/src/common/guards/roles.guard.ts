import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { PERMISSIONS_KEY } from '../decorators/permissions.decorator';
import { IS_PUBLIC_KEY, AUTHENTICATED_ONLY_KEY } from '../decorators/public.decorator';

/**
 * Global RBAC guard (APP_GUARD, JwtAuthGuard dan keyin ishlaydi).
 *
 * Fail-closed: endpointda `@Public()`, `@AuthenticatedOnly()`, `@Permissions()` yoki `@Roles()`
 * bo'lmasa — 403. Shu tariqa yangi endpoint ruxsatsiz ochiq qolib ketmaydi.
 *
 * request.user JwtStrategy tomonidan har so'rovda DB dan yuklanadi (role bilan).
 */
@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const targets = [context.getHandler(), context.getClass()];

    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, targets)) {
      return true;
    }

    const user = context.switchToHttp().getRequest().user;
    if (!user) {
      throw new ForbiddenException('Token talab qilinadi');
    }

    const role = user.role;
    if (!role || role.deleted_at || role.status !== 'ACTIVE') {
      throw new ForbiddenException('Foydalanuvchi roli faol emas');
    }

    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, targets);
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(ROLES_KEY, targets);
    const authenticatedOnly = this.reflector.getAllAndOverride<boolean>(AUTHENTICATED_ONLY_KEY, targets);

    const hasPermissionRule = !!requiredPermissions?.length;
    const hasRoleRule = !!requiredRoles?.length;

    if (!hasPermissionRule && !hasRoleRule) {
      if (authenticatedOnly) return true;
      throw new ForbiddenException('Bu endpoint uchun ruxsat belgilanmagan');
    }

    const rolePermissions = (role.permissions ?? {}) as Record<string, any>;

    // SuperAdmin
    if (rolePermissions.all === true) return true;

    if (hasRoleRule && requiredRoles.includes(role.name)) return true;

    if (hasPermissionRule) {
      const ok = requiredPermissions.some((permission) => {
        const [resource, action] = permission.split(':');
        return rolePermissions?.[resource]?.[action] === true;
      });
      if (ok) return true;
    }

    const needed = [...(requiredPermissions ?? []), ...(requiredRoles ?? [])];
    throw new ForbiddenException(`Ruxsat yo'q: ${needed.join(' yoki ')}`);
  }
}
