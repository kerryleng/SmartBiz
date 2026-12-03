DROP TABLE "CustomerRegistrationChallenge";

CREATE TABLE "CustomerTelegramJoin" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CustomerTelegramJoin_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CustomerTelegramJoin_tokenHash_key" ON "CustomerTelegramJoin"("tokenHash");
CREATE UNIQUE INDEX "CustomerTelegramJoin_businessId_id_key" ON "CustomerTelegramJoin"("businessId", "id");
CREATE INDEX "CustomerTelegramJoin_businessId_createdAt_idx" ON "CustomerTelegramJoin"("businessId", "createdAt");
CREATE INDEX "CustomerTelegramJoin_expiresAt_usedAt_idx" ON "CustomerTelegramJoin"("expiresAt", "usedAt");

ALTER TABLE "CustomerTelegramJoin"
  ADD CONSTRAINT "CustomerTelegramJoin_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE;
