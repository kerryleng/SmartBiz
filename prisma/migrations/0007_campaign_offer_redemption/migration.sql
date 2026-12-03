-- Structured campaign discounts and auditable per-customer offer redemption.
CREATE TYPE "CampaignOfferType" AS ENUM ('PERCENT', 'FIXED');
CREATE TYPE "CampaignOfferRedemptionStatus" AS ENUM ('RESERVED', 'REDEEMED', 'RELEASED');

ALTER TABLE "MarketingCampaign"
  ADD COLUMN "offerType" "CampaignOfferType",
  ADD COLUMN "discountValue" DECIMAL(12,2),
  ADD COLUMN "maxDiscount" DECIMAL(12,2),
  ADD COLUMN "maxRedemptions" INTEGER,
  ADD COLUMN "offerValidUntil" TIMESTAMP(3);

CREATE TABLE "CampaignOfferRedemption" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "attributionId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "orderId" TEXT,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "discountAmount" DECIMAL(12,2) NOT NULL,
  "status" "CampaignOfferRedemptionStatus" NOT NULL DEFAULT 'RESERVED',
  "reservedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "redeemedAt" TIMESTAMP(3),
  "releasedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CampaignOfferRedemption_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CampaignOfferRedemption_businessId_id_key"
  ON "CampaignOfferRedemption"("businessId", "id");
CREATE UNIQUE INDEX "CampaignOfferRedemption_businessId_campaignId_customerId_key"
  ON "CampaignOfferRedemption"("businessId", "campaignId", "customerId");
CREATE UNIQUE INDEX "CampaignOfferRedemption_businessId_attributionId_key"
  ON "CampaignOfferRedemption"("businessId", "attributionId");
CREATE UNIQUE INDEX "CampaignOfferRedemption_businessId_orderId_key"
  ON "CampaignOfferRedemption"("businessId", "orderId");
CREATE INDEX "CampaignOfferRedemption_businessId_campaignId_status_idx"
  ON "CampaignOfferRedemption"("businessId", "campaignId", "status");
CREATE INDEX "CampaignOfferRedemption_businessId_customerId_status_idx"
  ON "CampaignOfferRedemption"("businessId", "customerId", "status");

ALTER TABLE "CampaignOfferRedemption"
  ADD CONSTRAINT "CampaignOfferRedemption_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CampaignOfferRedemption_businessId_campaignId_fkey"
  FOREIGN KEY ("businessId", "campaignId") REFERENCES "MarketingCampaign"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CampaignOfferRedemption_businessId_attributionId_fkey"
  FOREIGN KEY ("businessId", "attributionId") REFERENCES "CampaignAttribution"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "CampaignOfferRedemption_businessId_customerId_fkey"
  FOREIGN KEY ("businessId", "customerId") REFERENCES "Customer"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "CampaignOfferRedemption_businessId_orderId_fkey"
  FOREIGN KEY ("businessId", "orderId") REFERENCES "Order"("businessId", "id") ON DELETE RESTRICT ON UPDATE CASCADE;
