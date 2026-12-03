CREATE TYPE "MerchantPilotLeadStatus" AS ENUM ('NEW', 'CONTACTED', 'DEMO_SCHEDULED', 'PILOT_ACTIVE', 'CONVERTED', 'LOST');
CREATE TYPE "MerchantPilotPlanInterest" AS ENUM ('FREE', 'PRO', 'PRO_PLUS', 'UNSURE');

CREATE TABLE "MerchantPilotLead" (
  "id" TEXT NOT NULL,
  "leadName" TEXT NOT NULL,
  "businessName" TEXT NOT NULL,
  "businessType" "BusinessType" NOT NULL,
  "phone" TEXT NOT NULL,
  "telegramUsername" TEXT,
  "email" TEXT,
  "province" TEXT,
  "preferredPlan" "MerchantPilotPlanInterest" NOT NULL DEFAULT 'UNSURE',
  "source" TEXT NOT NULL DEFAULT 'PILOT_LANDING_PAGE',
  "status" "MerchantPilotLeadStatus" NOT NULL DEFAULT 'NEW',
  "contactConsent" BOOLEAN NOT NULL DEFAULT false,
  "message" TEXT,
  "adminNotes" TEXT,
  "lostReason" TEXT,
  "merchantBusinessId" TEXT,
  "contactedAt" TIMESTAMP(3),
  "demoScheduledAt" TIMESTAMP(3),
  "pilotStartedAt" TIMESTAMP(3),
  "convertedAt" TIMESTAMP(3),
  "lostAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MerchantPilotLead_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "MerchantPilotActivity" (
  "id" TEXT NOT NULL,
  "leadId" TEXT NOT NULL,
  "previousStatus" "MerchantPilotLeadStatus",
  "newStatus" "MerchantPilotLeadStatus" NOT NULL,
  "note" TEXT,
  "actor" TEXT NOT NULL DEFAULT 'pilot-admin',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MerchantPilotActivity_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MerchantPilotLead_status_createdAt_idx" ON "MerchantPilotLead"("status", "createdAt");
CREATE INDEX "MerchantPilotLead_preferredPlan_status_idx" ON "MerchantPilotLead"("preferredPlan", "status");
CREATE INDEX "MerchantPilotLead_phone_idx" ON "MerchantPilotLead"("phone");
CREATE INDEX "MerchantPilotLead_merchantBusinessId_idx" ON "MerchantPilotLead"("merchantBusinessId");
CREATE INDEX "MerchantPilotActivity_leadId_createdAt_idx" ON "MerchantPilotActivity"("leadId", "createdAt");

ALTER TABLE "MerchantPilotLead"
  ADD CONSTRAINT "MerchantPilotLead_merchantBusinessId_fkey"
    FOREIGN KEY ("merchantBusinessId") REFERENCES "Business"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MerchantPilotActivity"
  ADD CONSTRAINT "MerchantPilotActivity_leadId_fkey"
    FOREIGN KEY ("leadId") REFERENCES "MerchantPilotLead"("id") ON DELETE CASCADE ON UPDATE CASCADE;
