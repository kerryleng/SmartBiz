-- One-time Telegram customer linking and single-send campaign delivery ledger.
CREATE TYPE "CampaignDeliveryStatus" AS ENUM ('SENDING', 'SENT', 'PARTIAL', 'FAILED');
CREATE TYPE "CampaignRecipientStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED', 'SKIPPED');

CREATE TABLE "CustomerTelegramLink" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerTelegramLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CustomerTelegramLink_tokenHash_key" UNIQUE ("tokenHash"),
  CONSTRAINT "CustomerTelegramLink_businessId_id_key" UNIQUE ("businessId", "id")
);

CREATE TABLE "MarketingCampaignDelivery" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "status" "CampaignDeliveryStatus" NOT NULL DEFAULT 'SENDING',
  "audienceCount" INTEGER NOT NULL DEFAULT 0,
  "sentCount" INTEGER NOT NULL DEFAULT 0,
  "failedCount" INTEGER NOT NULL DEFAULT 0,
  "skippedCount" INTEGER NOT NULL DEFAULT 0,
  "startedByUserId" TEXT NOT NULL,
  "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "finishedAt" TIMESTAMP(3),
  CONSTRAINT "MarketingCampaignDelivery_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MarketingCampaignDelivery_businessId_id_key" UNIQUE ("businessId", "id"),
  CONSTRAINT "MarketingCampaignDelivery_businessId_campaignId_key" UNIQUE ("businessId", "campaignId")
);

CREATE TABLE "CampaignDeliveryRecipient" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "deliveryId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "telegramChatId" BIGINT NOT NULL,
  "status" "CampaignRecipientStatus" NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "telegramMessageId" INTEGER,
  "lastError" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CampaignDeliveryRecipient_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "CampaignDeliveryRecipient_businessId_id_key" UNIQUE ("businessId", "id"),
  CONSTRAINT "CampaignDeliveryRecipient_businessId_deliveryId_customerId_key" UNIQUE ("businessId", "deliveryId", "customerId")
);

CREATE INDEX "CustomerTelegramLink_businessId_customerId_createdAt_idx"
  ON "CustomerTelegramLink"("businessId", "customerId", "createdAt");
CREATE INDEX "CustomerTelegramLink_expiresAt_usedAt_idx"
  ON "CustomerTelegramLink"("expiresAt", "usedAt");
CREATE INDEX "MarketingCampaignDelivery_businessId_status_startedAt_idx"
  ON "MarketingCampaignDelivery"("businessId", "status", "startedAt");
CREATE INDEX "CampaignDeliveryRecipient_businessId_deliveryId_status_idx"
  ON "CampaignDeliveryRecipient"("businessId", "deliveryId", "status");

ALTER TABLE "CustomerTelegramLink"
  ADD CONSTRAINT "CustomerTelegramLink_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerTelegramLink_businessId_customerId_fkey"
  FOREIGN KEY ("businessId", "customerId") REFERENCES "Customer"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CustomerTelegramLink_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "MarketingCampaignDelivery"
  ADD CONSTRAINT "MarketingCampaignDelivery_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MarketingCampaignDelivery_businessId_campaignId_fkey"
  FOREIGN KEY ("businessId", "campaignId") REFERENCES "MarketingCampaign"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MarketingCampaignDelivery_startedByUserId_fkey"
  FOREIGN KEY ("startedByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "CampaignDeliveryRecipient"
  ADD CONSTRAINT "CampaignDeliveryRecipient_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CampaignDeliveryRecipient_businessId_deliveryId_fkey"
  FOREIGN KEY ("businessId", "deliveryId") REFERENCES "MarketingCampaignDelivery"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CampaignDeliveryRecipient_businessId_customerId_fkey"
  FOREIGN KEY ("businessId", "customerId") REFERENCES "Customer"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
