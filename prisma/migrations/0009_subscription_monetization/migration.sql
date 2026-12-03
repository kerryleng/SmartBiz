CREATE TYPE "SubscriptionInvoiceStatus" AS ENUM ('PENDING', 'PAID', 'VOID', 'EXPIRED');

CREATE UNIQUE INDEX "Subscription_businessId_id_key" ON "Subscription"("businessId", "id");

CREATE TABLE "SubscriptionInvoice" (
  "id" TEXT NOT NULL,
  "businessId" TEXT NOT NULL,
  "subscriptionId" TEXT NOT NULL,
  "planId" TEXT NOT NULL,
  "invoiceNumber" TEXT NOT NULL,
  "amount" DECIMAL(10,2) NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'USD',
  "billingInterval" "BillingInterval" NOT NULL,
  "status" "SubscriptionInvoiceStatus" NOT NULL DEFAULT 'PENDING',
  "earlyAdopter" BOOLEAN NOT NULL DEFAULT false,
  "paymentReference" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "paidAt" TIMESTAMP(3),
  "verifiedAt" TIMESTAMP(3),
  "verifiedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "SubscriptionInvoice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "SubscriptionInvoice_invoiceNumber_key" ON "SubscriptionInvoice"("invoiceNumber");
CREATE UNIQUE INDEX "SubscriptionInvoice_businessId_id_key" ON "SubscriptionInvoice"("businessId", "id");
CREATE INDEX "SubscriptionInvoice_businessId_status_createdAt_idx" ON "SubscriptionInvoice"("businessId", "status", "createdAt");
CREATE INDEX "SubscriptionInvoice_status_expiresAt_idx" ON "SubscriptionInvoice"("status", "expiresAt");

ALTER TABLE "SubscriptionInvoice"
  ADD CONSTRAINT "SubscriptionInvoice_businessId_fkey"
    FOREIGN KEY ("businessId") REFERENCES "Business"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "SubscriptionInvoice_businessId_subscriptionId_fkey"
    FOREIGN KEY ("businessId", "subscriptionId") REFERENCES "Subscription"("businessId", "id") ON DELETE CASCADE ON UPDATE CASCADE,
  ADD CONSTRAINT "SubscriptionInvoice_planId_fkey"
    FOREIGN KEY ("planId") REFERENCES "Plan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
