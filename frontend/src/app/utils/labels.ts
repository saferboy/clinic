/**
 * Status / rol / jins kabi kodlarning o'zbekcha nomlari
 */
export const getStatusLabel = (status: string | undefined | null): string => {
  if (!status) return '';
  const labels: Record<string, string> = {
    scheduled: 'Rejalashtirilgan',
    confirmed: 'Tasdiqlangan',
    'in-progress': 'Davom etmoqda',
    completed: 'Bajarilgan',
    cancelled: 'Bekor qilingan',
    'no-show': 'Kelmadi',
    available: "Bo'sh",
    occupied: 'Band',
    maintenance: "Ta'mirda",
    active: 'Faol',
    inactive: 'Nofaol',
    income: 'Kirim',
    outcome: 'Chiqim',
    cash: 'Naqd',
    card: 'Karta',
    transfer: "O'tkazma",
    // Frontend role nomlari
    admin: 'Admin',
    doctor: 'Shifokor',
    nurse: 'Hamshira',
    receptionist: 'Registrator',
    accountant: 'Buxgalter',
    // Backend role nomlari
    SuperAdmin: 'Super Admin',
    Admin: 'Admin',
    Doctor: 'Shifokor',
    Nurse: 'Hamshira',
    Receptionist: 'Registrator',
    Accountant: 'Buxgalter',
    male: 'Erkak',
    female: 'Ayol',
  };
  return labels[status] || status;
};
