-- Marketing automation: explicit marketing consent, editable campaign drafts,
-- and an audited merchant-managed loyalty ledger. No outbound message delivery
-- or automatic discount redemption is enabled by this migration.

CREATE TYPE "MarketingAudienceSegment" AS ENUM ('ALL', 'NEW', 'REPEAT', 'AT_RISK', 'NO_PURCHASE');
CREATE TYPE "MarketingCampaignStatus" AS ENUM ('DRAFT', 'ARCHIVED');
CREATE TYPE "LoyaltyTransactionType" AS ENUM ('EARN', 'REDEEM', 'ADJUST');

ALTER TABLE "Customer"
  ADD COLUMN "marketingOptIn" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "marketingConsentUpdatedAt" TIMESTAMP(3);

CREATE TABLE "MarketingCampaign" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "audienceSegment" "MarketingAudienceSegment" NOT NULL DEFAULT 'ALL',
  "promotionText" VARCHAR(240),
  "status" "MarketingCampaignStatus" NOT NULL DEFAULT 'DRAFT',
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MarketingCampaign_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MarketingCampaign_businessId_id_key" UNIQUE ("businessId", "id")
);

CREATE TABLE "LoyaltyAccount" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "balance" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LoyaltyAccount_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LoyaltyAccount_businessId_id_key" UNIQUE ("businessId", "id"),
  CONSTRAINT "LoyaltyAccount_businessId_customerId_key" UNIQUE ("businessId", "customerId"),
  CONSTRAINT "LoyaltyAccount_balance_check" CHECK ("balance" >= 0)
);

CREATE TABLE "LoyaltyTransaction" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "type" "LoyaltyTransactionType" NOT NULL,
  "pointsChange" INTEGER NOT NULL,
  "reason" VARCHAR(240) NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LoyaltyTransaction_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "LoyaltyTransaction_businessId_id_key" UNIQUE ("businessId", "id"),
  CONSTRAINT "LoyaltyTransaction_pointsChange_check" CHECK ("pointsChange" <> 0)
);

CREATE INDEX "MarketingCampaign_businessId_status_createdAt_idx"
  ON "MarketingCampaign"("businessId", "status", "createdAt");
CREATE INDEX "LoyaltyAccount_businessId_balance_idx"
  ON "LoyaltyAccount"("businessId", "balance");
CREATE INDEX "LoyaltyTransaction_businessId_accountId_createdAt_idx"
  ON "LoyaltyTransaction"("businessId", "accountId", "createdAt");
CREATE INDEX "LoyaltyTransaction_createdByUserId_createdAt_idx"
  ON "LoyaltyTransaction"("createdByUserId", "createdAt");

ALTER TABLE "MarketingCampaign"
  ADD CONSTRAINT "MarketingCampaign_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "MarketingCampaign_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "LoyaltyAccount"
  ADD CONSTRAINT "LoyaltyAccount_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "LoyaltyAccount_businessId_customerId_fkey"
  FOREIGN KEY ("businessId", "customerId") REFERENCES "Customer"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "LoyaltyTransaction"
  ADD CONSTRAINT "LoyaltyTransaction_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "LoyaltyTransaction_businessId_accountId_fkey"
  FOREIGN KEY ("businessId", "accountId") REFERENCES "LoyaltyAccount"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "LoyaltyTransaction_createdByUserId_fkey"
  FOREIGN KEY ("createdByUserId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
