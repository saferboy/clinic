/**
 * Soft delete qilinganda unique ustunni (name, login, email) bo'shatish.
 *
 * DB'dagi `@@unique([name])` o'chirilgan yozuvlarni ham hisobga oladi, shuning uchun
 * "Instagram" manbasini o'chirib, qayta yaratib bo'lmasdi (P2002). O'chirilgan yozuv
 * qiymatiga `~del<id>` qo'shimchasi qo'shiladi — tarix saqlanadi, nom esa bo'shaydi.
 */
export function freeUniqueValue(value: string, id: number, maxLength: number): string {
  const suffix = `~del${id}`;
  if (value.endsWith(suffix)) return value;
  return value.slice(0, Math.max(0, maxLength - suffix.length)) + suffix;
}
