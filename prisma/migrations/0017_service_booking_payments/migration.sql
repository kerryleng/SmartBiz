ALTER TABLE "Payment" ADD COLUMN "bookingId" TEXT;

CREATE INDEX "Payment_businessId_bookingId_status_idx"
  ON "Payment"("businessId", "bookingId", "status");

ALTER TABLE "Payment"
  ADD CONSTRAINT "Payment_businessId_bookingId_fkey"
  FOREIGN KEY ("businessId", "bookingId") REFERENCES "Booking"("businessId", "id")
  ON DELETE RESTRICT ON UPDATE CASCADE;
