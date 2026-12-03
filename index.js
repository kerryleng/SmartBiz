import "dotenv/config";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { Telegraf } from "telegraf";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./src/generated/prisma/client.js";
import { createApiServer } from "./src/api/app.js";
import { createCustomerRetentionRunner } from "./src/services/customer-retention.js";
import { createSmartNotificationRunner } from "./src/services/smart-notifications.js";
import { configureTelegramMenuButton, registerTelegramHandlers } from "./src/bot/telegram-bot.js";

const BOT_TOKEN = process.env.BOT_TOKEN;
const STAGING_API_ONLY = process.env.STAGING_API_ONLY === "true";
const BOT_ENABLED_VALUE = process.env.TELEGRAM_BOT_ENABLED;
const TELEGRAM_BOT_ENABLED = BOT_ENABLED_VALUE === undefined
  ? !STAGING_API_ONLY
  : BOT_ENABLED_VALUE === "true";
const WEB_APP_URL = process.env.WEB_APP_URL;
const PORT = Number(process.env.PORT) || 3000;

if (!BOT_TOKEN && (!STAGING_API_ONLY || TELEGRAM_BOT_ENABLED)) {
  console.error("[SMARTBIZ] FATAL: BOT_TOKEN is required when Telegram bot polling is enabled.");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("[SMARTBIZ] FATAL: DATABASE_URL environment variable is missing.");
  process.exit(1);
}

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });
const bot = TELEGRAM_BOT_ENABLED ? new Telegraf(BOT_TOKEN) : null;
let botStarted = false;
let telegramBotUsername = null;
let telegramRetryTimer = null;
let telegramRetryDelayMs = 5_000;
let shuttingDown = false;

