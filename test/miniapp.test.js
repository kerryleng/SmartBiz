import test from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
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

test("redirects the root URL, including tracking query parameters, to the Mini App", async () => {
  const app = createApiServer({ prisma: {}, botToken: "miniapp-test-token" });
  const response = await app.inject({ method: "GET", url: "/?utm_source=chatgpt.com" });
  assert.equal(response.statusCode, 302);
  assert.equal(response.headers.location, "/app");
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
  assert.ok(response.body.includes("Service business"));
  assert.ok(response.body.includes("telegram-web-app.js"));
  assert.ok(response.body.includes('data-group="home"'));
  assert.ok(response.body.includes('data-group="manage"'));
  assert.ok(response.body.includes('data-group="customers"'));
  assert.ok(response.body.includes('data-group="more"'));
  assert.ok(!response.body.includes('data-group="sales"'));
  assert.ok(!response.body.includes('data-group="catalog"'));
  assert.ok(!response.body.includes('data-group="growth"'));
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
  assert.ok(response.body.includes('response.status === 401'));
  assert.ok(response.body.includes('telegram_session_expired'));
  assert.ok(response.body.includes('Close and reopen SmartBiz'));
  assert.ok(response.body.includes('webApp.close'));
  assert.ok(response.body.includes('response.status === 402'));
  assert.ok(response.body.includes('response.status === 403'));
  assert.ok(response.body.includes('response.status >= 500'));
  assert.ok(response.body.includes('network_unavailable'));
  assert.ok(response.body.includes('View plans and upgrade'));
  assert.ok(response.body.includes('SmartBiz is temporarily unavailable'));
  assert.ok(response.body.includes('addAction("Retry"'));
  assert.ok(response.body.includes("navigationSections"));
  assert.ok(response.body.includes("addPlusAction"));
  assert.ok(response.body.includes("addStandalonePlusAction"));
  assert.ok(response.body.includes("function listControls"));
  assert.ok(response.body.includes("function listPager"));
  assert.ok(response.body.includes("listQuery(\"customers\")"));
  assert.ok(response.body.includes("listQuery(\"products\")"));
  assert.ok(response.body.includes("listQuery(\"orders\")"));
  assert.ok(response.body.includes("Search order, customer or phone"));
  assert.ok(response.body.includes("Search name, phone or email"));
  assert.ok(response.body.includes("Yesterday"));
  assert.ok(response.body.includes("7 days"));
  assert.ok(response.body.includes("Custom date"));

  assert.ok(response.body.includes("aria-expanded"));
  assert.ok(response.body.includes("inline-create-form"));
  assert.ok(response.body.includes('"orders", "payments", "inventory"'));
  assert.ok(response.body.includes('"Client list"'));
  assert.ok(response.body.includes("Needs your attention"));
  assert.ok(response.body.includes("Revenue & customer behaviour"));
  assert.ok(response.body.includes("SMART AI INTELLIGENCE"));
  assert.ok(response.body.includes("dashboard/intelligence"));
  assert.ok(response.body.includes("Booking calendar"));
  assert.ok(response.body.includes("booking-availability"));
  assert.ok(response.body.includes("dashboard/booking-intelligence"));
  assert.ok(response.body.includes("Booking demand insights"));
  assert.ok(response.body.includes("Repeat booking rate"));
  assert.ok(response.body.includes("Most requested services"));
  assert.ok(response.body.includes("Peak booking patterns"));
  assert.ok(response.body.includes("No-show rate"));
  assert.ok(response.body.includes("Payments to review"));
  assert.ok(response.body.includes("Getting started"));
  assert.ok(response.body.includes("Recent orders"));
  assert.ok(response.body.includes("cumulative completed-order sales"));
  assert.ok(response.body.includes("/api/v1/onboarding"));
  assert.ok(response.body.includes("Add menu item"));
  assert.ok(response.body.includes("Appointment duration (minutes)"));
  assert.ok(response.body.includes("Customer booking page"));
  assert.ok(response.body.includes("categorySelect.name = \"categoryId\""));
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
  assert.ok(response.body.includes("Store logo"));
  assert.ok(response.body.includes("Choose logo from device"));
  assert.ok(response.body.includes("Remove current logo"));
  assert.ok(response.body.includes("X-SmartBiz-Media-Purpose"));
  assert.ok(response.body.includes("business-logo-preview"));
  assert.ok(response.body.includes("Share your store"));
  assert.ok(response.body.includes("Store QR code"));
  assert.ok(response.body.includes("/s/"));
  assert.ok(response.body.includes('["profile", "inventory-threshold"].includes(form.dataset.create) ? "PATCH" : "POST"'));
  assert.ok(response.body.includes("inventory/adjustments"));
  assert.ok(response.body.includes("inventory/movements"));
  assert.ok(response.body.includes("Track inventory for this product"));
  assert.ok(response.body.includes("/media/config"));
  assert.ok(response.body.includes("product-photo-section"));
  assert.ok(response.body.includes("Choose photo from device"));
  assert.ok(response.body.includes("Photo storage is not connected yet"));
  assert.ok(response.body.includes("/media/upload"));
  assert.ok(response.body.includes("Remove current photo"));
  assert.ok(response.body.includes("Edit"));
  assert.ok(response.body.includes("Rename category"));
  assert.ok(response.body.includes('"Move " + category.name + " up"'));
  assert.ok(response.body.includes("category-management-actions"));
  assert.ok(response.body.includes("state.editingProductId"));
  assert.ok(response.body.includes("ARCHIVED"));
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

test("store membership join creates a short-lived Telegram deep link without collecting phone data", async () => {
  let businessQuery;
  let joinData;
  const app = createApiServer({
    prisma: {
      business: { findFirst: async (args) => {
        businessQuery = args;
        return { id: "business-one" };
      } },
      customerTelegramJoin: { create: async ({ data }) => {
        joinData = data;
        return { id: "join-one", ...data };
      } },
    },
    botToken: "miniapp-test-token",
    getTelegramBotUsername: () => "SmartBizBot",
  });

  const before = Date.now();
  const response = await app.inject({ method: "GET", url: "/join/kerry-coffee" });
  assert.equal(response.statusCode, 302);
  assert.equal(response.headers["cache-control"], "no-store");
  assert.equal(businessQuery.where.slug, "kerry-coffee");
  assert.equal(businessQuery.where.isActive, true);

  const target = new URL(response.headers.location);
  assert.equal(target.hostname, "t.me");
  assert.equal(target.pathname, "/SmartBizBot");
  const startPayload = target.searchParams.get("start");
  assert.match(startPayload, /^join_[A-Za-z0-9_-]{32}$/);
  const token = startPayload.slice(5);
  assert.equal(joinData.businessId, "business-one");
  assert.equal(joinData.tokenHash, createHash("sha256").update(token).digest("hex"));
  assert.ok(joinData.expiresAt.getTime() > before);
  assert.ok(joinData.expiresAt.getTime() <= before + 16 * 60 * 1000);
  assert.ok(!JSON.stringify(joinData).includes("phone"));
  await app.close();
});

test("public store page renders active business catalog and hides inactive products", async () => {
  let query;
  const prisma = {
    business: { findFirst: async (args) => {
      query = args;
      return {
        name: "Kerry Coffee",
        logoUrl: "https://res.cloudinary.com/demo-cloud/image/upload/v1/smartbiz/tenant-one/branding/logo.png",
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
  assert.equal(query.select.logoUrl, true);
  assert.deepEqual(query.select.products.where, { status: "ACTIVE" });
  assert.ok(response.body.includes("Kerry Coffee"));
  assert.ok(response.body.includes("https://res.cloudinary.com/demo-cloud/image/upload/v1/smartbiz/tenant-one/branding/logo.png"));
  assert.ok(response.body.includes('class="store-avatar" aria-hidden="true"><img'));
  assert.ok(response.body.includes("Iced Latte"));
  assert.ok(response.body.includes("USD 3.50"));
  assert.ok(response.body.includes("Phnom Penh, Cambodia"));
  assert.ok(response.body.includes("tel:+85512345678"));
  assert.ok(!response.body.includes("http://unsafe.example/image.jpg"));
  assert.ok(response.body.includes("Shop our products"));
  assert.ok(response.body.includes("Shop by category"));
  assert.ok(response.body.includes("data-search=\"iced latte fresh coffee drinks\""));
  assert.ok(response.body.includes("const searchable=card.dataset.search||card.textContent"));
  assert.ok(response.body.includes("searchable.toLocaleLowerCase().includes(q)"));
  assert.ok(response.body.includes("Drinks"));
  assert.ok(response.body.includes("Official business page"));
  assert.ok(response.body.includes("Join with Telegram"));
  await app.close();
});


test("restaurant storefront uses menu language and groups menu items by section", async () => {
  const app = createApiServer({
    prisma: { business: { findFirst: async () => ({
      name: "Kerry Cafe",
      type: "RESTAURANT",
      phone: "+85512345678",
      address: "Phnom Penh",
      currency: "USD",
      products: [
        { id: "restaurant-latte", name: "Iced Latte", description: "Cold coffee", price: "3.50", imageUrl: null, category: { id: "drinks", name: "Drinks" } },
        { id: "restaurant-croissant", name: "Croissant", description: "Butter pastry", price: "2.50", imageUrl: null, category: { id: "bakery", name: "Bakery" } },
      ],
    }) } },
    botToken: "miniapp-test-token",
  });
  const response = await app.inject({ method: "GET", url: "/s/kerry-cafe-a1b2c3d4" });
  assert.equal(response.statusCode, 200);
  assert.ok(response.body.includes("Our Menu"));
  assert.ok(response.body.includes("Browse menu"));
  assert.ok(response.body.includes("Drinks"));
  assert.ok(response.body.includes("Bakery"));
  assert.ok(response.body.includes("Call to order"));
  assert.ok(response.body.includes('href="#category-drinks"'));
  assert.ok(response.body.includes("menu-grid"));
  assert.ok(response.body.includes("Add to order"));
  assert.ok(response.body.includes("id=\"cart-panel\""));
  assert.ok(response.body.includes("Your order"));
  assert.ok(response.body.includes("Place restaurant order"));
  assert.ok(response.body.includes("checkout-fulfillment"));
  assert.ok(response.body.includes("PICKUP"));
  assert.ok(response.body.includes("DELIVERY"));
  assert.ok(response.body.includes("restaurant-croissant"));
  assert.ok(response.body.includes("The restaurant will confirm your order shortly."));
  await app.close();
});

test("clinic storefront presents a service catalog and contact-to-book action without a false booking promise", async () => {
  const app = createApiServer({
    prisma: { business: { findFirst: async () => ({
      name: "City Clinic",
      type: "CLINIC",
      phone: "+85512345678",
      address: "Phnom Penh",
      currency: "USD",
      products: [
        { name: "Consultation", description: "General consultation", price: "15.00", imageUrl: null, category: { id: "consultations", name: "Consultations" } },
      ],
    }) } },
    botToken: "miniapp-test-token",
  });
  const response = await app.inject({ method: "GET", url: "/s/city-clinic-a1b2c3d4" });
  assert.equal(response.statusCode, 200);
  assert.ok(response.body.includes("Our Services"));
  assert.ok(response.body.includes("Browse services"));
  assert.ok(response.body.includes("Call to book"));
  assert.ok(response.body.includes("Consultations"));
  assert.ok(response.body.includes("Book appointment"));
  assert.ok(response.body.includes("Find available times"));
  assert.ok(response.body.includes("Request appointment"));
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

test("store membership join explains when the Telegram bot is unavailable", async () => {
  let createCalled = false;
  const app = createApiServer({
    prisma: {
      business: { findFirst: async () => ({ id: "business-one" }) },
      customerTelegramJoin: { create: async () => { createCalled = true; } },
    },
    botToken: "miniapp-test-token",
    getTelegramBotUsername: () => null,
  });
  const response = await app.inject({ method: "GET", url: "/join/kerry-coffee" });
  assert.equal(response.statusCode, 503);
  assert.match(response.body, /Telegram membership is temporarily unavailable/);
  assert.equal(createCalled, false);
  await app.close();
});


test("online seller storefront renders a mobile-friendly cart and checkout form", async () => {
  const app = createApiServer({
    prisma: { business: { findFirst: async () => ({
      name: "Kerry Shop", type: "ONLINE_SELLER", currency: "KHR",
      products: [{ id: "product-a", name: "Coffee Beans", description: "Arabica beans", price: "12000.00",
        imageUrl: null, category: { id: "coffee", name: "Coffee" } }],
    }) } },
    botToken: "storefront-cart-test-token",
  });
  const response = await app.inject({ method: "GET", url: "/s/kerry-shop-a1b2c3d4" });
  assert.equal(response.statusCode, 200);
  assert.ok(response.body.includes('data-add-to-cart'));
  assert.ok(response.body.includes('data-product-id="product-a"'));
  assert.ok(response.body.includes('data-product-price="12000.00"'));
  assert.ok(response.body.includes('id="cart-dock"'));
  assert.ok(response.body.includes('id="cart-panel"'));
  assert.ok(response.body.includes('id="store-checkout-form"'));
  assert.ok(response.body.includes('name="customerName"'));
  assert.ok(response.body.includes('name="customerPhone"'));
  assert.ok(response.body.includes('id="checkout-submit"'));
  assert.ok(response.body.includes('Place order request'));
  assert.ok(response.body.includes('The seller will confirm product availability, delivery arrangements and payment'));
  assert.ok(response.body.includes('crypto.randomUUID()'));
  assert.ok(response.body.includes('/api/v1/public/stores/kerry-shop-a1b2c3d4/orders'));
  await app.close();
});
