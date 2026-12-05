const UZ = 'uz-UZ';

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat(UZ).format(Math.abs(amount)) + " so'm";
}

export function formatNumber(value: number): string {
  return value.toLocaleString(UZ);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(UZ);
}

/**
 * Kalendar sanasi (tug'ilgan kun kabi, vaqtsiz) — 'YYYY-MM-DD...' qismini o'zini ko'rsatadi.
 * new Date() orqali o'tkazilmaydi: UTC yarim tuni brauzerning mahalliy vaqtida oldingi kunga siljishi mumkin.
 */
export function formatCalendarDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).toLocaleDateString(UZ) : formatDate(iso);
}

export function formatTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleTimeString(UZ, { hour: '2-digit', minute: '2-digit' });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleString(UZ, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatMonthYear(iso: string | null | undefined): string {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(UZ, { month: 'long', year: 'numeric' });
}
