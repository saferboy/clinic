# Audit checklist (2026-11-19)

Loyiha to'liq audit natijasi. Har bir bosqich alohida tuzatiladi va tekshiriladi.
Belgilar: `[x]` tuzatildi, `[ ]` qilinmagan, `[~]` qisman / qo'lda bajarish kerak.

---

## 1-bosqich — RBAC va xavfsizlik (backend)

- [x] 1.1 Global `JwtAuthGuard` + `RolesGuard` (APP_GUARD), `@Public()` faqat login/refresh/logout/root
- [x] 1.2 `RolesGuard` fail-closed: ruxsat belgilanmagan endpoint → 403; `@AuthenticatedOnly()` umumiy endpointlar uchun
- [x] 1.3 Barcha controller route'lariga `@Permissions('resource:action')` qo'yish
- [x] 1.4 Yangi resurslar: `settings` (klinika sozlamalari), `location` (region/tuman) — seed'ga qo'shish
- [x] 1.5 `RolesGuard`: o'chirilgan / nofaol rol ruxsat bermasin
- [x] 1.6 Users: o'z rolini/statusini o'zgartirish, o'zini o'chirish taqiqlansin
- [x] 1.7 Users: SuperAdmin bo'lmagan foydalanuvchi SuperAdmin'ni tahrirlay/o'chira/reset qila olmasin va SuperAdmin rolini bera olmasin
- [x] 1.8 UserRoles: `permissions` JSON whitelist bo'yicha validatsiya; `all` faqat SuperAdmin; SuperAdmin roli o'zgarmas
- [x] 1.9 Hisobotlar: `@Headers('user-id'/'user-role')` o'rniga JWT (`req.user`)
- [x] 1.10 Visits/Clients/Services/Referrals: `req.user.id` servisga uzatilsin, `userId = 1` default olib tashlansin
- [x] 1.11 JWT secret fallback'lari olib tashlansin, startup'da tekshirilsin
- [~] 1.12 `.env`, `login_resp.json`, `check-admin.ts` ni git'dan chiqarish + secret'larni almashtirish (qo'lda)
- [x] 1.13 Login throttling (brute-force himoya)
- [x] 1.14 Parol siyosati: min 8 belgi + harf + raqam (backend + frontend), reset'da tasodifiy parol
- [x] 1.15 `token_version`: logout / parol o'zgarganda tokenlarni bekor qilish (`token_version`)
- [x] 1.16 helmet, Swagger faqat dev'da, CORS env'dan
- [x] 1.17 Seed: mavjud foydalanuvchi parolini qayta yozmasin, production'da ishlamasin
- [x] 1.18 `@IsUnique` validatori: model nomi xatosi va update'da joriy yozuvni chiqarib tashlash
- [x] 1.19 `SanitizationInterceptor` parol maydonlarini o'zgartirmasin
- [x] 1.20 `query: any` → DTO, `limit` max 100, `sortBy` whitelist

## 2-bosqich — Pul logikasi (backend)

- [x] 2.1 Mijoz balansi formulasi tuzatilsin (bitta umumiy helper)
- [x] 2.2 To'lov yaratish `$transaction` + qator bloklash; `client_id` visitdan olinsin
- [x] 2.3 ClientPaid: visit mavjudligi, mijozga tegishliligi, summa ≤ qarz
- [x] 2.4 Bekor qilingan visitga to'lov qabul qilinmasin
- [x] 2.5 Visit o'chirilganda balans qayta hisoblansin, xona bo'shatilsin
- [x] 2.6 Pul hisob-kitobi `Prisma.Decimal` bilan
- [x] 2.7 To'lov o'chirilganda `modified_by` va visit statusi qaytarilsin

## 3-bosqich — Tashriflar va xonalar (backend)

- [x] 3.1 `UpdateVisitDto` — faqat `doctor_id`, `visit_date`, `description`
- [x] 3.2 Status state machine (§4.2), DONE faqat qarz = 0
- [x] 3.3 CANCELLED/NO_SHOW da xona bo'shatilsin
- [x] 3.4 Xona tayinlashda AVAILABLE tekshiruvi (transaction ichida)
- [x] 3.5 Xona faqat boshqa aktiv VisitRoom bo'lmasa bo'shatilsin
- [x] 3.6 `IN_USE` lifecycle yoki ASSIGNED bo'yicha tekshiruv (xona o'chirish guard)
- [x] 3.7 Takroriy `service_ids`, nofaol xizmatlar, narx = 0 holati
- [x] 3.8 VisitService o'chirish/tahrirlash endpointlari

## 4-bosqich — Frontend kritik xatolar