if (bot) {
  registerTelegramHandlers(bot, {
    webAppUrl: WEB_APP_URL,
    onCustomerLink: async (telegramId, token) => {
      const tokenHash = createHash("sha256").update(String(token)).digest("hex");
      try {
        return await prisma.$transaction(async (tx) => {
          const now = new Date();
          const link = await tx.customerTelegramLink.findFirst({
            where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
            select: { id: true, businessId: true, customerId: true },
          });
          if (!link) return false;
          const customer = await tx.customer.findFirst({
            where: {
              id: link.customerId, businessId: link.businessId,
              marketingOptIn: true, telegramId: null,
            },
            select: { id: true },
          });
          if (!customer) return false;
          const claimed = await tx.customerTelegramLink.updateMany({
            where: { id: link.id, tokenHash, usedAt: null, expiresAt: { gt: now } },
            data: { usedAt: now },
          });
          if (claimed.count !== 1) return false;
          const attached = await tx.customer.updateMany({
            where: {
              id: link.customerId, businessId: link.businessId,
              marketingOptIn: true, telegramId: null,
            },
            data: { telegramId: BigInt(telegramId) },
          });
          return attached.count === 1;
        }, { isolationLevel: "Serializable" });
      } catch (error) {
        if (error?.code === "P2002" || error?.code === "P2034") return false;
        throw error;
      }
    },
    onCustomerJoin: async (telegramUser, token) => {
      if (!WEB_APP_URL || !telegramUser?.id) return false;
      const tokenHash = createHash("sha256").update(String(token)).digest("hex");
      const telegramId = BigInt(telegramUser.id);
      const firstName = String(telegramUser.first_name || "").trim().slice(0, 100) || null;
      const lastName = String(telegramUser.last_name || "").trim().slice(0, 100) || null;
      const displayName = [firstName, lastName].filter(Boolean).join(" ")
        || (telegramUser.username ? "@" + telegramUser.username : "Telegram customer");

      try {
        return await prisma.$transaction(async (tx) => {
          const now = new Date();
          const join = await tx.customerTelegramJoin.findFirst({
            where: {
              tokenHash,
              usedAt: null,
              expiresAt: { gt: now },
              business: { isActive: true },
            },
            select: {
              id: true,
              businessId: true,
              business: { select: { name: true } },
            },
          });
          if (!join) return false;

          const claimed = await tx.customerTelegramJoin.updateMany({
            where: { id: join.id, tokenHash, usedAt: null, expiresAt: { gt: now } },
            data: { usedAt: now },
          });
          if (claimed.count !== 1) return false;

          const customer = await tx.customer.upsert({
            where: {
              businessId_telegramId: {
                businessId: join.businessId,
                telegramId,
              },
            },
            create: {
              businessId: join.businessId,
              telegramId,
              firstName,
              lastName,
              displayName,
            },
            update: {
              ...(firstName ? { firstName } : {}),
              ...(lastName ? { lastName } : {}),
            },
            select: { id: true },
          });

          const loyaltyAccount = await tx.loyaltyAccount.upsert({
            where: {
              businessId_customerId: {
                businessId: join.businessId,
                customerId: customer.id,
              },
            },
            create: { businessId: join.businessId, customerId: customer.id },
            update: {},
            select: { balance: true },
          });

          const existingCard = await tx.membershipCard.findUnique({
            where: {
              businessId_customerId: {
                businessId: join.businessId,
                customerId: customer.id,
              },
            },
            select: { id: true, memberNumber: true },
          });

          const cardId = existingCard?.id || randomUUID();
          const membershipToken = createHmac("sha256", BOT_TOKEN)
            .update("smartbiz:membership-card:" + join.businessId + ":" + cardId)
            .digest("base64url");
          const qrTokenHash = createHash("sha256").update(membershipToken).digest("hex");
          const memberNumber = existingCard?.memberNumber
            || "SB-" + randomBytes(6).toString("hex").toUpperCase();

          if (existingCard) {
            await tx.membershipCard.update({
              where: { businessId_id: { businessId: join.businessId, id: cardId } },
              data: { qrTokenHash, status: "ACTIVE" },
            });
          } else {
            await tx.membershipCard.create({
              data: {
                id: cardId,
                businessId: join.businessId,
                customerId: customer.id,
                memberNumber,
                qrTokenHash,
                status: "ACTIVE",
              },
            });
          }

          return {
            businessName: join.business.name,
            memberNumber,
            pointsBalance: loyaltyAccount.balance,
            cardUrl: new URL("/m/" + membershipToken, WEB_APP_URL).toString(),
          };
        }, { isolationLevel: "Serializable" });
      } catch (error) {
        if (error?.code === "P2002" || error?.code === "P2034") return false;
        throw error;
      }
    },
  });
  bot.catch((error) => {
    console.error("[SMARTBIZ] Telegram update error:", error);
  });
}

const smartNotificationRunner = createSmartNotificationRunner({
  prisma,
  sendTelegramMessage: bot
    ? (chatId, text, extra) => bot.telegram.sendMessage(chatId, text, extra)
    : null,
  logger: console,
});
let smartNotificationTimer = null;

const retentionRunner = createCustomerRetentionRunner({
  prisma,
  sendTelegramMessage: bot
    ? (chatId, text, extra) => bot.telegram.sendMessage(chatId, text, extra)
    : null,
  getTelegramStatus: () => botStarted ? "running" : (bot ? "starting" : "disabled"),
  trackingBaseUrl: WEB_APP_URL ? new URL(WEB_APP_URL).origin : null,
  logger: console,
});
let retentionTimer = null;

