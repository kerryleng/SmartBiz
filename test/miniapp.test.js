import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createApiServer } from "../src/api/app.js";

function signedData(token) {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: 123456, first_name: "Test" }),
  });
  const data = [...params.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  params.set("hash", createHmac("sha256", secret).update(data).digest("hex"));
  return params.toString();
}

test("serves public merchant pilot intake and private pilot desk without cache", async () => {
  const app = createApiServer({ prisma: {}, botToken: "miniapp-test-token" });
  const publicPage = await app.inject({ method: "GET", url: "/pilot" });
  assert.equal(publicPage.statusCode, 200);
  assert.equal(publicPage.headers["cache-control"], "no-store");
  assert.ok(publicPage.body.includes("Request a SmartBiz pilot"));
  assert.ok(publicPage.body.includes('id="language-toggle"'));
  assert.ok(publicPage.body.includes("ភាសាខ្មែរ"));
  assert.ok(publicPage.body.includes("contactConsent"));
  assert.ok(publicPage.body.includes("$9"));
  const publicScript = await app.inject({ method: "GET", url: "/pilot.js" });
  assert.equal(publicScript.statusCode, 200);
  assert.ok(publicScript.body.includes("/api/v1/public/pilot-leads"));
  assert.ok(publicScript.body.includes('language==="km"?"km":"en"'));
  assert.ok(publicScript.body.includes("ប្តូរភាសា"));
  const adminPage = await app.inject({ method: "GET", url: "/pilot-admin" });
  assert.equal(adminPage.statusCode, 200);
  assert.ok(adminPage.body.includes("Merchant Pilot Desk"));
  assert.ok(adminPage.body.includes("Admin access"));
  const adminScript = await app.inject({ method: "GET", url: "/pilot-admin.js" });
  assert.equal(adminScript.statusCode, 200);
  assert.ok(adminScript.body.includes("x-smartbiz-pilot-admin-key"));
  assert.ok(adminScript.body.includes("Assigned owner (required before Contacted)"));
  assert.ok(adminScript.body.includes("Activation verification"));
  assert.ok(adminScript.body.includes("Second active session completed within 7 days"));
  assert.ok(adminScript.body.includes("activationComplete"));
  assert.ok(adminScript.body.includes("nextActionAt"));
  assert.ok(adminScript.body.includes("adminKey"));
  await app.close();
});

test("serves Telegram Mini App shell with security and cache headers", async () => {
  const app = createApiServer({ prisma: {}, botToken: "miniapp-test-token" });
  const response = await app.inject({ method: "GET", url: "/app" });
  assert.equal(response.statusCode, 200);
  assert.ok(response.headers["content-type"].includes("text/html"));
  assert.equal(response.headers["cache-control"], "no-store");
  assert.ok(response.headers["content-security-policy"].includes("https://telegram.org"));
  assert.ok(response.body.includes('id="onboarding-form"'));
  assert.ok(response.body.includes("telegram-web-app.js"));
  assert.ok(response.body.includes('data-group="home"'));
  assert.ok(response.body.includes('data-group="sales"'));
  assert.ok(response.body.includes('data-group="catalog"'));
  assert.ok(response.body.includes('data-group="customers"'));
  assert.ok(response.body.includes('data-group="growth"'));
  assert.ok(response.body.includes('id="section-nav"'));
  assert.ok(response.body.includes('id="settings-nav"'));
  await app.close();
});

