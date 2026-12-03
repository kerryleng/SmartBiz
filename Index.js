
"use strict";

const { Telegraf } = require("telegraf");
const http = require("http");

// =====================================
// SMARTBIZ CONFIGURATION
// =====================================

const BOT_TOKEN = process.env.BOT_TOKEN;
const PORT = Number(process.env.PORT) || 3000;

if (!BOT_TOKEN) {
  console.error(
    "[SMARTBIZ] FATAL: BOT_TOKEN environment variable is missing."
  );
  process.exit(1);
}

// =====================================
// TELEGRAM BOT
// =====================================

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

// =====================================
// HTTP SERVER FOR RENDER
// =====================================

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, {
      "Content-Type": "application/json"
    });

    return res.end(JSON.stringify({
      status: "ok",
      service: "SmartBiz",
      telegram: botStarted ? "running" : "starting"
    }));
  }

  res.writeHead(200, {
    "Content-Type": "text/plain"
  });

  res.end("SmartBiz is online.");
});

// =====================================
// APPLICATION STARTUP
// =====================================

async function start() {
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);

      server.listen(PORT, "0.0.0.0", () => {
        resolve();
      });
    });

    console.log(`[SMARTBIZ] HTTP server listening on ${PORT}`);

    await bot.launch();

    botStarted = true;

    console.log("[SMARTBIZ] Telegram bot started successfully.");
    console.log("[SMARTBIZ] Application startup complete.");

  } catch (error) {
    console.error("[SMARTBIZ] STARTUP FAILED:", error);

    server.close(() => {
      process.exit(1);
    });
  }
}

// =====================================
// GRACEFUL SHUTDOWN
// =====================================

async function shutdown(signal) {
  if (shuttingDown) return;

  shuttingDown = true;

  console.log(`[SMARTBIZ] Received ${signal}. Shutting down...`);

  botStarted = false;
  bot.stop(signal);

  server.close(() => {
    console.log("[SMARTBIZ] Shutdown complete.");
    process.exit(0);
  });
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));

start();
