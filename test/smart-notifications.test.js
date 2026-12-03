import test from "node:test";
import assert from "node:assert/strict";
import { createSmartNotificationRunner } from "../src/services/smart-notifications.js";

function mockPrisma({ preference = null } = {}) {
  const state = { notificationStatus: null, notificationRows: [], outboxUpdates: [], sentMessages: [] };
  const event = {
    id: "event-1", businessId: "biz-1", eventKey: "order:1:created", eventType: "ORDER_CREATED",
    payload: { title: "New order", body: "SB-1 · USD 10.00" }, attempts: 0,
  };
  const prisma = {
    notificationOutbox: {
      updateMany: async ({ where, data }) => {
        if (where.status === "PROCESSING") return { count: 0 };
        if (where.id === event.id && where.status === "PENDING") { state.notificationStatus = "PROCESSING"; return { count: 1 }; }
        return { count: 0 };
      },
      findMany: async () => [event],
      update: async ({ data }) => { state.notificationStatus = data.status; state.outboxUpdates.push(data); return {}; },
    },
    business: { findFirst: async () => ({ name: "Test Shop", timezone: "Asia/Phnom_Penh", subscription: { status: "ACTIVE", currentPeriodEnd: null, plan: { entitlements: { featureFlags: ["telegram_notifications"] } } } }) },
    businessMember: { findMany: async () => [{ userId: "user-1", user: { id: "user-1", telegramId: 123456n } }] },
    notificationPreference: { findUnique: async () => preference },
    businessNotification: { createMany: async ({ data }) => { state.notificationRows.push(...data); return { count: data.length }; } },
  };
  return { prisma, state };
}

test("creates one in-app notification for each active member by default", async () => {
  const { prisma, state } = mockPrisma();
  const runner = createSmartNotificationRunner({ prisma, logger: { warn() {}, error() {} } });
  const result = await runner.runBatch();
  assert.equal(result.processed, 1);
  assert.equal(state.notificationRows.length, 1);
  assert.equal(state.notificationRows[0].userId, "user-1");
  assert.equal(state.notificationStatus, "SENT");
});

test("retries when Telegram is enabled but delivery fails", async () => {
  const { prisma, state } = mockPrisma({ preference: { enabled: true, eventSettings: {}, inAppEnabled: true, telegramEnabled: true, quietHoursStart: null, quietHoursEnd: null } });
  const runner = createSmartNotificationRunner({
    prisma,
    sendTelegramMessage: async () => { throw new Error("blocked"); },
    logger: { warn() {}, error() {} },
  });
  await runner.runBatch();
  assert.equal(state.notificationRows.length, 1);
  assert.equal(state.notificationStatus, "PENDING");
  assert.equal(state.outboxUpdates[0].lastError, "telegram_delivery_failed");
});

test("does not fan out when the member has disabled the event", async () => {
  const { prisma, state } = mockPrisma({ preference: { enabled: true, eventSettings: { ORDER_CREATED: false }, inAppEnabled: true, telegramEnabled: false } });
  const runner = createSmartNotificationRunner({ prisma, logger: { warn() {}, error() {} } });
  await runner.runBatch();
  assert.equal(state.notificationRows.length, 0);
  assert.equal(state.notificationStatus, "SENT");
});
