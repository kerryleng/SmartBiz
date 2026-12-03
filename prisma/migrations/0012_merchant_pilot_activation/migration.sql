ALTER TABLE "MerchantPilotLead"
  ADD COLUMN "workspaceCreated" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "catalogReady" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "customerRecordsReady" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "firstTransactionRecorded" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "secondSessionCompleted" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "pilotActivatedAt" TIMESTAMP(3);

CREATE INDEX "MerchantPilotLead_status_pilotActivatedAt_idx"
  ON "MerchantPilotLead"("status", "pilotActivatedAt");
