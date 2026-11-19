/**
 * Backend xatosidan foydalanuvchiga ko'rsatiladigan xabarni olish.
 *
 * Backend formatlari:
 *  - { message: 'Validation failed', errors: { field: ['msg1', 'msg2'] } }  (HttpValidationPipe)
 *  - { message: string | string[], error, statusCode }                     (HttpExceptionFilter)
 */
export function getErrorMessage(err: unknown, fallback = "Xatolik yuz berdi"): string {
  const e = err as any;
  if (!e) return fallback;
  if (e.name === 'AbortError') return fallback;

  const data = e.data;

  // Validation errors: { field: string[] }
  if (data?.errors && typeof data.errors === 'object') {
    const messages = Object.values(data.errors as Record<string, unknown>)
      .flatMap(v => (Array.isArray(v) ? v : [v]))
      .filter((m): m is string => typeof m === 'string' && m.length > 0);
    if (messages.length > 0) return Array.from(new Set(messages)).join('\n');
  }

  const raw = data?.message;
  if (Array.isArray(raw) && raw.length > 0) return raw.join('\n');
  if (typeof raw === 'string' && raw) return raw;

  if (e.status === 403) return "Bu amal uchun ruxsat yo'q";

  if (typeof e.message === 'string' && e.message) {
    if (e.message.includes('Failed to fetch') || e.message.includes('NetworkError')) {
      return "Tarmoq xatosi: Serverga ulanib bo'lmadi";
    }
    return e.message;
  }
  return fallback;
}
