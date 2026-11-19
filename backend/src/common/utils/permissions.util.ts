import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { PERMISSION_ACTIONS, PERMISSION_RESOURCES } from '../constants/permissions';

export type PermissionsJson = Record<string, unknown>;

export const isSuperPermissions = (permissions: unknown): boolean =>
  !!permissions && typeof permissions === 'object' && (permissions as PermissionsJson).all === true;

/**
 * Rol permissions JSON'ini whitelist bo'yicha tekshiradi va tozalangan nusxasini qaytaradi.
 * - `{ all: true }` faqat SuperAdmin tomonidan berilishi mumkin
 * - Noma'lum resurs/amal yoki boolean bo'lmagan qiymat — 400
 * - Yo'q amallar `false` bilan to'ldiriladi
 */
export function normalizePermissions(input: unknown, actorIsSuper: boolean): PermissionsJson {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException('permissions obyekt bo\'lishi kerak');
  }
  const obj = input as PermissionsJson;

  if ('all' in obj) {
    if (obj.all !== true || Object.keys(obj).length !== 1) {
      throw new BadRequestException('"all" faqat { all: true } ko\'rinishida bo\'lishi mumkin');
    }
    if (!actorIsSuper) {
      throw new ForbiddenException('To\'liq ruxsat (all) ni faqat SuperAdmin bera oladi');
    }
    return { all: true };
  }

  const result: PermissionsJson = {};
  for (const [resource, actions] of Object.entries(obj)) {
    if (!(PERMISSION_RESOURCES as readonly string[]).includes(resource)) {
      throw new BadRequestException(`Noma'lum resurs: ${resource}`);
    }
    if (actions === null || typeof actions !== 'object' || Array.isArray(actions)) {
      throw new BadRequestException(`${resource}: amallar obyekt bo'lishi kerak`);
    }
    const clean: Record<string, boolean> = {};
    for (const action of PERMISSION_ACTIONS) clean[action] = false;
    for (const [action, value] of Object.entries(actions as Record<string, unknown>)) {
      if (!(PERMISSION_ACTIONS as readonly string[]).includes(action)) {
        throw new BadRequestException(`${resource}: noma'lum amal ${action}`);
      }
      if (typeof value !== 'boolean') {
        throw new BadRequestException(`${resource}.${action} boolean bo'lishi kerak`);
      }
      clean[action] = value;
    }
    result[resource] = clean;
  }
  return result;
}
