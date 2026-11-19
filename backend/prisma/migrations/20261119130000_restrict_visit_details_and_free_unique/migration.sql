-- 6.2: Xizmat/xona/tavsiya yoki visit qattiq o'chirilganda tashrif tarixi (line item) yo'qolmasin
ALTER TABLE "visit_services" DROP CONSTRAINT "visit_services_service_id_fkey";
ALTER TABLE "visit_services" ADD CONSTRAINT "visit_services_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "services"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_services" DROP CONSTRAINT "visit_services_visit_id_fkey";
ALTER TABLE "visit_services" ADD CONSTRAINT "visit_services_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "visit_rooms" DROP CONSTRAINT "visit_rooms_room_id_fkey";
ALTER TABLE "visit_rooms" ADD CONSTRAINT "visit_rooms_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "rooms"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_rooms" DROP CONSTRAINT "visit_rooms_visit_id_fkey";
ALTER TABLE "visit_rooms" ADD CONSTRAINT "visit_rooms_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "visit_referrals" DROP CONSTRAINT "visit_referrals_referral_id_fkey";
ALTER TABLE "visit_referrals" ADD CONSTRAINT "visit_referrals_referral_id_fkey" FOREIGN KEY ("referral_id") REFERENCES "referrals"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "visit_referrals" DROP CONSTRAINT "visit_referrals_visit_id_fkey";
ALTER TABLE "visit_referrals" ADD CONSTRAINT "visit_referrals_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "visits"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 6.1: Avval soft delete qilingan yozuvlarning unique qiymatlarini bo'shatish
-- (yangi o'chirishlarda buni ilova o'zi qiladi: freeUniqueValue)
UPDATE "user_roles"    SET "name"  = LEFT("name", 50 - LENGTH('~del' || id)) || '~del' || id   WHERE "deleted_at" IS NOT NULL AND "name"  NOT LIKE '%~del' || id;
UPDATE "client_groups" SET "name"  = LEFT("name", 100 - LENGTH('~del' || id)) || '~del' || id  WHERE "deleted_at" IS NOT NULL AND "name"  NOT LIKE '%~del' || id;
UPDATE "departments"   SET "name"  = LEFT("name", 100 - LENGTH('~del' || id)) || '~del' || id  WHERE "deleted_at" IS NOT NULL AND "name"  NOT LIKE '%~del' || id;
UPDATE "loc_regions"   SET "name"  = LEFT("name", 100 - LENGTH('~del' || id)) || '~del' || id  WHERE "deleted_at" IS NOT NULL AND "name"  NOT LIKE '%~del' || id;
UPDATE "loc_districts" SET "name"  = LEFT("name", 100 - LENGTH('~del' || id)) || '~del' || id  WHERE "deleted_at" IS NOT NULL AND "name"  NOT LIKE '%~del' || id;
UPDATE "sources"       SET "name"  = LEFT("name", 100 - LENGTH('~del' || id)) || '~del' || id  WHERE "deleted_at" IS NOT NULL AND "name"  NOT LIKE '%~del' || id;
UPDATE "users"         SET "login" = LEFT("login", 50 - LENGTH('~del' || id)) || '~del' || id  WHERE "deleted_at" IS NOT NULL AND "login" NOT LIKE '%~del' || id;
UPDATE "users"         SET "email" = LEFT("email", 100 - LENGTH('~del' || id)) || '~del' || id WHERE "deleted_at" IS NOT NULL AND "email" IS NOT NULL AND "email" NOT LIKE '%~del' || id;
