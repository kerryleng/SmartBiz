ALTER TYPE "BusinessType" ADD VALUE IF NOT EXISTS 'SERVICE';

ALTER TABLE "Product" ADD COLUMN "durationMinutes" INTEGER;

CREATE TABLE "BusinessAvailability" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "weekday" INTEGER NOT NULL,
  "openTime" TEXT NOT NULL,
  "closeTime" TEXT NOT NULL,
  "isClosed" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "BusinessAvailability_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "BusinessAvailability_businessId_weekday_key"
  ON "BusinessAvailability"("businessId", "weekday");
CREATE INDEX "BusinessAvailability_businessId_weekday_idx"
  ON "BusinessAvailability"("businessId", "weekday");

ALTER TABLE "BusinessAvailability"
  ADD CONSTRAINT "BusinessAvailability_businessId_fkey"
  FOREIGN KEY ("businessId") REFERENCES "Business"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Booking" ADD COLUMN "serviceId" TEXT;

CREATE INDEX "Booking_businessId_serviceId_startsAt_idx"
  ON "Booking"("businessId", "serviceId", "startsAt");

ALTER TABLE "Booking"
  ADD CONSTRAINT "Booking_businessId_serviceId_fkey"
  FOREIGN KEY ("businessId", "serviceId") REFERENCES "Product"("businessId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
