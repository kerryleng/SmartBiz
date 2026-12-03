CREATE TYPE "CustomerRetentionRunStatus" AS ENUM (
  'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED', 'NO_AUDIENCE'
);

CREATE TABLE "CustomerRetentionAutomation" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "enabled" BOOLEAN NOT NULL DEFAULT false,
  "inactivityDays" INTEGER NOT NULL DEFAULT 30,
  "cooldownDays" INTEGER NOT NULL DEFAULT 30,
  "maxRecipientsPerRun" INTEGER NOT NULL DEFAULT 25,
  "messageTemplate" TEXT NOT NULL DEFAULT 'Hi {customerName}, we miss you! Visit {businessName} again soon. We would love to see you.',
  "offerType" "CampaignOfferType",
  "discountValue" DECIMAL(12,2),
  "maxDiscount" DECIMAL(12,2),
  "offerValidDays" INTEGER NOT NULL DEFAULT 7,
  "nextRunAt" TIMESTAMP(3),
  "lastRunAt" TIMESTAMP(3),
  "lastRunStatus" "CustomerRetentionRunStatus",
  "createdByUserId" TEXT NOT NULL,
  "updatedByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerRetentionAutomation_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerRetentionRun" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "automationId" TEXT NOT NULL,
  "campaignId" TEXT,
  "status" "CustomerRetentionRunStatus" NOT NULL DEFAULT 'RUNNING',
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  "eligibleCount" INTEGER NOT NULL DEFAULT 0,
  "sentCount" INTEGER NOT NULL DEFAULT 0,
  "failedCount" INTEGER NOT NULL DEFAULT 0,
  "skippedCount" INTEGER NOT NULL DEFAULT 0,
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerRetentionRun_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerRetentionContact" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "automationId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "lastSentAt" TIMESTAMP(3) NOT NULL,
  "lastCampaignId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CustomerRetentionContact_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerRetentionAutomation_businessId_id_key"
  ON "CustomerRetentionAutomation"("businessId", "id");
CREATE UNIQUE INDEX "CustomerRetentionAutomation_businessId_key"
  ON "CustomerRetentionAutomation"("businessId");
CREATE INDEX "CustomerRetentionAutomation_enabled_nextRunAt_idx"
  ON "CustomerRetentionAutomation"("enabled", "nextRunAt");

CREATE UNIQUE INDEX "CustomerRetentionRun_businessId_id_key"
  ON "CustomerRetentionRun"("businessId", "id");
CREATE UNIQUE INDEX "CustomerRetentionRun_businessId_campaignId_key"
  ON "CustomerRetentionRun"("businessId", "campaignId");
CREATE INDEX "CustomerRetentionRun_businessId_automationId_startedAt_idx"
  ON "CustomerRetentionRun"("businessId", "automationId", "startedAt");

CREATE UNIQUE INDEX "CustomerRetentionContact_businessId_automationId_customerId_key"
  ON "CustomerRetentionContact"("businessId", "automationId", "customerId");
CREATE INDEX "CustomerRetentionContact_businessId_automationId_lastSentAt_idx"
  ON "CustomerRetentionContact"("businessId", "automationId", "lastSentAt");
CREATE INDEX "CustomerRetentionContact_businessId_customerId_idx"
  ON "CustomerRetentionContact"("businessId", "customerId");

ALTER TABLE "CustomerRetentionAutomation"
  ADD CONSTRAINT "CustomerRetentionAutomation_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "CustomerRetentionRun"
  ADD CONSTRAINT "CustomerRetentionRun_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerRetentionRun_businessId_automationId_fkey"
  FOREIGN KEY ("businessId", "automationId") REFERENCES "CustomerRetentionAutomation"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerRetentionRun_businessId_campaignId_fkey"
  FOREIGN KEY ("businessId", "campaignId") REFERENCES "MarketingCampaign"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CustomerRetentionContact"
  ADD CONSTRAINT "CustomerRetentionContact_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerRetentionContact_businessId_automationId_fkey"
  FOREIGN KEY ("businessId", "automationId") REFERENCES "CustomerRetentionAutomation"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerRetentionContact_businessId_customerId_fkey"
  FOREIGN KEY ("businessId", "customerId") REFERENCES "Customer"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
