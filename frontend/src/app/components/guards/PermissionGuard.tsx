import { ReactNode } from 'react';
import { useAuth, canAccessPage } from '../../contexts/AuthContext';
import { ForbiddenPage } from '../../pages/ForbiddenPage';

/**
 * PermissionGuard - sahifa darajasidagi ruxsat tekshiruvi (role.permissions JSON asosida).
 * AuthGuard ichida ishlatiladi; ruxsat bo'lmasa 403 sahifa ko'rsatiladi.
 */
export function PermissionGuard({ page, children }: { page: string; children: ReactNode }) {
  const { currentUser } = useAuth();

  if (!canAccessPage(currentUser, page)) {
    return <ForbiddenPage />;
  }

  return <>{children}</>;
}
