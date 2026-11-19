import { SetMetadata } from '@nestjs/common';

/** Token talab qilinmaydigan endpoint (login, refresh va h.k.) */
export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Faqat token yetarli bo'lgan endpoint (har qanday faol foydalanuvchi).
 * Masalan: /auth/me, regionlar ro'yxati, klinika sozlamalarini o'qish.
 */
export const AUTHENTICATED_ONLY_KEY = 'authenticatedOnly';
export const AuthenticatedOnly = () => SetMetadata(AUTHENTICATED_ONLY_KEY, true);
