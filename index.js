import "dotenv/config";
import { Telegraf } from "telegraf";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./src/generated/prisma/client.js";
import { createApiServer } from "./src/api/app.js";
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
let shuttingDown = false;

if (bot) {
  registerTelegramHandlers(bot, { webAppUrl: WEB_APP_URL });
  bot.catch((error) => {
    console.error("[SMARTBIZ] Telegram error:", error);
  });
}

const app = createApiServer({
  prisma,
  botToken: BOT_TOKEN,
  getTelegramStatus: () => botStarted ? "running" : (bot ? "starting" : "disabled"),
});

async function start() {
  try {
    await app.listen({ port: PORT, host: "0.0.0.0" });
    console.log(`[SMARTBIZ] API server listening on ${PORT}`);
    if (bot) {
      await bot.launch();
      botStarted = true;
      console.log("[SMARTBIZ] Telegram bot started successfully.");
      await configureTelegramMenuButton(bot, { webAppUrl: WEB_APP_URL, logger: console });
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
  bot?.stop(signal);
  await Promise.allSettled([app.close(), prisma.$disconnect()]);
  process.exit(0);
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

start();
