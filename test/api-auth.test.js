import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createApiServer } from "../src/api/app.js";

const token = "test-bot-token";
const now = Date.now();
function initData() {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(now / 1000)),
    user: JSON.stringify({ id: 123456, first_name: "Test" }),
  });
  const data = [...params.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k,v]) => `${k}=${v}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  params.set("hash", createHmac("sha256", secret).update(data).digest("hex"));
  return params.toString();
}
function mockPrisma(result) {
  return {
    businessMember: { findFirst: async () => result },
    subscription: { findUnique: async () => ({
      status: "ACTIVE",
      plan: { id: "plan-free", code: "FREE", name: "Free", entitlements: { tier: "FREE", featureFlags: [], limits: {} } },
    }) },
  };
}

test("rejects requests without Telegram authentication", async () => {
  const app = createApiServer({ prisma: mockPrisma(null), botToken: token });
  const response = await app.inject({ method: "GET", url: "/api/v1/businesses/biz-a/context" });
  assert.equal(response.statusCode, 401);
  await app.close();
});

test("returns authorized tenant context for verified Telegram identity", async () => {
  const prisma = mockPrisma({
    businessId: "biz-a", role: "OWNER",
    business: { id: "biz-a", isActive: true },
  });
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/businesses/biz-a/context",
    headers: { authorization: `tma ${initData()}` },
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { businessId: "biz-a", role: "OWNER" });
  await app.close();
});

test("denies verified users without membership in requested tenant", async () => {
  const app = createApiServer({ prisma: mockPrisma(null), botToken: token });
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/businesses/biz-b/context",
    headers: { authorization: `tma ${initData()}` },
  });
  assert.equal(response.statusCode, 403);
  await app.close();
});
