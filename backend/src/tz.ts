/**
 * Jarayon vaqt zonasi — main.ts da BIRINCHI import qilinadi.
 * Hisobotlardagi kun chegaralari (00:00–23:59) klinika vaqti bo'yicha hisoblanadi.
 * O'zbekistonda yozgi vaqt yo'q (doimiy UTC+5).
 */
process.env.TZ = process.env.APP_TZ || 'Asia/Tashkent';
