import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { createApiServer } from "../src/api/app.js";
import { createCustomerRetentionRunner } from "../src/services/customer-retention.js";

const token = "merchant-workflow-integration-test-token";
const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

function authHeaders(telegramId, firstName = "Integration") {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: telegramId, first_name: firstName }),
  });
  const data = [...params.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  params.set("hash", createHmac("sha256", secret).update(data).digest("hex"));
  return { authorization: `tma ${params.toString()}` };
}

test("merchant onboarding and tenant workflows persist safely in PostgreSQL", async () => {
  const ownerId = Number(BigInt(Date.now()) * 10n + 11n);
  const otherOwnerId = ownerId + 1;
  const staffId = ownerId + 2;
  const ownerHeaders = authHeaders(ownerId, "Owner");
  const otherHeaders = authHeaders(otherOwnerId, "Other");
  const staffHeaders = authHeaders(staffId, "Staff");
  const sentTelegramMessages = [];
  const mockTelegramSender = async (chatId, message, extra) => {
    sentTelegramMessages.push({ chatId, message, extra });
    return { message_id: 7001 + sentTelegramMessages.length };
  };
  const retentionRunner = createCustomerRetentionRunner({
    prisma, sendTelegramMessage: mockTelegramSender,
    getTelegramStatus: () => "running",
    trackingBaseUrl: "https://smartbiz-staging.onrender.com",
    logger: { error: () => {} },
  });
  const app = createApiServer({
    prisma,
    botToken: token,
    getTelegramStatus: () => "running",
    getTelegramBotUsername: () => "SmartBizIntegrationBot",
    billingAdminToken: "integration-billing-secret",
    billingPaymentInstructions: "Test bank transfer instructions",
    pilotAdminToken: "integration-pilot-secret",
    trackingBaseUrl: "https://smartbiz-staging.onrender.com",
    sendTelegramMessage: mockTelegramSender,
    runRetentionAutomation: retentionRunner.runAutomationById,
  });
  const createdBusinessIds = [];

  try {
    const onboard = await app.inject({
      method: "POST", url: "/api/v1/onboarding", headers: ownerHeaders,
      payload: { name: "Integration Restaurant", type: "RESTAURANT", currency: "KHR" },
    });
    assert.equal(onboard.statusCode, 201, onboard.body);
    const businessA = onboard.json();
    createdBusinessIds.push(businessA.businessId);
    assert.equal(businessA.role, "OWNER");
    assert.equal(businessA.plan, "FREE");

    const businessRecord = await prisma.business.findUnique({
      where: { id: businessA.businessId }, include: { members: true, subscription: { include: { plan: true } } },
    });
    assert.equal(businessRecord.members.length, 1);
    assert.equal(businessRecord.members[0].role, "OWNER");
    assert.equal(businessRecord.subscription.status, "ACTIVE");
    assert.equal(businessRecord.subscription.plan.code, "FREE");
    assert.equal(businessRecord.currency, "KHR");

    const otherOnboard = await app.inject({
      method: "POST", url: "/api/v1/onboarding", headers: otherHeaders,
      payload: { name: "Other Merchant", type: "ONLINE_SELLER" },
    });
    assert.equal(otherOnboard.statusCode, 201, otherOnboard.body);
    const businessB = otherOnboard.json();
    createdBusinessIds.push(businessB.businessId);

    const checkout = await app.inject({
      method: "POST",
      url: "/api/v1/businesses/" + businessB.businessId + "/subscription/invoices",
      headers: otherHeaders,
      payload: { planCode: "PRO", billingInterval: "MONTHLY" },
    });
    assert.equal(checkout.statusCode, 201, checkout.body);
    assert.equal(Number(checkout.json().amount), 5);
    assert.equal(checkout.json().earlyAdopter, true);
    const invoiceId = checkout.json().id;
    const paymentReference = await app.inject({
      method: "PUT",
      url: "/api/v1/businesses/" + businessB.businessId + "/subscription/invoices/" + invoiceId + "/payment-reference",
      headers: otherHeaders,
      payload: { paymentReference: "TEST-BANK-REF-" + Date.now() },
    });
    assert.equal(paymentReference.statusCode, 200, paymentReference.body);
    const savedInvoice = await prisma.subscriptionInvoice.findUnique({ where: { id: invoiceId } });
    const incorrectVerification = await app.inject({
      method: "POST",
      url: "/api/v1/platform/subscription-invoices/" + invoiceId + "/verify",
      headers: { "x-smartbiz-billing-admin-key": "integration-billing-secret" },
      payload: { paymentReference: "WRONG-REFERENCE" },
    });
    assert.equal(incorrectVerification.statusCode, 409);
    const stillFree = await prisma.subscription.findUnique({
      where: { businessId: businessB.businessId }, include: { plan: true },
    });
    assert.equal(stillFree.plan.code, "FREE");
    const verification = await app.inject({
      method: "POST",
      url: "/api/v1/platform/subscription-invoices/" + invoiceId + "/verify",
      headers: { "x-smartbiz-billing-admin-key": "integration-billing-secret" },
      payload: { paymentReference: savedInvoice.paymentReference },
    });
    assert.equal(verification.statusCode, 200, verification.body);
    assert.equal(verification.json().status, "PAID");
    const activatedSubscription = await prisma.subscription.findUnique({
      where: { businessId: businessB.businessId }, include: { plan: true },
    });
    assert.equal(activatedSubscription.plan.code, "PRO");
    assert.equal(activatedSubscription.earlyAdopter, true);
    assert.equal(Number(activatedSubscription.priceAtSignup), 5);

    const pilotSubmission = await app.inject({
      method: "POST",
      url: "/api/v1/public/pilot-leads",
      payload: {
        leadName: "Pilot Owner",
        businessName: "Pilot Coffee House",
        businessType: "RESTAURANT",
        phone: "+85512345678",
        telegramUsername: "@pilotowner",
        province: "Phnom Penh",
        preferredPlan: "PRO",
        source: "REFERRAL",
        contactConsent: true,
        message: "Need customer retention and daily sales visibility.",
      },
    });
    assert.equal(pilotSubmission.statusCode, 201, pilotSubmission.body);
    const pilotLeadId = pilotSubmission.json().reference;
    const noPilotAuth = await app.inject({
      method: "GET", url: "/api/v1/platform/pilot/dashboard",
    });
    assert.equal(noPilotAuth.statusCode, 401);

    const invalidPilotConsent = await app.inject({
      method: "POST", url: "/api/v1/public/pilot-leads",
      payload: {
        leadName: "No Consent", businessName: "Another Shop", businessType: "ONLINE_SELLER",
        phone: "012345678", contactConsent: false,
      },
    });
    assert.equal(invalidPilotConsent.statusCode, 400);

    const pilotDashboard = await app.inject({
      method: "GET", url: "/api/v1/platform/pilot/dashboard",
      headers: { "x-smartbiz-pilot-admin-key": "integration-pilot-secret" },
    });
    assert.equal(pilotDashboard.statusCode, 200, pilotDashboard.body);
    assert.ok(pilotDashboard.json().metrics.total >= 1);
    assert.equal(pilotDashboard.json().metrics.new >= 1, true);

    const missingFollowUp = await app.inject({
      method: "PATCH",
      url: "/api/v1/platform/pilot/leads/" + pilotLeadId,
      headers: { "x-smartbiz-pilot-admin-key": "integration-pilot-secret" },
      payload: { status: "CONTACTED" },
    });
    assert.equal(missingFollowUp.statusCode, 400);
    assert.equal(missingFollowUp.json().error, "pilot_follow_up_required");

    const followUpAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    for (const status of ["CONTACTED", "DEMO_SCHEDULED", "PILOT_ACTIVE"]) {
      const payload = { status };
      if (status === "CONTACTED") {
        payload.assignedTo = "Pilot Operations";
        payload.nextAction = "Call merchant to confirm the demo time";
        payload.nextActionAt = followUpAt;
      }
      const updatedLead = await app.inject({
        method: "PATCH",
        url: "/api/v1/platform/pilot/leads/" + pilotLeadId,
        headers: { "x-smartbiz-pilot-admin-key": "integration-pilot-secret" },
        payload,
      });
      assert.equal(updatedLead.statusCode, 200, updatedLead.body);
      assert.equal(updatedLead.json().status, status);
      if (status === "CONTACTED") {
        assert.equal(updatedLead.json().assignedTo, "Pilot Operations");
        assert.equal(updatedLead.json().nextAction, "Call merchant to confirm the demo time");
        assert.equal(new Date(updatedLead.json().nextActionAt).toISOString(), followUpAt);
      }
    }
    const activationUpdate = await app.inject({
      method: "PATCH",
      url: "/api/v1/platform/pilot/leads/" + pilotLeadId,
      headers: { "x-smartbiz-pilot-admin-key": "integration-pilot-secret" },
      payload: {
        workspaceCreated: true,
        catalogReady: true,
        customerRecordsReady: true,
        firstTransactionRecorded: true,
        secondSessionCompleted: true,
      },
    });
    assert.equal(activationUpdate.statusCode, 200, activationUpdate.body);
    assert.ok(activationUpdate.json().pilotActivatedAt);
    assert.equal(activationUpdate.json().workspaceCreated, true);
    const activationDashboard = await app.inject({
      method: "GET", url: "/api/v1/platform/pilot/dashboard",
      headers: { "x-smartbiz-pilot-admin-key": "integration-pilot-secret" },
    });
    assert.equal(activationDashboard.json().metrics.activationComplete, 1);
    assert.equal(activationDashboard.json().metrics.activationInProgress, 0);
    assert.equal(activationDashboard.json().metrics.activationTarget, 10);

    const freeBusinessConversion = await app.inject({
      method: "PATCH",
      url: "/api/v1/platform/pilot/leads/" + pilotLeadId,
      headers: { "x-smartbiz-pilot-admin-key": "integration-pilot-secret" },
      payload: { status: "CONVERTED", merchantBusinessId: businessA.businessId },
    });
    assert.equal(freeBusinessConversion.statusCode, 409);
    assert.equal(freeBusinessConversion.json().error, "merchant_business_not_paid");

    const convertedPilotLead = await app.inject({
      method: "PATCH",
      url: "/api/v1/platform/pilot/leads/" + pilotLeadId,
      headers: { "x-smartbiz-pilot-admin-key": "integration-pilot-secret" },
      payload: { status: "CONVERTED", merchantBusinessId: businessB.businessId, adminNotes: "Paid Pro pilot verified." },
    });
    assert.equal(convertedPilotLead.statusCode, 200, convertedPilotLead.body);
    assert.equal(convertedPilotLead.json().status, "CONVERTED");
    const conversionDashboard = await app.inject({
      method: "GET", url: "/api/v1/platform/pilot/dashboard",
      headers: { "x-smartbiz-pilot-admin-key": "integration-pilot-secret" },
    });
    assert.equal(conversionDashboard.json().metrics.converted, 1);
    assert.equal(conversionDashboard.json().metrics.activationComplete, 1);
    const pilotActivities = await prisma.merchantPilotActivity.findMany({ where: { leadId: pilotLeadId } });
    assert.equal(pilotActivities.length, 6);

    const cancellation = await app.inject({
      method: "POST", url: "/api/v1/businesses/" + businessB.businessId + "/subscription/cancel", headers: otherHeaders, payload: {},
    });
    assert.equal(cancellation.statusCode, 200);
    assert.equal(cancellation.json().cancelAtPeriodEnd, true);
    const resumed = await app.inject({
      method: "POST", url: "/api/v1/businesses/" + businessB.businessId + "/subscription/resume", headers: otherHeaders, payload: {},
    });
    assert.equal(resumed.statusCode, 200);
    assert.equal(resumed.json().cancelAtPeriodEnd, false);

    const freeCrmBlocked = await app.inject({
      method: "GET", url: "/api/v1/businesses/" + businessA.businessId + "/crm/summary", headers: ownerHeaders,
    });
    assert.equal(freeCrmBlocked.statusCode, 402);
    assert.equal(freeCrmBlocked.json().error, "feature_not_in_plan");

    // Verify Free onboarding first, then upgrade the test merchant to exercise Pro+ modules.
    const proPlusPlan = await prisma.plan.findUnique({ where: { code: "PRO_PLUS" } });
    await prisma.subscription.update({
      where: { businessId: businessA.businessId },
      data: { planId: proPlusPlan.id, status: "ACTIVE" },
    });

    const staffUser = await prisma.user.create({ data: { telegramId: BigInt(staffId), firstName: "Staff" } });
    await prisma.businessMember.create({
      data: { businessId: businessA.businessId, userId: staffUser.id, role: "STAFF" },
    });

    const categoryResponse = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/categories`,
      headers: ownerHeaders, payload: { name: "Drinks" },
    });
    assert.equal(categoryResponse.statusCode, 201, categoryResponse.body);
    const category = categoryResponse.json();

    const productResponse = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/products`,
      headers: ownerHeaders, payload: { name: "Coffee", categoryId: category.id, price: 2.5, status: "ACTIVE", trackInventory: true },
    });
    assert.equal(productResponse.statusCode, 201, productResponse.body);
    const product = productResponse.json();

    const customerResponse = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/customers`,
      headers: ownerHeaders, payload: { displayName: "Test Customer", phone: "012345678", marketingOptIn: true },
    });
    assert.equal(customerResponse.statusCode, 201, customerResponse.body);
    const customer = await prisma.customer.findFirst({
      where: { businessId: businessA.businessId, phone: "012345678" },
    });
    assert.ok(customer, "customer API must persist the tenant-owned customer");
    assert.equal(customer.marketingOptIn, true);
    assert.ok(customer.marketingConsentUpdatedAt);

    const telegramLink = await app.inject({
      method: "POST",
      url: `/api/v1/businesses/${businessA.businessId}/customers/${customer.id}/telegram-link`,
      headers: ownerHeaders,
      payload: {},
    });
    assert.equal(telegramLink.statusCode, 201, telegramLink.body);
    assert.match(telegramLink.json().startUrl, /^https:\/\/t\.me\/SmartBizIntegrationBot\?start=link_/);
    const linkRecord = await prisma.customerTelegramLink.findFirst({
      where: { businessId: businessA.businessId, customerId: customer.id },
    });
    assert.ok(linkRecord);
    assert.equal(linkRecord.usedAt, null);
    await prisma.customer.update({
      where: { businessId_id: { businessId: businessA.businessId, id: customer.id } },
      data: { telegramId: BigInt(ownerId + 9100) },
    });

    const campaignResponse = await app.inject({
      method: "POST",
      url: `/api/v1/businesses/${businessA.businessId}/marketing/campaigns`,
      headers: ownerHeaders,
      payload: {
        name: "Repeat customer offer", message: "Thanks for shopping with us!", audienceSegment: "ALL",
        promotionText: "Free coffee on your next visit", offerType: "PERCENT",
        discountValue: 10, maxDiscount: 2, maxRedemptions: 5,
      },
    });
    assert.equal(campaignResponse.statusCode, 201, campaignResponse.body);
    assert.equal(campaignResponse.json().status, "DRAFT");
    const campaignId = campaignResponse.json().id;
    const campaignAudience = await app.inject({
      method: "GET",
      url: `/api/v1/businesses/${businessA.businessId}/marketing/campaigns/${campaignId}/audience`,
      headers: ownerHeaders,
    });
    assert.equal(campaignAudience.statusCode, 200, campaignAudience.body);
    assert.equal(campaignAudience.json().audienceCount, 1);
    assert.equal(campaignAudience.json().telegramLinkedCount, 1);
    assert.equal(campaignAudience.json().recipients[0].id, customer.id);
    assert.equal(campaignAudience.json().recipients[0].telegramLinked, true);
    assert.equal(campaignAudience.json().optedInOnly, true);

    const sendCampaign = await app.inject({
      method: "POST",
      url: `/api/v1/businesses/${businessA.businessId}/marketing/campaigns/${campaignId}/send`,
      headers: ownerHeaders,
      payload: {},
    });
    assert.equal(sendCampaign.statusCode, 200, sendCampaign.body);
    assert.equal(sendCampaign.json().status, "SENT");
    assert.equal(sendCampaign.json().sentCount, 1);
    assert.equal(sendCampaign.json().failedCount, 0);
    assert.equal(sendCampaign.json().skippedCount, 0);
    assert.equal(sentTelegramMessages.length, 1);
    assert.equal(sentTelegramMessages[0].chatId, ownerId + 9100);
    assert.match(sentTelegramMessages[0].message, /Thanks for shopping with us!/);
    const offerButton = sentTelegramMessages[0].extra.reply_markup.inline_keyboard[0][0];
    assert.equal(offerButton.text, "View this offer");
    const offerPath = new URL(offerButton.url).pathname;
    assert.match(offerPath, /^\/c\/[A-Za-z0-9_-]{32}$/);
    const offerView = await app.inject({ method: "GET", url: offerPath });
    assert.equal(offerView.statusCode, 200, offerView.body);
    assert.match(offerView.body, /Free coffee on your next visit/);
    const clickRecord = await prisma.campaignAttribution.findFirst({
      where: { businessId: businessA.businessId, campaignId },
    });
    assert.ok(clickRecord.clickedAt instanceof Date);
    assert.equal(clickRecord.clickCount, 1);

    const eligibleOffers = await app.inject({
      method: "GET",
      url: `/api/v1/businesses/${businessA.businessId}/marketing/offers/eligible?customerId=${customer.id}`,
      headers: ownerHeaders,
    });
    assert.equal(eligibleOffers.statusCode, 200, eligibleOffers.body);
    assert.equal(eligibleOffers.json().length, 1);
    assert.equal(eligibleOffers.json()[0].offerType, "PERCENT");
    assert.equal(eligibleOffers.json()[0].discountValue, 10);
    assert.equal(eligibleOffers.json()[0].maxDiscount, 2);
    assert.equal(eligibleOffers.json()[0].redemptionsRemaining, 5);

    const duplicateCampaignSend = await app.inject({
      method: "POST",
      url: `/api/v1/businesses/${businessA.businessId}/marketing/campaigns/${campaignId}/send`,
      headers: ownerHeaders,
      payload: {},
    });
    assert.equal(duplicateCampaignSend.statusCode, 409);
    assert.equal(duplicateCampaignSend.json().error, "campaign_already_delivered");
    assert.equal(sentTelegramMessages.length, 1);
    const campaignDelivery = await prisma.marketingCampaignDelivery.findUnique({
      where: { businessId_campaignId: { businessId: businessA.businessId, campaignId } },
      include: { recipients: true },
    });
    assert.equal(campaignDelivery.recipients.length, 1);
    assert.equal(campaignDelivery.recipients[0].status, "SENT");
    assert.equal(campaignDelivery.recipients[0].attempts, 1);

    const reservedOfferOrder = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/orders`,
      headers: ownerHeaders,
      payload: { customerId: customer.id, campaignId, items: [{ productId: product.id, quantity: 2 }] },
    });
    assert.equal(reservedOfferOrder.statusCode, 201, reservedOfferOrder.body);
    assert.equal(Number(reservedOfferOrder.json().subtotal), 5);
    assert.equal(Number(reservedOfferOrder.json().discount), 0.5);
    assert.equal(Number(reservedOfferOrder.json().total), 4.5);
    assert.equal(reservedOfferOrder.json().currency, "KHR");
    assert.equal(reservedOfferOrder.json().offerRedemption.status, "RESERVED");
    assert.equal(Number(reservedOfferOrder.json().offerRedemption.discountAmount), 0.5);

    const cancelReservedOffer = await app.inject({
      method: "PATCH",
      url: `/api/v1/businesses/${businessA.businessId}/orders/${reservedOfferOrder.json().id}/status`,
      headers: ownerHeaders,
      payload: { status: "CANCELED" },
    });
    assert.equal(cancelReservedOffer.statusCode, 200, cancelReservedOffer.body);
    const releasedRedemption = await prisma.campaignOfferRedemption.findUnique({
      where: { businessId_campaignId_customerId: {
        businessId: businessA.businessId, campaignId, customerId: customer.id,
      } },
    });
    assert.equal(releasedRedemption.status, "RELEASED");
    assert.equal(releasedRedemption.orderId, null);

    const eligibleAgain = await app.inject({
      method: "GET",
      url: `/api/v1/businesses/${businessA.businessId}/marketing/offers/eligible?customerId=${customer.id}`,
      headers: ownerHeaders,
    });
    assert.equal(eligibleAgain.statusCode, 200);
    assert.equal(eligibleAgain.json().length, 1, "a canceled order releases the customer's offer");

    const orderResponse = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/orders`,
      headers: ownerHeaders,
      payload: { customerId: customer.id, campaignId, items: [{ productId: product.id, quantity: 2 }] },
    });
    assert.equal(orderResponse.statusCode, 201, orderResponse.body);
    assert.equal(Number(orderResponse.json().subtotal), 5);
    assert.equal(Number(orderResponse.json().discount), 0.5);
    assert.equal(Number(orderResponse.json().total), 4.5);
    assert.equal(orderResponse.json().currency, "KHR");
    assert.equal(orderResponse.json().offerRedemption.status, "RESERVED");
    assert.equal(orderResponse.json().items.length, 1);
    assert.equal(orderResponse.json().status, "PENDING");
    const openingStock = await app.inject({
      method: "POST",
      url: `/api/v1/businesses/${businessA.businessId}/inventory/adjustments`,
      headers: ownerHeaders,
      payload: { productId: product.id, quantityChange: 10, type: "OPENING", unit: "cup" },
    });
    assert.equal(openingStock.statusCode, 200, openingStock.body);
    assert.equal(Number(openingStock.json().quantity), 10);
    const createdOrderHistory = await prisma.orderStatusHistory.findMany({
      where: { businessId: businessA.businessId, orderId: orderResponse.json().id },
      orderBy: { createdAt: "asc" },
    });
    assert.equal(createdOrderHistory.length, 1);
    assert.equal(createdOrderHistory[0].previousStatus, null);
    assert.equal(createdOrderHistory[0].newStatus, "PENDING");

    let completedOrder;
    for (const status of ["CONFIRMED", "PREPARING", "READY", "COMPLETED"]) {
      const statusChange = await app.inject({
        method: "PATCH",
        url: `/api/v1/businesses/${businessA.businessId}/orders/${orderResponse.json().id}/status`,
        headers: ownerHeaders,
        payload: { status },
      });
      assert.equal(statusChange.statusCode, 200, statusChange.body);
      assert.equal(statusChange.json().status, status);
      if (status === "COMPLETED") completedOrder = statusChange.json();
    }
    assert.ok(completedOrder.campaignAttributionId, "clicked campaign is assigned to the completed order");
    assert.equal(completedOrder.offerRedemption.status, "REDEEMED");
    const redeemedOffer = await prisma.campaignOfferRedemption.findUnique({
      where: { businessId_campaignId_customerId: {
        businessId: businessA.businessId, campaignId, customerId: customer.id,
      } },
    });
    assert.equal(redeemedOffer.status, "REDEEMED");
    assert.equal(redeemedOffer.orderId, orderResponse.json().id);
    const campaignPerformance = await app.inject({
      method: "GET",
      url: `/api/v1/businesses/${businessA.businessId}/marketing/campaigns/${campaignId}/performance`,
      headers: ownerHeaders,
    });
    assert.equal(campaignPerformance.statusCode, 200, campaignPerformance.body);
    assert.equal(campaignPerformance.json().uniqueClicks, 1);
    assert.equal(campaignPerformance.json().clickCount, 1);
    assert.equal(campaignPerformance.json().convertedCustomers, 1);
    assert.equal(campaignPerformance.json().convertedOrders, 1);
    assert.equal(campaignPerformance.json().conversionRate, 100);
    assert.deepEqual(campaignPerformance.json().attributedRevenueByCurrency, [
      { currency: "KHR", revenue: 4.5, orderCount: 1 },
    ]);
    assert.equal(campaignPerformance.json().reservedRedemptions, 0);
    assert.equal(campaignPerformance.json().redeemedOffers, 1);
    assert.equal(campaignPerformance.json().releasedRedemptions, 0);
    assert.deepEqual(campaignPerformance.json().discountsAppliedByCurrency, [
      { currency: "KHR", discountAmount: 0.5, redemptionCount: 1 },
    ]);
    const fullOrderHistory = await prisma.orderStatusHistory.findMany({
      where: { businessId: businessA.businessId, orderId: orderResponse.json().id },
      orderBy: { createdAt: "asc" },
    });
    assert.deepEqual(fullOrderHistory.map((entry) => entry.newStatus), [
      "PENDING", "CONFIRMED", "PREPARING", "READY", "COMPLETED",
    ]);
    const completedInventory = await prisma.inventoryItem.findUnique({
      where: { businessId_productId: { businessId: businessA.businessId, productId: product.id } },
    });
    assert.equal(Number(completedInventory.quantity), 8);
    const saleMovements = await prisma.inventoryMovement.findMany({
      where: { businessId: businessA.businessId, productId: product.id, referenceId: orderResponse.json().id },
    });
    assert.equal(saleMovements.length, 1);
    assert.equal(saleMovements[0].type, "SALE");
    assert.equal(Number(saleMovements[0].quantity), -2);
    const completedSummary = await app.inject({
      method: "GET",
      url: `/api/v1/businesses/${businessA.businessId}/dashboard/summary`,
      headers: ownerHeaders,
    });
    assert.equal(completedSummary.statusCode, 200);
    assert.equal(completedSummary.json().completedOrderCount, 1);
    assert.equal(completedSummary.json().completedSalesTotal, 4.5);

    const crmSummary = await app.inject({
      method: "GET", url: `/api/v1/businesses/${businessA.businessId}/crm/summary`, headers: ownerHeaders,
    });
    assert.equal(crmSummary.statusCode, 200, crmSummary.body);
    assert.equal(crmSummary.json().totalCustomers, 1);
    assert.equal(crmSummary.json().purchasingCustomers, 1);
    assert.equal(crmSummary.json().newCustomers, 1);
    assert.equal(crmSummary.json().repeatCustomers, 0);
    assert.equal(crmSummary.json().neverPurchased, 0);
    assert.deepEqual(crmSummary.json().attributedSalesByCurrency, { KHR: 4.5 });

    const crmCustomers = await app.inject({
      method: "GET",
      url: `/api/v1/businesses/${businessA.businessId}/crm/customers?segment=NEW&search=Test%20Customer`,
      headers: ownerHeaders,
    });
    assert.equal(crmCustomers.statusCode, 200, crmCustomers.body);
    assert.equal(crmCustomers.json().length, 1);
    assert.equal(crmCustomers.json()[0].segment, "NEW");
    assert.equal(crmCustomers.json()[0].completedOrderCount, 1);
    assert.deepEqual(crmCustomers.json()[0].lifetimeValueByCurrency, { KHR: 4.5 });
    assert.equal(crmCustomers.json()[0].recentPurchases.length, 1);

    const earnedPoints = await app.inject({
      method: "POST",
      url: `/api/v1/businesses/${businessA.businessId}/loyalty/transactions`,
      headers: ownerHeaders,
      payload: { customerId: customer.id, type: "EARN", pointsChange: 100, reason: "Purchase reward" },
    });
    assert.equal(earnedPoints.statusCode, 201, earnedPoints.body);
    assert.equal(earnedPoints.json().account.balance, 100);
    assert.equal(earnedPoints.json().transaction.createdByUserId,
      (await prisma.user.findUnique({ where: { telegramId: BigInt(ownerId) } })).id);

    const redeemedPoints = await app.inject({
      method: "POST",
      url: `/api/v1/businesses/${businessA.businessId}/loyalty/transactions`,
      headers: ownerHeaders,
      payload: { customerId: customer.id, type: "REDEEM", pointsChange: -40, reason: "Reward redemption" },
    });
    assert.equal(redeemedPoints.statusCode, 201, redeemedPoints.body);
    assert.equal(redeemedPoints.json().account.balance, 60);

    const excessRedemption = await app.inject({
      method: "POST",
      url: `/api/v1/businesses/${businessA.businessId}/loyalty/transactions`,
      headers: ownerHeaders,
      payload: { customerId: customer.id, type: "REDEEM", pointsChange: -61, reason: "Excess redemption" },
    });
    assert.equal(excessRedemption.statusCode, 409);
    assert.equal(excessRedemption.json().error, "insufficient_loyalty_points");
    const loyaltyAccounts = await app.inject({
      method: "GET", url: `/api/v1/businesses/${businessA.businessId}/loyalty/accounts`, headers: ownerHeaders,
    });
    assert.equal(loyaltyAccounts.statusCode, 200);
    assert.equal(loyaltyAccounts.json().length, 1);
    assert.equal(loyaltyAccounts.json()[0].balance, 60);
    assert.equal(loyaltyAccounts.json()[0].transactions.length, 2);

    const analytics = await app.inject({
      method: "GET",
      url: `/api/v1/businesses/${businessA.businessId}/analytics/overview?days=30`,
      headers: ownerHeaders,
    });
    assert.equal(analytics.statusCode, 200, analytics.body);
    assert.equal(analytics.json().periodDays, 30);
    assert.equal(analytics.json().revenueByCurrency.length, 1);
    assert.equal(analytics.json().revenueByCurrency[0].currency, "KHR");
    assert.equal(analytics.json().revenueByCurrency[0].revenue, 4.5);
    assert.equal(analytics.json().revenueByCurrency[0].averageOrderValue, 4.5);
    assert.equal(analytics.json().customers.purchasingCustomers, 1);
    assert.equal(analytics.json().customers.repeatPurchasers, 0);
    assert.equal(analytics.json().customers.firstTimeBuyers, 1);
    assert.equal(analytics.json().campaigns.campaignCount, 1);
    assert.equal(analytics.json().campaigns.sentCount, 1);
    assert.equal(analytics.json().campaigns.uniqueClicks, 1);
    assert.equal(analytics.json().campaigns.clickCount, 1);
    assert.equal(analytics.json().campaigns.convertedCustomers, 1);
    assert.equal(analytics.json().campaigns.convertedOrders, 1);
    assert.equal(analytics.json().campaigns.conversionRate, 100);
    assert.deepEqual(analytics.json().campaigns.attributedRevenueByCurrency, [
      { currency: "KHR", revenue: 4.5, orderCount: 1 },
    ]);
    assert.equal(analytics.json().campaigns.reservedOffers, 0);
    assert.equal(analytics.json().campaigns.redeemedOffers, 1);
    assert.equal(analytics.json().campaigns.releasedOffers, 0);
    assert.deepEqual(analytics.json().campaigns.discountsAppliedByCurrency, [
      { currency: "KHR", discountAmount: 0.5, redemptionCount: 1 },
    ]);
    assert.equal(analytics.json().campaigns.revenueAttributionAvailable, true);
    assert.equal(analytics.json().loyalty.memberCount, 1);
    assert.equal(analytics.json().loyalty.activeMembers, 1);
    assert.equal(analytics.json().loyalty.outstandingPoints, 60);
    assert.equal(analytics.json().loyalty.pointsEarned, 100);
    assert.equal(analytics.json().loyalty.pointsRedeemed, 40);

    const staffLoyaltyWrite = await app.inject({
      method: "POST",
      url: `/api/v1/businesses/${businessA.businessId}/loyalty/transactions`,
      headers: staffHeaders,
      payload: { customerId: customer.id, type: "EARN", pointsChange: 5, reason: "Staff not authorised" },
    });
    assert.equal(staffLoyaltyWrite.statusCode, 403);


    assert.equal(crmCustomers.json()[0].recentPurchases[0].items[0].productName, "Coffee");

    const prospectResponse = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/customers`,
      headers: ownerHeaders, payload: { displayName: "New Prospect", phone: "012300000" },
    });
    assert.equal(prospectResponse.statusCode, 201, prospectResponse.body);
    const noPurchaseSegment = await app.inject({
      method: "GET", url: `/api/v1/businesses/${businessA.businessId}/crm/customers?segment=NO_PURCHASE`,
      headers: ownerHeaders,
    });
    assert.equal(noPurchaseSegment.statusCode, 200);
    assert.equal(noPurchaseSegment.json().length, 1);
    assert.equal(noPurchaseSegment.json()[0].displayName, "New Prospect");
    const audienceAfterProspect = await app.inject({
      method: "GET", url: `/api/v1/businesses/${businessA.businessId}/marketing/campaigns/${campaignId}/audience`,
      headers: ownerHeaders,
    });
    assert.equal(audienceAfterProspect.statusCode, 200);
    assert.equal(audienceAfterProspect.json().audienceCount, 1);
    const archiveCampaign = await app.inject({
      method: "PATCH", url: `/api/v1/businesses/${businessA.businessId}/marketing/campaigns/${campaignId}`,
      headers: ownerHeaders, payload: { status: "ARCHIVED" },
    });
    assert.equal(archiveCampaign.statusCode, 409);
    assert.equal(archiveCampaign.json().error, "campaign_already_delivered");

    const paymentResponse = await app.inject({
      method: "POST",
      url: `/api/v1/businesses/${businessA.businessId}/payments`,
      headers: ownerHeaders,
      payload: { orderId: orderResponse.json().id, method: "CASH", amount: 4.5 },
    });
    assert.equal(paymentResponse.statusCode, 201, paymentResponse.body);
    assert.equal(paymentResponse.json().status, "PENDING");
    assert.equal(Number(paymentResponse.json().amount), 4.5);
    assert.equal(paymentResponse.json().currency, "KHR");
    const paymentId = paymentResponse.json().id;
    const pendingPaymentHistory = await prisma.paymentStatusHistory.findMany({
      where: { businessId: businessA.businessId, paymentId },
      orderBy: { createdAt: "asc" },
    });
    assert.equal(pendingPaymentHistory.length, 1);
    assert.equal(pendingPaymentHistory[0].previousStatus, null);
    assert.equal(pendingPaymentHistory[0].newStatus, "PENDING");
    assert.equal(pendingPaymentHistory[0].changedByUserId, (await prisma.user.findUnique({
      where: { telegramId: BigInt(ownerId) },
    })).id);
    const verifiedPayment = await app.inject({
      method: "PATCH",
      url: `/api/v1/businesses/${businessA.businessId}/payments/${paymentResponse.json().id}/status`,
      headers: ownerHeaders,
      payload: { status: "VERIFIED" },
    });
    assert.equal(verifiedPayment.statusCode, 200, verifiedPayment.body);
    assert.equal(verifiedPayment.json().status, "VERIFIED");
    assert.ok(verifiedPayment.json().verifiedAt);
    const fullPaymentHistory = await prisma.paymentStatusHistory.findMany({
      where: { businessId: businessA.businessId, paymentId },
      orderBy: { createdAt: "asc" },
    });
    assert.deepEqual(fullPaymentHistory.map((entry) => entry.newStatus), ["PENDING", "VERIFIED"]);
    assert.deepEqual(fullPaymentHistory.map((entry) => entry.previousStatus), [null, "PENDING"]);
    const listedPayments = await app.inject({
      method: "GET",
      url: `/api/v1/businesses/${businessA.businessId}/payments`,
      headers: ownerHeaders,
    });
    assert.equal(listedPayments.statusCode, 200);
    assert.equal(listedPayments.json().length, 1);
    assert.equal(listedPayments.json()[0].order.orderNumber, orderResponse.json().orderNumber);

    const crossTenantOrder = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/orders`,
      headers: ownerHeaders, payload: { items: [{ productId: product.id, quantity: 1 }], customerId: null },
    });
    assert.equal(crossTenantOrder.statusCode, 201);
    const foreignProductOrder = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/orders`,
      headers: ownerHeaders, payload: { items: [{ productId: (await prisma.product.create({
        data: { businessId: businessB.businessId, name: "Foreign product", price: "9.00", status: "ACTIVE" },
      })).id, quantity: 1 }] },
    });
    assert.equal(foreignProductOrder.statusCode, 400);
    assert.equal(foreignProductOrder.json().error, "invalid_reference");

    const foreignCategory = await prisma.category.create({ data: { businessId: businessB.businessId, name: "Foreign category" } });
    const crossCategoryProduct = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/products`,
      headers: ownerHeaders, payload: { name: "Invalid category product", categoryId: foreignCategory.id, price: 1 },
    });
    assert.equal(crossCategoryProduct.statusCode, 400);

    const threshold = await app.inject({
      method: "PATCH",
      url: `/api/v1/businesses/${businessA.businessId}/inventory/${product.id}/threshold`,
      headers: ownerHeaders,
      payload: { lowStockAt: 5 },
    });
    assert.equal(threshold.statusCode, 200, threshold.body);
    assert.equal(Number(threshold.json().lowStockAt), 5);
    const inventoryList = await app.inject({
      method: "GET", url: `/api/v1/businesses/${businessA.businessId}/inventory`, headers: ownerHeaders,
    });
    assert.equal(inventoryList.statusCode, 200);
    assert.equal(inventoryList.json()[0].lowStock, false);
    const adjustment = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/inventory/adjustments`,
      headers: ownerHeaders, payload: { productId: product.id, quantityChange: 10, type: "PURCHASE" },
    });
    assert.equal(adjustment.statusCode, 200, adjustment.body);
    assert.equal(Number(adjustment.json().quantity), 18);
    const alertThreshold = await app.inject({
      method: "PATCH",
      url: `/api/v1/businesses/${businessA.businessId}/inventory/${product.id}/threshold`,
      headers: ownerHeaders,
      payload: { lowStockAt: 18 },
    });
    assert.equal(alertThreshold.statusCode, 200);
    const lowStockList = await app.inject({
      method: "GET", url: `/api/v1/businesses/${businessA.businessId}/inventory`, headers: ownerHeaders,
    });
    assert.equal(lowStockList.json()[0].lowStock, true);
    const movements = await prisma.inventoryMovement.findMany({ where: { businessId: businessA.businessId, productId: product.id } });
    assert.equal(movements.length, 3);
    assert.deepEqual(movements.map((movement) => movement.type).sort(), ["OPENING", "PURCHASE", "SALE"].sort());
    const movementList = await app.inject({
      method: "GET", url: `/api/v1/businesses/${businessA.businessId}/inventory/movements?limit=20`,
      headers: ownerHeaders,
    });
    assert.equal(movementList.statusCode, 200);
    assert.equal(movementList.json().length, 3);

    const negativeStock = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/inventory/adjustments`,
      headers: ownerHeaders, payload: { productId: product.id, quantityChange: -19, type: "ADJUSTMENT" },
    });
    assert.equal(negativeStock.statusCode, 409);
    assert.equal(Number((await prisma.inventoryItem.findUnique({
      where: { businessId_productId: { businessId: businessA.businessId, productId: product.id } },
    })).quantity), 18);

    const staffWrite = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/products`,
      headers: staffHeaders, payload: { name: "Staff forbidden product", price: 1 },
    });
    assert.equal(staffWrite.statusCode, 403);

    const clinicOnboard = await app.inject({
      method: "POST", url: "/api/v1/onboarding", headers: ownerHeaders,
      payload: { name: "Integration Clinic", type: "CLINIC" },
    });
    assert.equal(clinicOnboard.statusCode, 201, clinicOnboard.body);
    const clinicId = clinicOnboard.json().businessId;
    createdBusinessIds.push(clinicId);
    const booking = await app.inject({
      method: "POST", url: `/api/v1/businesses/${clinicId}/bookings`,
      headers: ownerHeaders,
      payload: { serviceName: "General consultation", startsAt: new Date(Date.now() + 86400000).toISOString() },
    });
    assert.equal(booking.statusCode, 201, booking.body);
    assert.equal(booking.json().status, "REQUESTED");

    const nonClinicBooking = await app.inject({
      method: "POST", url: `/api/v1/businesses/${businessA.businessId}/bookings`,
      headers: ownerHeaders,
      payload: { serviceName: "Not allowed", startsAt: new Date(Date.now() + 86400000).toISOString() },
    });
    assert.equal(nonClinicBooking.statusCode, 403);
    assert.equal(nonClinicBooking.json().error, "booking_not_available_for_business_type");

    const unauthorizedTenant = await app.inject({
      method: "GET", url: `/api/v1/businesses/${businessB.businessId}/profile`, headers: ownerHeaders,
    });
    assert.equal(unauthorizedTenant.statusCode, 403);

    const lapsedCustomer = await prisma.customer.create({
      data: {
        businessId: businessA.businessId, displayName: "Lapsed Customer",
        marketingOptIn: true, marketingConsentUpdatedAt: new Date(),
        telegramId: BigInt(ownerId + 9200),
      },
    });
    await prisma.order.create({
      data: {
        businessId: businessA.businessId, customerId: lapsedCustomer.id,
        orderNumber: "OLD-" + Date.now(), status: "COMPLETED",
        subtotal: "25.00", discount: "0.00", total: "25.00", currency: "KHR",
        createdAt: new Date(Date.now() - 45 * 86400000),
      },
    });
    const retentionConfig = await app.inject({
      method: "PUT",
      url: "/api/v1/businesses/" + businessA.businessId + "/retention-automation",
      headers: ownerHeaders,
      payload: {
        enabled: true, inactivityDays: 30, cooldownDays: 30, maxRecipientsPerRun: 5,
        messageTemplate: "Hi {customerName}, we miss you at {businessName}.",
        offerType: "PERCENT", discountValue: 10, maxDiscount: 2, offerValidDays: 7,
      },
    });
    assert.equal(retentionConfig.statusCode, 201, retentionConfig.body);
    assert.equal(retentionConfig.json().enabled, true);
    assert.ok(retentionConfig.json().nextRunAt);
    const retentionPreview = await app.inject({
      method: "GET",
      url: "/api/v1/businesses/" + businessA.businessId + "/retention-automation/preview",
      headers: ownerHeaders,
    });
    assert.equal(retentionPreview.statusCode, 200, retentionPreview.body);
    assert.equal(retentionPreview.json().lapsedCustomers, 1);
    assert.equal(retentionPreview.json().optedInCustomers, 1);
    assert.equal(retentionPreview.json().telegramLinkedCustomers, 1);
    assert.equal(retentionPreview.json().cooldownEligibleCustomers, 1);
    assert.equal(retentionPreview.json().estimatedRecipients, 1);
    const retentionRun = await app.inject({
      method: "POST",
      url: "/api/v1/businesses/" + businessA.businessId + "/retention-automation/run-now",
      headers: ownerHeaders, payload: {},
    });
    assert.equal(retentionRun.statusCode, 200, retentionRun.body);
    assert.equal(retentionRun.json().status, "COMPLETED");
    assert.equal(retentionRun.json().eligibleCount, 1);
    assert.equal(retentionRun.json().sentCount, 1);
    assert.equal(sentTelegramMessages.length, 2);
    assert.equal(sentTelegramMessages[1].chatId, ownerId + 9200);
    assert.match(sentTelegramMessages[1].message, /Hi Lapsed Customer, we miss you at Integration Restaurant/);
    assert.match(sentTelegramMessages[1].message, /10% off/);
    const retentionButton = sentTelegramMessages[1].extra.reply_markup.inline_keyboard[0][0];
    assert.equal(retentionButton.text, "View your offer");
    const retentionPath = new URL(retentionButton.url).pathname;
    const retentionOfferPage = await app.inject({ method: "GET", url: retentionPath });
    assert.equal(retentionOfferPage.statusCode, 200, retentionOfferPage.body);
    assert.match(retentionOfferPage.body, /10% off/);
    const retentionContact = await prisma.customerRetentionContact.findUnique({
      where: { businessId_automationId_customerId: {
        businessId: businessA.businessId, automationId: retentionConfig.json().id, customerId: lapsedCustomer.id,
      } },
    });
    assert.ok(retentionContact.lastSentAt instanceof Date);
    await prisma.customerRetentionAutomation.update({
      where: { businessId: businessA.businessId },
      data: { nextRunAt: new Date(Date.now() - 1000), lastRunAt: new Date(Date.now() - 25 * 60 * 60 * 1000) },
    });
    const scheduledTick = await retentionRunner.runDueAutomations();
    assert.equal(scheduledTick.checked, 1);
    assert.equal(scheduledTick.results[0].status, "NO_AUDIENCE");
    assert.equal(sentTelegramMessages.length, 2, "the cooldown prevents a second message");
    const retentionHistory = await app.inject({
      method: "GET",
      url: "/api/v1/businesses/" + businessA.businessId + "/retention-automation",
      headers: ownerHeaders,
    });
    assert.equal(retentionHistory.statusCode, 200);
    assert.equal(retentionHistory.json().runs.length, 2);
    assert.deepEqual(retentionHistory.json().runs.map((run) => run.status), ["NO_AUDIENCE", "COMPLETED"]);
    const tenantAProducts = await prisma.product.findMany({ where: { businessId: businessA.businessId } });
    assert.equal(tenantAProducts.length, 1);
    assert.equal(tenantAProducts[0].id, product.id);
  } finally {
    await app.close();
    for (const businessId of createdBusinessIds) {
      // Remove dependent records in FK-safe order before deleting the tenant.
      await prisma.orderItem.deleteMany({ where: { businessId } });
      await prisma.payment.deleteMany({ where: { businessId } });
      await prisma.campaignOfferRedemption.deleteMany({ where: { businessId } });
      await prisma.customerRetentionContact.deleteMany({ where: { businessId } });
      await prisma.customerRetentionAutomation.deleteMany({ where: { businessId } });
      await prisma.order.deleteMany({ where: { businessId } });
      await prisma.campaignAttribution.deleteMany({ where: { businessId } });
      await prisma.marketingCampaign.deleteMany({ where: { businessId } });
      await prisma.loyaltyTransaction.deleteMany({ where: { businessId } });
      await prisma.loyaltyAccount.deleteMany({ where: { businessId } });
      await prisma.booking.deleteMany({ where: { businessId } });
      await prisma.inventoryMovement.deleteMany({ where: { businessId } });
      await prisma.inventoryItem.deleteMany({ where: { businessId } });
      await prisma.product.deleteMany({ where: { businessId } });
      await prisma.customer.deleteMany({ where: { businessId } });
      await prisma.category.deleteMany({ where: { businessId } });
      await prisma.business.deleteMany({ where: { id: businessId } });
    }
    await prisma.user.deleteMany({ where: { telegramId: { in: [BigInt(ownerId), BigInt(otherOwnerId), BigInt(staffId)] } } });
  }
});

test.after(async () => {
  await prisma.$disconnect();
});
