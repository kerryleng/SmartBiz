ALTER TABLE "Customer"
  ADD COLUMN "phoneVerifiedAt" TIMESTAMP(3);

CREATE TYPE "MembershipCardStatus" AS ENUM ('ACTIVE', 'SUSPENDED');

CREATE TABLE "MembershipCard" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "customerId" TEXT NOT NULL,
  "memberNumber" TEXT NOT NULL,
  "qrTokenHash" TEXT NOT NULL,
  "status" "MembershipCardStatus" NOT NULL DEFAULT 'ACTIVE',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "MembershipCard_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CustomerRegistrationChallenge" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "phoneHash" TEXT NOT NULL,
  "challengeTokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "checkAttempts" INTEGER NOT NULL DEFAULT 0,
  "consumedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerRegistrationChallenge_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MembershipCard_qrTokenHash_key" ON "MembershipCard"("qrTokenHash");
CREATE UNIQUE INDEX "MembershipCard_businessId_id_key" ON "MembershipCard"("businessId", "id");
CREATE UNIQUE INDEX "MembershipCard_businessId_customerId_key" ON "MembershipCard"("businessId", "customerId");
CREATE UNIQUE INDEX "MembershipCard_businessId_memberNumber_key" ON "MembershipCard"("businessId", "memberNumber");
CREATE INDEX "MembershipCard_businessId_status_createdAt_idx" ON "MembershipCard"("businessId", "status", "createdAt");
CREATE UNIQUE INDEX "CustomerRegistrationChallenge_challengeTokenHash_key" ON "CustomerRegistrationChallenge"("challengeTokenHash");
CREATE INDEX "CustomerRegistrationChallenge_businessId_phoneHash_createdAt_idx" ON "CustomerRegistrationChallenge"("businessId", "phoneHash", "createdAt");
CREATE INDEX "CustomerRegistrationChallenge_phoneHash_createdAt_idx" ON "CustomerRegistrationChallenge"("phoneHash", "createdAt");
CREATE INDEX "CustomerRegistrationChallenge_expiresAt_consumedAt_idx" ON "CustomerRegistrationChallenge"("expiresAt", "consumedAt");

ALTER TABLE "MembershipCard"
  ADD CONSTRAINT "MembershipCard_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MembershipCard"
  ADD CONSTRAINT "MembershipCard_businessId_customerId_fkey"
  FOREIGN KEY ("businessId", "customerId") REFERENCES "Customer"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CustomerRegistrationChallenge"
  ADD CONSTRAINT "CustomerRegistrationChallenge_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
