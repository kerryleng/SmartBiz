import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createApiServer } from "../src/api/app.js";

const token = "monetization-test-token";
const adminToken = "billing-admin-test-secret";
function auth() {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: 919191, first_name: "Owner" }),
  });
  const data = [...params.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => key + "=" + value).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  params.set("hash", createHmac("sha256", secret).update(data).digest("hex"));
  return { authorization: "tma " + params.toString() };
}
const headers = auth();

function fixture() {
  const business = { id: "business-one", isActive: true };
  const subscription = {
    id: "sub-one", businessId: business.id, planId: "plan-free", status: "ACTIVE",
    plan: { code: "FREE" }, earlyAdopter: false, cancelAtPeriodEnd: false,
    currentPeriodEnd: null, priceAtSignup: null,
  };
  const plan = { id: "plan-pro", code: "PRO", name: "Pro", monthlyPrice: "9.00", annualPrice: "90.00" };
  const invoices = [];
  let activated = null;
  const tx = {
    subscriptionInvoice: {
      updateMany: async ({ where, data }) => {
        if (!where.id) return { count: 0 };
        const row = invoices.find((x) => x.id === where.id && x.status === where.status
          && x.paymentReference === where.paymentReference);
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
      findFirst: async () => null,
      count: async () => invoices.filter((x) => x.earlyAdopter && x.status === "PENDING").length,
      create: async ({ data }) => {
        const row = { id: "invoice-one", ...data, plan: { code: plan.code, name: plan.name } };
        invoices.push(row);
        return row;
      },
      findUnique: async ({ where }) => invoices.find((x) => x.id === where.id) || null,
    },
    subscription: {
      findUnique: async () => subscription,
      count: async () => 0,
      update: async ({ data }) => { activated = data; return data; },
    },
    plan: { findFirst: async () => plan },
  };
  const prisma = {
    businessMember: { findFirst: async () => ({
      businessId: business.id, userId: "user-one", role: "OWNER", business,
    }) },
    subscription: { updateMany: async () => ({ count: 1 }) },
    subscriptionInvoice: {
      updateMany: async ({ where, data }) => {
        const row = invoices.find((x) => x.id === where.id && x.status === where.status);
        if (!row) return { count: 0 };
        Object.assign(row, data);
        return { count: 1 };
      },
      findMany: async () => invoices,
      count: async () => invoices.filter((x) => x.earlyAdopter && x.status === "PENDING").length,
    },
    plan: { findMany: async () => [plan] },
    $transaction: async (callback) => callback(tx),
  };
  return { prisma, invoices, activated: () => activated };
}

test("Free tier blocks CRM routes before accessing CRM data", async () => {
  const f = fixture();
  f.prisma.subscription.findUnique = async () => ({
    status: "ACTIVE",
    plan: {
      id: "free", code: "FREE", name: "Free",
      entitlements: { tier: "FREE", featureFlags: ["core_operations"], limits: { products: 50, customers: 500, campaignsPerMonth: 0 } },
    },
  });
  const app = createApiServer({ prisma: f.prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/business-one/crm/summary", headers,
  });
  assert.equal(response.statusCode, 402);
  assert.equal(response.json().error, "feature_not_in_plan");
  assert.equal(response.json().details.feature, "crm");
  await app.close();
});

test("Pro monthly first-100 invoice is priced at USD 5 and only server verification activates it", async () => {
  const f = fixture();
  const app = createApiServer({
    prisma: f.prisma, botToken: token, billingAdminToken: adminToken,
    billingPaymentInstructions: "Transfer to the SmartBiz test account.",
  });
  const create = await app.inject({
    method: "POST", url: "/api/v1/businesses/business-one/subscription/invoices",
    headers, payload: { planCode: "PRO", billingInterval: "MONTHLY" },
  });
  assert.equal(create.statusCode, 201, create.body);
  assert.equal(Number(create.json().amount), 5);
  assert.equal(create.json().earlyAdopter, true);
  const invoiceId = create.json().id;

  const reference = await app.inject({
    method: "PUT",
    url: "/api/v1/businesses/business-one/subscription/invoices/" + invoiceId + "/payment-reference",
    headers, payload: { paymentReference: "BANK-REF-123" },
  });
  assert.equal(reference.statusCode, 200, reference.body);

  const denied = await app.inject({
    method: "POST", url: "/api/v1/platform/subscription-invoices/" + invoiceId + "/verify",
    payload: { paymentReference: "BANK-REF-123" },
  });
  assert.equal(denied.statusCode, 401);

  const verified = await app.inject({
    method: "POST", url: "/api/v1/platform/subscription-invoices/" + invoiceId + "/verify",
    headers: { "x-smartbiz-billing-admin-key": adminToken },
    payload: { paymentReference: "BANK-REF-123" },
  });
  assert.equal(verified.statusCode, 200, verified.body);
  assert.equal(verified.json().status, "PAID");
  assert.equal(f.activated().earlyAdopter, true);
  assert.equal(f.activated().priceAtSignup, "5.00");
  await app.close();
});
