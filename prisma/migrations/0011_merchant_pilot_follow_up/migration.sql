ALTER TABLE "MerchantPilotLead"
  ADD COLUMN "assignedTo" TEXT,
  ADD COLUMN "nextAction" TEXT,
  ADD COLUMN "nextActionAt" TIMESTAMP(3);

CREATE INDEX "MerchantPilotLead_nextActionAt_status_idx"
  ON "MerchantPilotLead"("nextActionAt", "status");
