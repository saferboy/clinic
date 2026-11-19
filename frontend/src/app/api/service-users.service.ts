import { api } from './client';
import type { ApiResponse } from './client';

export type ServiceUserRateType = 'FIXED' | 'PERCENT';

/** Shifokor stavkasi (ServiceUser) */
export interface ServiceUser {
  id: number;
  service_id: number;
  user_id: number;
  type: ServiceUserRateType;
  /** PERCENT: 0–100, FIXED: so'm */
  value: number;
  status: string;
  service?: { id: number; name: string; price: number };
  user?: { id: number; full_name: string | null; role?: { id: number; name: string } | string | null };
}

export interface CreateServiceUserDto {
  service_id: number;
  user_id: number;
  type: ServiceUserRateType;
  value: number;
}

export interface UpdateServiceUserDto {
  type?: ServiceUserRateType;
  value?: number;
  status?: string;
}

export const serviceUsersApi = {
  findMany: (query?: { service_id?: number; user_id?: number; page?: number; limit?: number }) => {
    const params = new URLSearchParams();
    if (query?.service_id) params.set('service_id', String(query.service_id));
    if (query?.user_id) params.set('user_id', String(query.user_id));
    if (query?.page) params.set('page', String(query.page));
    if (query?.limit) params.set('limit', String(query.limit));
    const qs = params.toString();
    return api.get<ApiResponse<ServiceUser[]>>(`/service-users${qs ? `?${qs}` : ''}`, true);
  },

  create: (dto: CreateServiceUserDto) =>
    api.post<ApiResponse<ServiceUser>>('/service-users', dto, true),

  update: (id: number, dto: UpdateServiceUserDto) =>
    api.patch<ApiResponse<ServiceUser>>(`/service-users/${id}`, dto, true),

  remove: (id: number) =>
    api.delete<ApiResponse<ServiceUser>>(`/service-users/${id}`, true),
};
