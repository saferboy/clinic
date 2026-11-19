import { createBrowserRouter, Navigate } from 'react-router';
import { DashboardLayout } from './components/layout/DashboardLayout';
import { AuthGuard, GuestGuard } from './components/guards/AuthGuard';
import { PermissionGuard } from './components/guards/PermissionGuard';
import type { ComponentType } from 'react';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { ClientsPage } from './pages/ClientsPage';
import { ClientGroupsPage } from './pages/ClientGroupsPage';
import { VisitsPage } from './pages/VisitsPage';
import { PaymentsPage } from './pages/PaymentsPage';
import { ServicesPage } from './pages/ServicesPage';
import { RoomsPage } from './pages/RoomsPage';
import { DepartmentsPage } from './pages/DepartmentsPage';
import { ReportsPage } from './pages/ReportsPage';
import { SettingsPage } from './pages/SettingsPage';
import { UsersPage } from './pages/UsersPage';
import { UserRolesPage } from './pages/UserRolesPage';
import { SourcesPage } from './pages/SourcesPage';
import { ReferralsPage } from './pages/ReferralsPage';
import { AuditLogsPage } from './pages/AuditLogsPage';

/** Sahifani ruxsat tekshiruvi bilan o'rash */
const guarded = (page: string, Page: ComponentType) => (
  <PermissionGuard page={page}>
    <Page />
  </PermissionGuard>
);

export const router = createBrowserRouter([
  {
    path: '/login',
    element: (
      <GuestGuard>
        <LoginPage />
      </GuestGuard>
    ),
  },
  {
    path: '/',
    element: (
      <AuthGuard>
        <DashboardLayout />
      </AuthGuard>
    ),
    children: [
      { index: true, element: <Navigate to="/dashboard" replace /> },
      { path: 'dashboard', element: guarded('dashboard', DashboardPage) },
      { path: 'clients', element: guarded('clients', ClientsPage) },
      { path: 'client-groups', element: guarded('client-groups', ClientGroupsPage) },
      { path: 'visits', element: guarded('visits', VisitsPage) },
      { path: 'payments', element: guarded('payments', PaymentsPage) },
      { path: 'services', element: guarded('services', ServicesPage) },
      { path: 'rooms', element: guarded('rooms', RoomsPage) },
      { path: 'departments', element: guarded('departments', DepartmentsPage) },
      { path: 'sources', element: guarded('sources', SourcesPage) },
      { path: 'referrals', element: guarded('referrals', ReferralsPage) },
      { path: 'reports', element: guarded('reports', ReportsPage) },
      { path: 'settings', element: guarded('settings', SettingsPage) },
      { path: 'users', element: guarded('users', UsersPage) },
      { path: 'user-roles', element: guarded('user-roles', UserRolesPage) },
      { path: 'audit-logs', element: guarded('audit-logs', AuditLogsPage) },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/dashboard" replace />,
  },
]);
