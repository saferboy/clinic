export type UserRole = 'SuperAdmin' | 'Admin' | 'Doctor' | 'Nurse' | 'Receptionist' | 'Accountant';

// UserRole (backend dan)
export interface BackendUserRole {
  id: number;
  name: string;
  description: string | null;
  permissions: Record<string, any> | null;
  status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
  created_at: string;
  updated_at: string;
  registered_by: number | null;
  modified_by: number | null;
}

export interface User {
  id: number;
  login: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  role: {
    id: number;
    name: UserRole;
    permissions: Record<string, any>;
  };
  specialty?: string;
  status?: string;
}

// Backend dan keladigan raw user type
export interface BackendUser {
  id: number;
  login: string;
  full_name: string | null;
  email: string | null;
  phone: string | null;
  status: string;
  role_id: number | null;
  role: {
    id: number;
    name: string;
    permissions: Record<string, any>;
  } | null;
  created_at: string;
  updated_at: string;
}

export interface Service {
  id: number;
  name: string;
  price: number;
  department_id: number | null;
  duration_min: number;
  description: string | null;
  status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
  department?: { id: number; name: string };
  _count?: { service_users: number; visit_services: number };
}

export interface Room {
  id: number;
  name: string;
  room_number: string | null;
  department_id: number | null;
  status: 'AVAILABLE' | 'OCCUPIED' | 'MAINTENANCE' | 'CLOSED';
  description: string | null;
  record_status: 'ACTIVE' | 'INACTIVE' | 'ARCHIVED';
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
  registered_by: number | null;
  modified_by: number | null;
  department?: {
    id: number;
    name: string;
  };
  _count?: {
    visit_rooms: number;
  };
}
