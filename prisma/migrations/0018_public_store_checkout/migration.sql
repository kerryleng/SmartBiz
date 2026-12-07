ALTER TABLE "Order" ADD COLUMN "publicCheckoutToken" TEXT;

CREATE UNIQUE INDEX "Order_businessId_publicCheckoutToken_key"
ON "Order"("businessId", "publicCheckoutToken");
