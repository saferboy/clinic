/**
 * Foydalanuvchi ma'lumotlari (Request.user uchun) — JwtStrategy.validate() qaytaradi
 */
export interface ICurrentUser {
  id: number;
  login: string;
  role_id?: number;
  role_name: string;
  role_permissions?: Record<string, unknown>;
  role?: {
    id: number;
    name: string;
    status: string;
    deleted_at: Date | null;
    permissions: unknown;
  };
}

/**
 * Request object with user
 */
export interface IRequestWithUser extends Request {
  user: ICurrentUser;
}
