-- Batch 2.1 (Dec 2026). Additive only: one enum value, two nullable columns,
-- one new enum and one new table. Nothing existing is changed or removed.
-- CreateEnum
CREATE TYPE "OpenRequestStatus" AS ENUM ('PENDING', 'APPROVED', 'DECLINED');

-- AlterEnum
ALTER TYPE "ReminderFrequency" ADD VALUE 'CUSTOM';

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "reminderIntervalDays" INTEGER;

-- AlterTable
ALTER TABLE "Entry" ADD COLUMN     "openWhenNote" TEXT;

-- CreateTable
CREATE TABLE "OpenRequest" (
    "id" TEXT NOT NULL,
    "familyId" TEXT NOT NULL,
    "entryId" TEXT NOT NULL,
    "ruleId" TEXT NOT NULL,
    "requesterMemberId" TEXT NOT NULL,
    "status" "OpenRequestStatus" NOT NULL DEFAULT 'PENDING',
    "decidedByMemberId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OpenRequest_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "OpenRequest_familyId_status_idx" ON "OpenRequest"("familyId", "status");

-- CreateIndex
CREATE INDEX "OpenRequest_entryId_requesterMemberId_idx" ON "OpenRequest"("entryId", "requesterMemberId");

-- AddForeignKey
ALTER TABLE "OpenRequest" ADD CONSTRAINT "OpenRequest_familyId_fkey" FOREIGN KEY ("familyId") REFERENCES "Family"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenRequest" ADD CONSTRAINT "OpenRequest_entryId_fkey" FOREIGN KEY ("entryId") REFERENCES "Entry"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenRequest" ADD CONSTRAINT "OpenRequest_ruleId_fkey" FOREIGN KEY ("ruleId") REFERENCES "ReleaseRule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpenRequest" ADD CONSTRAINT "OpenRequest_requesterMemberId_fkey" FOREIGN KEY ("requesterMemberId") REFERENCES "Member"("id") ON DELETE CASCADE ON UPDATE CASCADE;

