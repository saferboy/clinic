import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { User } from '../types';
import { authService, mapBackendUser } from '../api/auth.service';
import { isAuthRejection } from '../api/client';
import { toast } from 'sonner';
import { getErrorMessage } from '../utils/errors';

interface AuthContextType {
  currentUser: User | null;
  login: (login: string, password: string) => Promise<boolean>;
  logout: () => Promise<void>;
  refreshAuth: () => Promise<void>;
  updateProfile: (data: { full_name?: string; email?: string; phone?: string }) => Promise<void>;
  changePassword: (oldPassword: string, newPassword: string) => Promise<void>;
  /** Faqat ilova ochilganda (auth tekshiruvi) true bo'ladi */
  isLoading: boolean;
  error: string | null;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // App yuklanganda tokenlarni tekshirish va user olish
  useEffect(() => {
    const initAuth = async () => {
      const stored = authService.getStoredAuth();

      if (stored && stored.user) {
        // Token mavjud, lekin expire bo'lgan bo'lishi mumkin
        // Avval user ma'lumotlarini backend dan olishga harakat qilamiz
        // Backend vaqtincha javob bermasa (tarmoq xatosi / 5xx) — saqlangan user bilan davom etiladi,
        // keyingi so'rovlar backend tiklangach ishlaydi. Chiqish faqat sessiya rad etilganda (401/403).
        const keepStoredSession = () => setCurrentUser(stored.user as unknown as User);
        try {
          const user = await authService.getMe();
          setCurrentUser(user as User);
        } catch (err) {
          if (!isAuthRejection(err)) {
            keepStoredSession();
          } else {
            // Access token yaroqsiz — refresh qilishga harakat
            try {
              await authService.refreshToken();
              const user = await authService.getMe();
              setCurrentUser(user as User);
            } catch (refreshErr) {
              if (isAuthRejection(refreshErr)) {
                // Sessiya haqiqatan tugagan — faqat lokal tozalash (refreshToken ichida bajarilgan)
                setCurrentUser(null);
              } else {
                keepStoredSession();
              }
            }
          }
        }
      }

      setIsLoading(false);
    };

    initAuth();
  }, []);

  // Login - global isLoading o'zgartirilmaydi (aks holda GuestGuard LoginPage ni unmount qiladi)
  const login = async (login: string, password: string): Promise<boolean> => {
    setError(null);

    try {
      const user = await authService.login({ login, password });
      setCurrentUser(user as User);
      toast.success('Muvaffaqiyatli kirdingiz');
      return true;
    } catch (err: any) {
      const errorMessage = getErrorMessage(err, 'Login yoki parol noto\'g\'ri');
      setError(errorMessage);
      toast.error(errorMessage);
      return false;
    }
  };

  // Logout
  const logout = async () => {
    await authService.logout();
    setCurrentUser(null);
    toast.info('Tizimdan chiqdingiz');
  };

  // Refresh auth
  const refreshAuth = async () => {
    try {
      await authService.refreshToken();
      const user = await authService.getMe();
      setCurrentUser(user as User);
    } catch (err) {
      console.error('Auth refresh failed:', err);
      throw err;
    }
  };

  // Update profile - toast chaqiruvchi sahifada ko'rsatiladi
  const updateProfile = useCallback(async (data: { full_name?: string; email?: string; phone?: string }) => {
    const response = await authService.updateProfile(data);
    if (response.success && response.data) {
      setCurrentUser(prev => {
        const mapped = mapBackendUser(response.data);
        // Profil javobida role bo'lmasa, avvalgisini saqlab qolamiz
        if (prev && (!response.data.role || !mapped.role?.permissions)) {
          return { ...(mapped as User), role: prev.role };
        }
        return mapped as User;
      });
    }
  }, []);

  // Change password - toast chaqiruvchi sahifada ko'rsatiladi
  const changePassword = useCallback(async (oldPassword: string, newPassword: string) => {
    await authService.changePassword(oldPassword, newPassword);
  }, []);

  return (
    <AuthContext.Provider value={{ currentUser, login, logout, refreshAuth, updateProfile, changePassword, isLoading, error }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}

// ─── RBAC: role.permissions JSON asosida ───────────────────────────────────

export type PermissionAction = 'create' | 'read' | 'update' | 'delete';

/**
 * Permissions shakli: { resource: { create, read, update, delete } } yoki { all: true }
 */
export function hasPermission(user: User | null, resource: string, action: PermissionAction | string): boolean {
  if (!user) return false;

  const permissions = user.role?.permissions;

  // SuperAdmin - hamma narsaga ruxsat
  if (permissions?.all === true) return true;

  // Specific permission tekshirish
  return permissions?.[resource]?.[action] === true;
}

/**
 * Sahifa → kerakli ruxsat. null = har qanday autentifikatsiyadan o'tgan foydalanuvchi.
 */
export const PAGE_PERMISSIONS: Record<string, { resource: string; action: PermissionAction } | null> = {
  dashboard: null,
  clients: { resource: 'client', action: 'read' },
  'client-groups': { resource: 'client-group', action: 'read' },
  visits: { resource: 'visit', action: 'read' },
  payments: { resource: 'payment', action: 'read' },
  services: { resource: 'service', action: 'read' },
  rooms: { resource: 'room', action: 'read' },
  departments: { resource: 'department', action: 'read' },
  sources: { resource: 'source', action: 'read' },
  referrals: { resource: 'referral', action: 'read' },
  reports: { resource: 'report', action: 'read' },
  // Profil tabi hammaga ochiq; klinika tabi settings:update talab qiladi (SettingsPage ichida)
  settings: null,
  users: { resource: 'user', action: 'read' },
  'user-roles': { resource: 'role', action: 'read' },
};

/** Sahifaga kirish huquqi (Sidebar va route guard uchun) */
export function canAccessPage(user: User | null, page: string): boolean {
  if (!user) return false;
  // Audit jurnali backendda rol nomi bo'yicha cheklangan
  if (page === 'audit-logs') return ['SuperAdmin', 'Admin'].includes(user.role?.name);
  if (!(page in PAGE_PERMISSIONS)) return false;
  const rule = PAGE_PERMISSIONS[page];
  if (!rule) return true;
  return hasPermission(user, rule.resource, rule.action);
}

/**
 * @deprecated canAccessPage(user, page) dan foydalaning
 */
export function hasAccess(user: User | null, page: string): boolean {
  return canAccessPage(user, page);
}

/**
 * Resurs bo'yicha CRUD ruxsatlari (tugmalarni yashirish uchun)
 */
export function usePermissions(resource: string) {
  const { currentUser } = useAuth();
  return {
    canCreate: hasPermission(currentUser, resource, 'create'),
    canRead: hasPermission(currentUser, resource, 'read'),
    canUpdate: hasPermission(currentUser, resource, 'update'),
    canDelete: hasPermission(currentUser, resource, 'delete'),
  };
}