test("serves Mini App client which sends Telegram initData in authorization header", async () => {
  const app = createApiServer({ prisma: {}, botToken: "miniapp-test-token" });
  const response = await app.inject({ method: "GET", url: "/app.js" });
  assert.equal(response.statusCode, 200);
  assert.ok(response.headers["content-type"].includes("javascript"));
  assert.ok(response.body.includes("Authorization: `tma ${state.initData}`"));
  assert.ok(response.body.includes("navigationSections"));
  assert.ok(response.body.includes("Needs your attention"));
  assert.ok(response.body.includes("Payments to review"));
  assert.ok(response.body.includes("Getting started"));
  assert.ok(response.body.includes("Recent orders"));
  assert.ok(response.body.includes("cumulative completed-order sales"));
  assert.ok(response.body.includes("/api/v1/onboarding"));
  assert.ok(response.body.includes("Add a product"));
  assert.ok(response.body.includes("Add a customer"));
  assert.ok(response.body.includes("/crm/summary"));
  assert.ok(response.body.includes("/crm/customers?"));
  assert.ok(response.body.includes("/retention-automation/preview"));
  assert.ok(response.body.includes("Customer win-back automation"));
  assert.ok(response.body.includes("Maximum recipients per daily run"));
  assert.ok(response.body.includes("Run retention campaign now"));
  assert.ok(response.body.includes("cooldownDays"));
  assert.ok(response.body.includes("Customer segments"));
  assert.ok(response.body.includes("Repeat buyers"));
  assert.ok(response.body.includes("At risk · no purchase in 30+ days"));
  assert.ok(response.body.includes("Recent purchase history"));
  assert.ok(response.body.includes("/analytics/overview"));
  assert.ok(response.body.includes("/subscription/billing"));
  assert.ok(response.body.includes("Create payment request"));
  assert.ok(response.body.includes("First-100 offer"));
  assert.ok(response.body.includes("Paid access activates only after verification."));
  assert.ok(response.body.includes("Revenue & retention analytics"));
  assert.ok(response.body.includes("Repeat purchase rate"));
  assert.ok(response.body.includes("Campaign performance"));
  assert.ok(response.body.includes("Loyalty engagement"));
  assert.ok(response.body.includes("Last 90 days"));
  assert.ok(response.body.includes("Customers who clicked"));
  assert.ok(response.body.includes("Click-to-customer conversion"));
  assert.ok(response.body.includes("attributionWindowDays"));
  assert.ok(response.body.includes("/marketing/"));
  assert.ok(response.body.includes("/loyalty/"));
  assert.ok(response.body.includes("Customer explicitly agreed to receive marketing updates"));
  assert.ok(response.body.includes("Record marketing opt-in"));
  assert.ok(response.body.includes("Remove marketing consent"));
  assert.ok(response.body.includes("Award points"));
  assert.ok(response.body.includes("/marketing/campaigns"));
  assert.ok(response.body.includes("/loyalty/accounts"));
  assert.ok(response.body.includes("Create a campaign draft"));
  assert.ok(response.body.includes("Percentage discount"));
  assert.ok(response.body.includes("Fixed amount discount"));
  assert.ok(response.body.includes("Maximum discount for percentage offers"));
  assert.ok(response.body.includes("Eligible campaign offer"));
  assert.ok(response.body.includes("/marketing/offers/eligible"));
  assert.ok(response.body.includes("Campaign discount:"));
  assert.ok(response.body.includes("Preview audience"));
  assert.ok(response.body.includes("Send Telegram campaign"));
  assert.ok(response.body.includes("View results"));
  assert.ok(response.body.includes("/performance"));
  assert.ok(response.body.includes("/telegram-link"));
  assert.ok(response.body.includes("Create Telegram link"));
  assert.ok(response.body.includes("telegramLinkedCount"));
  assert.ok(response.body.includes("window.confirm"));
  assert.ok(response.body.includes("/send"));
  assert.ok(response.body.includes("Customer explicitly agreed to receive marketing updates"));
  assert.ok(response.body.includes("Record loyalty points"));
  assert.ok(response.body.includes("Award points"));
  assert.ok(response.body.includes("marketingOptIn"));
  assert.ok(response.body.includes("lifetimeValue"));
  assert.ok(response.body.includes("Create an order"));
  assert.ok(response.body.includes("Record a payment"));
  assert.ok(response.body.includes("/payments"));
  assert.ok(response.body.includes("Confirm received"));
  assert.ok(response.body.includes("Update status"));
  assert.ok(response.body.includes("order-status-badge"));
  assert.ok(response.body.includes("order-total"));
  assert.ok(response.body.includes('order-status-badge status-${String(order.status).toLowerCase()}'));
  assert.ok(response.body.includes('method: "PATCH", body: JSON.stringify({ status: select.value })'));
  assert.ok(response.body.includes("Order status updated."));
  assert.ok(response.body.includes("Add another item"));
  assert.ok(response.body.includes('values.getAll("productId")'));
  assert.ok(response.body.includes("Adjust stock"));
  assert.ok(response.body.includes("Business profile"));
  assert.ok(response.body.includes("dashboard/summary"));
  assert.ok(response.body.includes("Save profile"));
  assert.ok(response.body.includes("Share your store"));
  assert.ok(response.body.includes("Store QR code"));
  assert.ok(response.body.includes("/s/"));
  assert.ok(response.body.includes('["profile", "inventory-threshold"].includes(form.dataset.create) ? "PATCH" : "POST"'));
  assert.ok(response.body.includes("inventory/adjustments"));
  assert.ok(response.body.includes("inventory/movements"));
  assert.ok(response.body.includes("Track inventory for this product"));
  assert.ok(response.body.includes("Low-stock alert"));
  assert.ok(response.body.includes("lowStockAt"));
  assert.ok(response.body.includes("Recent stock movements"));
  assert.ok(response.body.includes("LOW STOCK"));
  assert.ok(response.body.includes("inventory-threshold"));
  assert.ok(response.body.includes("data-create"));
  assert.ok(!response.body.includes("telegramId:"));
  await app.close();
});

