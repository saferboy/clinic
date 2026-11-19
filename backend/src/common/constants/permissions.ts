/**
 * Tizimdagi barcha permission resurslari va amallari.
 * Rol permissions JSON faqat shu kalitlardan iborat bo'lishi mumkin
 * (SuperAdmin uchun `{ all: true }`).
 */
export const PERMISSION_RESOURCES = [
  'client',
  'client-group',
  'visit',
  'payment',
  'service',
  'room',
  'department',
  'report',
  'user',
  'role',
  'source',
  'referral',
  'settings',
  'location',
] as const;

export const PERMISSION_ACTIONS = ['create', 'read', 'update', 'delete'] as const;

export type PermissionResource = (typeof PERMISSION_RESOURCES)[number];
export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

export const SUPER_ADMIN_ROLE = 'SuperAdmin';
