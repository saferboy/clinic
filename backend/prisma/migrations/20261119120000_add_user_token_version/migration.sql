-- Logout / parol o'zgarishida JWT tokenlarni bekor qilish uchun
ALTER TABLE "users" ADD COLUMN "token_version" INTEGER NOT NULL DEFAULT 0;
