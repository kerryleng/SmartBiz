import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveTenantContext,
  requireTenantRole,
  TenantAccessError,
} from "../src/auth/tenant-context.js";

function mockPrisma(result) {
  const calls = [];
  return {
    calls,
    businessMember: {
      async findFirst(args) {
        calls.push(args);
        return result;
      },
    },
  };
}

test("resolves only an active membership for the requested Telegram user and business", async () => {
  const prisma = mockPrisma({
    businessId: "business-a",
    userId: "user-a",
    role: "MANAGER",
    business: { id: "business-a", isActive: true },
  });

  const context = await resolveTenantContext({
    prisma, telegramId: "123456", businessId: "business-a",
  });

  assert.deepEqual(context, { businessId: "business-a", userId: "user-a", role: "MANAGER" });
  assert.deepEqual(prisma.calls[0].where, {
    businessId: "business-a",
    isActive: true,
    user: { telegramId: 123456n },
  });
  assert.equal(Object.isFrozen(context), true);
});

test("denies a user with no membership in the requested business", async () => {
  const prisma = mockPrisma(null);
  await assert.rejects(
    resolveTenantContext({ prisma, telegramId: "123456", businessId: "business-b" }),
    TenantAccessError,
  );
});

test("denies membership when the business itself is inactive", async () => {
  const prisma = mockPrisma({
    businessId: "business-a",
    role: "OWNER",
    business: { id: "business-a", isActive: false },
  });
  await assert.rejects(
    resolveTenantContext({ prisma, telegramId: "123456", businessId: "business-a" }),
    TenantAccessError,
  );
});

test("enforces role authorization after tenant membership is resolved", () => {
  const context = { businessId: "business-a", role: "STAFF" };
  assert.throws(
    () => requireTenantRole(context, ["OWNER", "ADMIN"]),
    TenantAccessError,
  );
  assert.equal(requireTenantRole(context, ["STAFF"]), context);
});
