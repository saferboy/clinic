-- 7.3: Qarzdor mijozlar bilan bog'lanish (follow-up) yozuvlari

-- CreateEnum
CREATE TYPE "DebtFollowupType" AS ENUM ('CALL', 'SMS', 'EMAIL', 'VISIT', 'LEGAL', 'OTHER');

-- CreateTable
CREATE TABLE "debt_followups" (
    "id" SERIAL NOT NULL,
    "client_id" INTEGER NOT NULL,
    "type" "DebtFollowupType" NOT NULL,
    "note" TEXT,
    "promised_date" TIMESTAMP(3),
    "promised_amount" DECIMAL(15,2),
    "next_followup_date" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),
    "registered_by" INTEGER,
    "modified_by" INTEGER,

    CONSTRAINT "debt_followups_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "debt_followups_client_id_idx" ON "debt_followups"("client_id");

-- CreateIndex
CREATE INDEX "debt_followups_created_at_idx" ON "debt_followups"("created_at");

-- CreateIndex
CREATE INDEX "debt_followups_type_idx" ON "debt_followups"("type");

-- CreateIndex
CREATE INDEX "debt_followups_deleted_at_idx" ON "debt_followups"("deleted_at");

-- AddForeignKey
ALTER TABLE "debt_followups" ADD CONSTRAINT "debt_followups_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_followups" ADD CONSTRAINT "debt_followups_registered_by_fkey" FOREIGN KEY ("registered_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_followups" ADD CONSTRAINT "debt_followups_modified_by_fkey" FOREIGN KEY ("modified_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
