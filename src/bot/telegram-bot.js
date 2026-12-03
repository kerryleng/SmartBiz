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

export function registerTelegramHandlers(bot, { webAppUrl, onCustomerLink, onCustomerJoin } = {}) {
  const url = validateWebAppUrl(webAppUrl);

  bot.start(async (ctx) => {
    const payload = String(ctx.startPayload || "");
    const joinMatch = /^join_([A-Za-z0-9_-]{32})$/.exec(payload);
    if (joinMatch) {
      if (typeof onCustomerJoin !== "function" || !ctx.from?.id) {
        return ctx.reply("Membership registration is unavailable right now. Please try again shortly.");
      }
      try {
        const membership = await onCustomerJoin(ctx.from, joinMatch[1]);
        if (!membership) {
          return ctx.reply("This store link has expired or was already used. Please return to the store and tap Join with Telegram again.");
        }
        const message = [
          "You're now a member of " + membership.businessName + "! 🎉",
          "",
          "Member number: " + membership.memberNumber,
          "Loyalty points: " + Number(membership.pointsBalance || 0).toLocaleString("en-US"),
          "",
          "Your digital membership card is ready.",
        ].join("\n");
        return ctx.reply(message, Markup.inlineKeyboard([
          Markup.button.url("View membership card", membership.cardUrl),
        ]));
      } catch (error) {
        console.error("[SMARTBIZ] Telegram membership registration failed:", error);
        return ctx.reply("We could not create your membership right now. Please try again from the store link.");
      }
    }

    const match = /^link_([A-Za-z0-9_-]{32,64})$/.exec(payload);
    if (match) {
      if (typeof onCustomerLink !== "function" || !ctx.from?.id) {
        return ctx.reply("Customer linking is unavailable right now. Please ask the business for a new link.");
      }
      try {
        const linked = await onCustomerLink(ctx.from.id, match[1]);
        return ctx.reply(linked
          ? "Your Telegram account is now linked to the customer record. Thank you!"
          : "This customer link is invalid, expired, or already used. Please ask the business for a new link.");
      } catch (error) {
        console.error("[SMARTBIZ] Telegram customer linking failed:", error);
        return ctx.reply("We could not complete the link. Please ask the business for a new link.");
      }
    }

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
