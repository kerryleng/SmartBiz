
const { Telegraf } = require("telegraf");
const http = require("http");

// Configuration
const BOT_TOKEN = process.env.BOT_TOKEN;
const PORT = process.env.PORT || 3000;

// Validate environment
if (!BOT_TOKEN) {
  console.error("ERROR: BOT_TOKEN is missing!");
  process.exit(1);
}

// Initialize Telegram bot
const bot = new Telegraf(BOT_TOKEN);

// Telegram commands
bot.start((ctx) => {
  return ctx.reply("Welcome to SmartBiz! 🚀");
});

bot.help((ctx) => {
  return ctx.reply(
    "SmartBiz Assistant\n\n/start - Start bot\n/help - Get help"
  );
});

// Health check endpoint for Render
const server = http.createServer((req, res) => {
  res.writeHead(200, {
    "Content-Type": "application/json"
  });

  res.end(JSON.stringify({
    status: "OK",
    service: "SmartBiz"
  }));
});

// Error handling
bot.catch((err) => {
  console.error("Bot error:", err);
});

// Start application
async function start() {
  try {
    server.listen(PORT, "0.0.0.0", () => {
      console.log(`SmartBiz server running on port ${PORT}`);
    });

    await bot.launch();

    console.log("SmartBiz Telegram bot is running!");
  } catch (error) {
    console.error("Startup failed:", error);
    process.exit(1);
  }
}

// Graceful shutdown
process.once("SIGINT", () => bot.stop("SIGINT"));
process.once("SIGTERM", () => bot.stop("SIGTERM"));

start();
