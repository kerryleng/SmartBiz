import "dotenv/config";
import { Telegraf } from "telegraf";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./src/generated/prisma/client.js";
import { createApiServer } from "./src/api/app.js";

const BOT_TOKEN = process.env.BOT_TOKEN;
const PORT = Number(process.env.PORT) || 3000;

if (!BOT_TOKEN) {
  console.error("[SMARTBIZ] FATAL: BOT_TOKEN environment variable is missing.");
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error("[SMARTBIZ] FATAL: DATABASE_URL environment variable is missing.");
  process.exit(1);
}

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });
const bot = new Telegraf(BOT_TOKEN);
let botStarted = false;
let shuttingDown = false;

bot.start(async (ctx) => {
  await ctx.reply(
    "Welcome to SmartBiz! 🚀\n\n" +
    "Your SmartBiz assistant is ready.\n\n" +
    "Type /help to see available commands."
  );
});

bot.help(async (ctx) => {
  await ctx.reply(
    "SmartBiz Assistant\n\n" +
    "/start - Start SmartBiz\n" +
    "/help - Show available commands"
  );
});

bot.catch((error) => {
  console.error("[SMARTBIZ] Telegram error:", error);
});

const app = createApiServer({
  prisma,
  botToken: BOT_TOKEN,
  getTelegramStatus: () => botStarted ? "running" : "starting",
});

async function start() {
  try {
    await app.listen({ port: PORT, host: "0.0.0.0" });
    console.log(`[SMARTBIZ] API server listening on ${PORT}`);
    await bot.launch();
    botStarted = true;
    console.log("[SMARTBIZ] Telegram bot started successfully.");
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
  bot.stop(signal);
  await Promise.allSettled([app.close(), prisma.$disconnect()]);
  process.exit(0);
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

start();
