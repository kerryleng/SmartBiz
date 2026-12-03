-- Track campaign link clicks and link completed orders to the most recent eligible campaign touch.
ALTER TABLE "Order"
  ADD COLUMN "campaignAttributionId" TEXT;

CREATE TABLE "CampaignAttribution" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "deliveryId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "tokenExpiresAt" TIMESTAMP(3) NOT NULL,
  "sentAt" TIMESTAMP(3),
  "clickedAt" TIMESTAMP(3),
  "clickCount" INTEGER NOT NULL DEFAULT 0,
  "attributionExpiresAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CampaignAttribution_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CampaignAttribution_tokenHash_key"
  ON "CampaignAttribution"("tokenHash");
CREATE UNIQUE INDEX "CampaignAttribution_businessId_id_key"
  ON "CampaignAttribution"("businessId", "id");
CREATE UNIQUE INDEX "CampaignAttribution_businessId_deliveryId_customerId_key"
  ON "CampaignAttribution"("businessId", "deliveryId", "customerId");
CREATE INDEX "CampaignAttribution_businessId_campaignId_clickedAt_idx"
  ON "CampaignAttribution"("businessId", "campaignId", "clickedAt");
CREATE INDEX "CampaignAttribution_businessId_customerId_attributionExpiresAt_idx"
  ON "CampaignAttribution"("businessId", "customerId", "attributionExpiresAt");
CREATE INDEX "CampaignAttribution_tokenExpiresAt_sentAt_idx"
  ON "CampaignAttribution"("tokenExpiresAt", "sentAt");
CREATE INDEX "Order_businessId_campaignAttributionId_idx"
  ON "Order"("businessId", "campaignAttributionId");

ALTER TABLE "CampaignAttribution"
  ADD CONSTRAINT "CampaignAttribution_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CampaignAttribution_businessId_campaignId_fkey"
  FOREIGN KEY ("businessId", "campaignId") REFERENCES "MarketingCampaign"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CampaignAttribution_businessId_deliveryId_fkey"
  FOREIGN KEY ("businessId", "deliveryId") REFERENCES "MarketingCampaignDelivery"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CampaignAttribution_businessId_customerId_fkey"
  FOREIGN KEY ("businessId", "customerId") REFERENCES "Customer"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Order"
  ADD CONSTRAINT "Order_businessId_campaignAttributionId_fkey"
  FOREIGN KEY ("businessId", "campaignAttributionId")
  REFERENCES "CampaignAttribution"("businessId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