test("business discovery returns only active memberships for verified Telegram identity", async () => {
  let query;
  const prisma = {
    user: { findUnique: async (args) => {
      query = args;
      return { memberships: [{ role: "OWNER", business: {
        id: "biz-a", name: "Merchant A", type: "RESTAURANT", currency: "USD",
        subscription: { status: "ACTIVE", plan: { code: "FREE", name: "Free" } },
      } }] };
    } },
  };
  const app = createApiServer({ prisma, botToken: "miniapp-test-token" });
  const response = await app.inject({
    method: "GET", url: "/api/v1/me/businesses",
    headers: { authorization: `tma ${signedData("miniapp-test-token")}` },
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), [{
    businessId: "biz-a", name: "Merchant A", type: "RESTAURANT", currency: "USD",
    role: "OWNER", subscription: { status: "ACTIVE", planCode: "FREE", planName: "Free" },
  }]);
  assert.equal(query.where.telegramId, 123456n);
  assert.deepEqual(query.select.memberships.where, { isActive: true, business: { isActive: true } });
  await app.close();
});

test("business discovery rejects unauthenticated requests", async () => {
  const app = createApiServer({ prisma: {}, botToken: "miniapp-test-token" });
  const response = await app.inject({ method: "GET", url: "/api/v1/me/businesses" });
  assert.equal(response.statusCode, 401);
  await app.close();
});

test("serves customer membership registration client with consent kept optional", async () => {
  const app = createApiServer({ prisma: {}, botToken: "miniapp-test-token" });
  const response = await app.inject({ method: "GET", url: "/join.js" });
  assert.equal(response.statusCode, 200);
  assert.ok(response.headers["content-type"].includes("javascript"));
  assert.ok(response.body.includes("/registration/start"));
  assert.ok(response.body.includes("/registration/verify"));
  assert.ok(response.body.includes("marketingOptIn"));
  assert.ok(response.body.includes("phone_verification_unavailable"));
  await app.close();
});

test("public store page renders active business catalog and hides inactive products", async () => {
  let query;
  const prisma = {
    business: { findFirst: async (args) => {
      query = args;
      return {
        name: "Kerry Coffee",
        type: "ONLINE_SELLER",
        phone: "+855 12 345 678",
        address: "Phnom Penh, Cambodia",
        currency: "USD",
        products: [
          { name: "Iced Latte", description: "Fresh coffee", price: "3.50", imageUrl: null, category: { name: "Drinks" } },
          { name: "House Beans", description: null, price: "9.00", imageUrl: "http://unsafe.example/image.jpg", category: null },
        ],
      };
    } },
  };
  const app = createApiServer({ prisma, botToken: "miniapp-test-token" });
  const response = await app.inject({ method: "GET", url: "/s/kerry-coffee-a1b2c3d4" });
  assert.equal(response.statusCode, 200);
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(query.where.slug, "kerry-coffee-a1b2c3d4");
  assert.equal(query.where.isActive, true);
  assert.deepEqual(query.select.products.where, { status: "ACTIVE" });
  assert.ok(response.body.includes("Kerry Coffee"));
  assert.ok(response.body.includes("Iced Latte"));
  assert.ok(response.body.includes("USD 3.50"));
  assert.ok(response.body.includes("Phnom Penh, Cambodia"));
  assert.ok(response.body.includes("tel:+85512345678"));
  assert.ok(!response.body.includes("http://unsafe.example/image.jpg"));
  assert.ok(response.body.includes("Products &amp; services"));
  assert.ok(response.body.includes("Join membership"));
  await app.close();
});

test("public store page returns 404 for unknown or malformed slugs", async () => {
  const app = createApiServer({ prisma: { business: { findFirst: async () => null } }, botToken: "miniapp-test-token" });
  const missing = await app.inject({ method: "GET", url: "/s/unknown-store-12345678" });
  assert.equal(missing.statusCode, 404);
  const malformed = await app.inject({ method: "GET", url: "/s/../invalid" });
  assert.equal(malformed.statusCode, 404);
  await app.close();
});

test("membership registration stays closed when phone verification is not configured", async () => {
  const app = createApiServer({
    prisma: { business: { findFirst: async () => ({ name: "Kerry Coffee", phone: "+85512345678" }) } },
    botToken: "miniapp-test-token",
    phoneVerificationProvider: { configured: false },
  });
  const page = await app.inject({ method: "GET", url: "/join/kerry-coffee" });
  assert.equal(page.statusCode, 200);
  assert.ok(page.body.includes("Phone verification is not available yet"));
  assert.ok(!page.body.includes('id="registration-start-form"'));
  const start = await app.inject({
    method: "POST",
    url: "/api/v1/public/stores/kerry-coffee/registration/start",
    payload: { phone: "+85512345678" },
  });
  assert.equal(start.statusCode, 503);
  assert.equal(start.json().error, "phone_verification_unavailable");
  await app.close();
});

