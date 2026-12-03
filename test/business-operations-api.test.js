import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createApiServer } from "../src/api/app.js";

const token = "operations-test-token";
function signedInitData() {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: 778899, first_name: "Merchant" }),
  });
  const data = [...params.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  params.set("hash", createHmac("sha256", secret).update(data).digest("hex"));
  return params.toString();
}
const headers = { authorization: `tma ${signedInitData()}` };
function basePrisma(role = "OWNER") {
  return {
    businessMember: { findFirst: async () => ({
      businessId: "tenant-one", role, business: { id: "tenant-one", isActive: true },
    }) },
  };
}

test("product list is always scoped to the authenticated tenant", async () => {
  const prisma = basePrisma();
  prisma.product = { findMany: async (args) => {
    assert.equal(args.where.businessId, "tenant-one");
    return [{ id: "product-a", businessId: "tenant-one" }];
  } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/products", headers,
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json()[0].businessId, "tenant-one");
  await app.close();
});

test("staff cannot create products", async () => {
  const prisma = basePrisma("STAFF");
  prisma.product = { create: async () => { throw new Error("must not be called"); } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/businesses/tenant-one/products",
    headers,
    payload: { name: "Test product", price: 5 },
  });
  assert.equal(response.statusCode, 403);
  await app.close();
});

test("clinic booking endpoints reject non-clinic businesses", async () => {
  const prisma = basePrisma("OWNER");
  prisma.business = { findFirst: async () => null };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/businesses/tenant-one/bookings",
    headers,
    payload: { serviceName: "Consultation", startsAt: "2026-12-03T09:00:00.000Z" },
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().error, "clinic_booking_only");
  await app.close();
});
