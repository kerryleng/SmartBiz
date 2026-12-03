ALTER TABLE "BusinessNotification" ADD COLUMN "sourceEventKey" TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX "BusinessNotification_businessId_userId_sourceEventKey_key"
ON "BusinessNotification"("businessId", "userId", "sourceEventKey");

ALTER TABLE "BusinessNotification" ALTER COLUMN "sourceEventKey" DROP DEFAULT;
