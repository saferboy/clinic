import { SetMetadata } from '@nestjs/common';

export const PERMISSIONS_KEY = 'permissions';

/**
 * Permissions decorator - Endpoint uchun kerakli ruxsatnomalarni belgilaydi.
 * Bir nechta berilsa OR logikasi: kamida bittasi yetarli.
 * Controller yoki handler darajasida qo'yish mumkin (handler ustun).
 *
 * @usage @Permissions('role:create', 'role:read')
 */
export const Permissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