test("verified phone registration creates one store-scoped membership and a private digital card link", async () => {
  const phone = "+85512345678";
  let sentPhone = null;
  let createdCustomer = null;
  let createdMembershipCard = null;
  let challengeData = null;
  let transactionIsolation = null;
  let cardTokenHash = null;
  const cardRecord = {
    memberNumber: "SB-ABCDEF123456",
    createdAt: new Date("2026-12-03T08:00:00Z"),
    business: { name: "Kerry Coffee" },
    customer: { displayName: "Sokha Leng", firstName: "Sokha", loyaltyAccount: { balance: 0 } },
  };
  const tx = {
    customerRegistrationChallenge: {
      updateMany: async ({ where }) => {
        assert.ok(where.consumedAt === null);
        return { count: 1 };
      },
    },
    customer: {
      findMany: async () => [],
      create: async ({ data }) => {
        createdCustomer = data;
        return { id: "customer-new" };
      },
    },
    loyaltyAccount: {
      upsert: async ({ where, create }) => {
        assert.equal(where.businessId_customerId.customerId, "customer-new");
        assert.equal(create.businessId, "business-one");
        return { balance: 0 };
      },
    },
    membershipCard: {
      upsert: async ({ create, update }) => {
        createdMembershipCard = create;
        cardTokenHash = create.qrTokenHash;
        assert.equal(update.status, "ACTIVE");
        return { memberNumber: "SB-ABCDEF123456" };
      },
    },
  };
  const prisma = {
    business: { findFirst: async () => ({ id: "business-one" }) },
    customerRegistrationChallenge: {
      count: async () => 0,
      create: async ({ data }) => { challengeData = data; return { id: "challenge-one", ...data }; },
      findFirst: async () => ({ id: "challenge-one" }),
      updateMany: async () => ({ count: 1 }),
    },
    customer: { findMany: async () => [] },
    membershipCard: { findFirst: async () => cardRecord },
    $transaction: async (callback, options) => {
      transactionIsolation = options.isolationLevel;
      return callback(tx);
    },
  };
  const provider = {
    configured: true,
    sendCode: async (to) => { sentPhone = to; },
    checkCode: async (to, code) => to === phone && code === "123456",
  };
  const app = createApiServer({ prisma, botToken: "miniapp-test-token", phoneVerificationProvider: provider });

  const page = await app.inject({ method: "GET", url: "/join/kerry-coffee" });
  assert.equal(page.statusCode, 200);
  assert.ok(page.body.includes('id="registration-start-form"'));
  assert.ok(page.body.includes("promotions and updates"));
  assert.ok(page.body.includes("optional"));

  const start = await app.inject({
    method: "POST",
    url: "/api/v1/public/stores/kerry-coffee/registration/start",
    payload: { phone },
  });
  assert.equal(start.statusCode, 201, start.body);
  assert.equal(sentPhone, phone);
  assert.ok(challengeData.phoneHash);
  assert.ok(challengeData.challengeTokenHash);
  assert.ok(!challengeData.phoneHash.includes(phone));

  const verification = await app.inject({
    method: "POST",
    url: "/api/v1/public/stores/kerry-coffee/registration/verify",
    payload: {
      phone,
      challengeToken: start.json().challengeToken,
      code: "123456",
      displayName: "Sokha Leng",
      marketingOptIn: false,
    },
  });
  assert.equal(verification.statusCode, 201, verification.body);
  assert.equal(verification.json().memberNumber, "SB-ABCDEF123456");
  assert.equal(verification.json().pointsBalance, 0);
  assert.ok(verification.json().cardUrl.startsWith("/m/"));
  assert.equal(createdCustomer.phone, phone);
  assert.equal(createdCustomer.phoneVerifiedAt instanceof Date, true);
  assert.equal(createdCustomer.marketingOptIn, false);
  assert.equal(createdCustomer.marketingConsentUpdatedAt, null);
  assert.equal(transactionIsolation, "Serializable");
  assert.ok(createdMembershipCard.memberNumber.startsWith("SB-"));
  assert.ok(/^[a-f0-9]{64}$/.test(cardTokenHash));
  assert.equal(cardTokenHash.length, 64);

  const card = await app.inject({ method: "GET", url: verification.json().cardUrl });
  assert.equal(card.statusCode, 200);
  assert.equal(card.headers["cache-control"], "no-store");
  assert.ok(card.body.includes("Sokha Leng"));
  assert.ok(card.body.includes("SB-ABCDEF123456"));
  assert.ok(card.body.includes("0</strong>"));
  assert.ok(card.body.includes("data=SMARTBIZ%7CMEMBER%7CSB-ABCDEF123456"));
  assert.ok(!card.body.includes(phone));
  await app.close();
});