- [x] 4.1 Route darajasida rol tekshiruvi (`RoleGuard`) + 403 sahifa
- [x] 4.2 Sidebar/guard `hasPermission` (permissions JSON) asosida
- [x] 4.3 Visit vaqti UTC siljishi (`VisitsPage.tsx:153`)
- [x] 4.4 Bo'sh `date_of_birth` → undefined (ClientsPage)
- [x] 4.5 Reports Excel eksport (blob)
- [x] 4.6 VisitsPage mijozlar ro'yxati (`res.data?.data`)
- [x] 4.7 Refresh queue `res.ok` tekshiruvi (`api/client.ts`)
- [x] 4.8 Validatsiya xatolarini ko'rsatuvchi umumiy `getErrorMessage`
- [x] 4.9 Profil yangilanganda user mapper
- [x] 4.10 Login xato bo'lsa forma tozalanmasin
- [x] 4.11 Qidiruvda input fokusini yo'qotmaslik (loading faqat jadvalda)
- [x] 4.12 Dashboard `Promise.allSettled`
- [x] 4.13 Pul inputlari butun son, telefon validatsiyasi, double-submit himoyasi
- [x] 4.14 Visits: inline status o'zgarishi workflow'ga bo'ysunsin; qidiruv/statistika server tomonda
- [x] 4.15 Kalendar: dushanbadan, mahalliy sana, sana oralig'i bo'yicha so'rov
- [x] 4.16 `credentials` header xatosi, fallback URL
- [x] 4.17 `tsconfig.json` + `typescript` + `tsc --noEmit`
- [x] 4.18 mockData/legacy typelarni tozalash

## 5-bosqich — Hisobotlar (backend)

- [x] 5.1 Asia/Tashkent vaqt zonasi bo'yicha kun chegaralari
- [x] 5.2 `completedVisits +=` (daily, monthly)
- [x] 5.3 Dashboard: Doctor uchun 500 (doctor_id faqat Visit'ga)
- [x] 5.4 Doctor-performance: `:doctorId` param, Nurse, yangi/qaytgan bemorlar
- [x] 5.5 Komissiya: tarixiy narx, bekor qilinganlarni chiqarish, N+1
- [x] 5.6 Client report: to'langan summa ikki marta; count filtrlari
- [x] 5.7 O'chirilgan/bekor qilingan visitlarni hisobotlardan chiqarish
- [x] 5.8 Dashboard metrikalari (visitTrend kun bo'yicha, occupancy ≤100%, sort, retention)
- [x] 5.9 Debt report: DB pagination, lastPaymentDate, null client

## 6-bosqich — Schema va ma'lumot yaxlitligi

- [x] 6.1 Soft delete qilinganda unique qiymat bo'shatiladi (`~del<id>`) + eski yozuvlar uchun migratsiya
- [x] 6.2 `onDelete: Cascade` → `Restrict` (VisitService, VisitRoom, VisitReferral)
- [x] 6.3 Parent o'chirishda bog'liq yozuvlarni tekshirish
- [~] 6.4 Javob formatlarini bir xillashtirish — ataylab qoldirildi: frontend shu formatlarga bog'langan; yangi endpointlar `{success, data, pagination}` formatida

## 7-bosqich — Yangi funksiyalar

- [x] 7.1 ServiceUser CRUD (doktor stavkalari FIXED/PERCENT)
- [x] 7.2 Avansni qarzga yo'naltirish, refund
- [x] 7.3 DebtFollowup modeli
- [x] 7.4 Xona bandligi hisoboti
- [x] 7.5 Mijoz kartochkasi (tashriflar, to'lovlar, balans)
- [x] 7.6 Telefon maskasi, pul formatlash inputi
- [x] 7.7 Visits/Payments/Users Excel eksport
- [x] 7.8 Audit log (xavfsizlik hodisalari)

---

## Qo'shimcha tuzatilganlar
- [x] Mijoz ismida o'zbekcha ʻ ʼ ‘ ’ belgilari va nuqta qabul qilinadi
- [x] Telefon bo'yicha qisman qidiruv (`/clients?phone=90123`)
- [x] Mijoz tug'ilgan sanasini tozalash (`date_of_birth: null`)
- [x] CORS `exposedHeaders: Content-Disposition` (yuklab olinadigan fayl nomi)
- [x] Shifokor stavkalari UI, avansdan to'lash, audit jurnali sahifasi (frontend)

## Qo'lda bajarish kerak
1. `cd backend && npx prisma migrate deploy` — 4 ta yangi migratsiya (token_version, restrict + unique bo'shatish, debt_followups, audit_logs)
2. `npx ts-node prisma/seeds/user-roles.seed.ts` — Admin roliga `settings`, `location` ruxsatlari
3. 1.12 — maxfiy fayllarni git'dan chiqarish va secret'larni almashtirish

## 2026-11-20 — ishga tushirish va E2E test
- [x] Docker'da PostgreSQL ko'tarildi (port **15432**: Windows 5358–5457 portlarini band qilgan, `backend/.env` dagi `POSTGRES_PORT` va `DATABASE_URL` yangilandi)
- [x] `prisma migrate deploy` — 8 ta migratsiya qo'llandi, `migrate diff` schema bilan farq yo'q
- [x] Seed: rollar, foydalanuvchilar, mijozlar, xonalar, xizmatlar, tavsiyalar
- [x] API E2E: 79 ta tekshiruvdan 77 tasi o'tdi, qolgan 2 tasi kutilgan holat (test so'rovida majburiy `name` maydoni yo'q edi; stavka oldingi ishga tushirishda yaratilgani uchun takrori to'g'ri rad etildi)
- [x] Brauzer: 6 ta rol bilan barcha sahifalar ochildi, konsol xatolari bartaraf etildi
- [x] Ma'lumotnoma ro'yxatlari (`/sources`, `/client-groups`, `/departments`, `/user-roles/all`) ularni ishlatadigan sahifa ruxsati bilan ham ochiladi
- [x] Dashboard ruxsat bo'lmagan endpointlarga so'rov yubormaydi
- [x] Bekor qilingan va kelinmagan tashriflarda qarz ko'rsatilmaydi
