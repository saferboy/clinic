/**
 * O'zbekiston telefon raqamlari: +998XXXXXXXXX
 */
export const PHONE_REGEX = /^\+998\d{9}$/;

/** Raqamni +998XXXXXXXXX formatga keltirish (iloji bo'lsa), aks holda trim qilingan qiymat */
export function normalizePhone(value: string): string {
  const digits = value.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('998')) return '+' + digits;
  if (digits.length === 9) return '+998' + digits;
  return value.trim();
}

export function isValidPhone(value: string): boolean {
  return PHONE_REGEX.test(normalizePhone(value));
}

/** Xato bo'lsa xabar, aks holda null */
export function validatePhone(value: string, required = true): string | null {
  if (!value.trim()) return required ? 'Telefon raqam kiritilishi shart' : null;
  return isValidPhone(value) ? null : "Telefon raqam +998901234567 formatda bo'lishi kerak";
}

/**
 * Kiritish maskasi: "+998 90 123 45 67" ko'rinishida formatlash.
 * Saqlashda normalizePhone() bilan +998901234567 ga o'giriladi.
 */
export function formatPhoneInput(value: string): string {
  let digits = value.replace(/\D/g, '');
  if (!digits) return '';
  // "+998" ni o'chirayotganda maydonni tozalash
  if (digits.length < 3 && '998'.startsWith(digits)) return '';
  if (!digits.startsWith('998')) {
    digits = '998' + digits;
  }
  digits = digits.slice(0, 12);
  const rest = digits.slice(3);
  const parts = [rest.slice(0, 2), rest.slice(2, 5), rest.slice(5, 7), rest.slice(7, 9)].filter(Boolean);
  return '+998' + (parts.length ? ' ' + parts.join(' ') : '');
}

/** Qidiruv maydoni raqamlardan iboratmi (telefon bo'yicha qidirish uchun) */
export function isPhoneQuery(value: string): boolean {
  const v = value.trim();
  return v.length > 0 && /^[+\d\s()-]+$/.test(v) && /\d/.test(v);
}

/** To'liq telefon raqam bo'lsa (backend phone filtri aniq moslik qiladi) normalizatsiya qilingan qiymat */
export function completePhoneOrNull(value: string): string | null {
  const n = normalizePhone(value);
  return PHONE_REGEX.test(n) ? n : null;
}
