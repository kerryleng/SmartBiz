import { Markup } from "telegraf";

export function validateWebAppUrl(value) {
  if (value === undefined || value === null || value === "") return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("WEB_APP_URL must be a valid HTTPS URL.");
  }
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new Error("WEB_APP_URL must be an HTTPS URL without embedded credentials.");
  }
  return url.toString();
}

function launchMarkup(url) {
  return Markup.inlineKeyboard([
    Markup.button.webApp("Open SmartBiz", url),
  ]);
}

export function registerTelegramHandlers(bot, { webAppUrl } = {}) {
  const url = validateWebAppUrl(webAppUrl);

  bot.start(async (ctx) => {
    const message = [
      "Welcome to SmartBiz! 🚀",
      "",
      "Your business workspace is ready.",
      url ? "Open the Mini App to manage your business." : "Type /help to see available commands.",
    ].join("\n");
    return url
      ? ctx.reply(message, launchMarkup(url))
      : ctx.reply(message);
  });

  bot.command("app", async (ctx) => {
    if (!url) {
      return ctx.reply("The SmartBiz Mini App is not configured yet. Please contact the administrator.");
    }
    return ctx.reply("Open your SmartBiz business workspace:", launchMarkup(url));
  });

  bot.help(async (ctx) => {
    return ctx.reply([
      "SmartBiz Assistant",
      "",
      "/start - Start SmartBiz",
      "/app - Open the SmartBiz Mini App",
      "/help - Show available commands",
    ].join("\n"));
  });
}

export async function configureTelegramMenuButton(bot, { webAppUrl, logger = console } = {}) {
  const url = validateWebAppUrl(webAppUrl);
  if (!url) return false;

  try {
    await bot.telegram.setChatMenuButton({
      menuButton: {
        type: "web_app",
        text: "Open SmartBiz",
        web_app: { url },
      },
    });
    return true;
  } catch (error) {
    logger.warn("[SMARTBIZ] Could not configure Telegram Mini App menu button:", error);
    return false;
  }
}
