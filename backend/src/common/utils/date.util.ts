/**
 * Sana yordamchilari — process.env.TZ (src/tz.ts, standart Asia/Tashkent) bo'yicha ishlaydi.
 *
 * DIQQAT: `new Date('2026-01-15')` UTC yarim tun sifatida o'qiladi (Toshkentda 05:00),
 * shuning uchun 'YYYY-MM-DD' satrlarini faqat shu funksiyalar orqali o'qing.
 */

const pad = (n: number) => String(n).padStart(2, '0');

/** Mahalliy sana 'YYYY-MM-DD' (toISOString UTC sanasini beradi — ishlatmang) */
export function toLocalDateString(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 'YYYY-MM-DD' yoki ISO satr → mahalliy kun boshi */
export function startOfDay(value: string | Date): Date {
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  d.setHours(0, 0, 0, 0);
  return d;
}

/** 'YYYY-MM-DD' yoki ISO satr → mahalliy kun oxiri (23:59:59.999) */
export function endOfDay(value: string | Date): Date {
  const d = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
  d.setHours(23, 59, 59, 999);
  return d;
}