function launchTelegramPolling() {
  if (!bot || shuttingDown) return;
  const polling = bot.launch(() => {
    botStarted = true;
    telegramRetryDelayMs = 5_000;
    console.log("[SMARTBIZ] Telegram bot started successfully.");
    startRetentionScheduler();
    void configureTelegramMenuButton(bot, { webAppUrl: WEB_APP_URL, logger: console })
      .catch((error) => {
        console.error("[SMARTBIZ] Telegram menu button setup failed:", error);
      });
  });
  polling.catch((error) => {
    botStarted = false;
    console.error("[SMARTBIZ] Telegram polling stopped with an error:", error);
    if (shuttingDown || telegramRetryTimer) return;
    const delay = telegramRetryDelayMs;
    telegramRetryDelayMs = Math.min(telegramRetryDelayMs * 2, 60_000);
    console.warn("[SMARTBIZ] Telegram polling will retry in " + Math.round(delay / 1000) + " seconds.");
    telegramRetryTimer = setTimeout(() => {
      telegramRetryTimer = null;
      launchTelegramPolling();
    }, delay);
    telegramRetryTimer.unref?.();
  });
}

function startRetentionScheduler() {
  if (retentionTimer || !bot) return;
  const tick = () => {
    void retentionRunner.runDueAutomations().catch((error) => {
      console.error("[SMARTBIZ] Retention scheduler error:", error);
    });
  };
  tick();
  retentionTimer = setInterval(tick, 60 * 1000);
  retentionTimer.unref?.();
}

function startSmartNotificationScheduler() {
  if (smartNotificationTimer) return;
  const tick = () => {
    void smartNotificationRunner.runBatch({ limit: 30 }).catch((error) => {
      console.error("[SMARTBIZ] Smart notification scheduler error:", error);
    });
  };
  tick();
  smartNotificationTimer = setInterval(tick, 5_000);
  smartNotificationTimer.unref?.();
}

const app = createApiServer({
  prisma,
  botToken: BOT_TOKEN,
  getTelegramStatus: () => botStarted ? "running" : (bot ? "starting" : "disabled"),
  getTelegramBotUsername: () => telegramBotUsername,
  trackingBaseUrl: WEB_APP_URL ? new URL(WEB_APP_URL).origin : null,
  sendTelegramMessage: bot
    ? (chatId, text, extra) => bot.telegram.sendMessage(chatId, text, extra)
    : null,
  runRetentionAutomation: retentionRunner.runAutomationById,
  billingAdminToken: process.env.SMARTBIZ_BILLING_ADMIN_TOKEN || null,
  billingPaymentInstructions: process.env.SMARTBIZ_PAYMENT_INSTRUCTIONS || null,
  pilotAdminToken: process.env.SMARTBIZ_PILOT_ADMIN_TOKEN || null,
});

async function start() {
  try {
    await app.listen({ port: PORT, host: "0.0.0.0" });
    console.log(`[SMARTBIZ] API server listening on ${PORT}`);
    startSmartNotificationScheduler();

    if (bot) {
      try {
        const botInfo = await bot.telegram.getMe();
        telegramBotUsername = botInfo.username || null;
      } catch (error) {
        console.error("[SMARTBIZ] Could not read Telegram bot username:", error);
      }
      console.log("[SMARTBIZ] Starting Telegram bot polling...");
      // Telegraf's launch promise remains pending during long polling. Use the
      // onLaunch callback for readiness and retry transient Telegram API failures.
      launchTelegramPolling();
    } else {
      console.log("[SMARTBIZ] Telegram bot disabled; staging API-only mode is active.");
    }

    console.log("[SMARTBIZ] Application startup complete.");
  } catch (error) {
    console.error("[SMARTBIZ] STARTUP FAILED:", error);
    await app.close().catch(() => {});
    await prisma.$disconnect().catch(() => {});
    process.exit(1);
  }
}

async function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[SMARTBIZ] Received ${signal}. Shutting down...`);
  botStarted = false;
  if (retentionTimer) clearInterval(retentionTimer);
  retentionTimer = null;
  if (smartNotificationTimer) clearInterval(smartNotificationTimer);
  smartNotificationTimer = null;
  if (telegramRetryTimer) clearTimeout(telegramRetryTimer);
  telegramRetryTimer = null;
  bot?.stop(signal);
  await Promise.allSettled([app.close(), prisma.$disconnect()]);
  process.exit(0);
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

start();
