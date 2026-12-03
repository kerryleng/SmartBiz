import test from "node:test";
import assert from "node:assert/strict";
import {
  configureTelegramMenuButton,
  registerTelegramHandlers,
  validateWebAppUrl,
} from "../src/bot/telegram-bot.js";

function fakeBot() {
  const handlers = { commands: new Map() };
  const bot = {
    start(handler) { handlers.start = handler; },
    command(name, handler) { handlers.commands.set(name, handler); },
    help(handler) { handlers.help = handler; },
  };
  return { bot, handlers };
}

test("validates Mini App URL as HTTPS", () => {
  assert.equal(validateWebAppUrl("https://smartbiz-staging.onrender.com/app"),
    "https://smartbiz-staging.onrender.com/app");
  assert.equal(validateWebAppUrl(undefined), null);
  assert.throws(() => validateWebAppUrl("http://example.com/app"), /HTTPS/);
  assert.throws(() => validateWebAppUrl("not-a-url"), /valid HTTPS URL/);
  assert.throws(() => validateWebAppUrl("https://user:pass@example.com/app"), /embedded credentials/);
});

test("/start and /app expose the staging Mini App launch button", async () => {
  const { bot, handlers } = fakeBot();
  const url = "https://smartbiz-staging.onrender.com/app";
  registerTelegramHandlers(bot, { webAppUrl: url });
  const replies = [];
  const ctx = { reply: async (...args) => replies.push(args) };

  await handlers.start(ctx);
  await handlers.commands.get("app")(ctx);

  assert.equal(replies.length, 2);
  assert.ok(replies[0][0].includes("Welcome to SmartBiz"));
  for (const [, markup] of replies) {
    const button = markup.reply_markup.inline_keyboard[0][0];
    assert.equal(button.text, "Open SmartBiz");
    assert.equal(button.web_app.url, url);
  }
});

test("/start and /app remain safe when no Mini App URL is configured", async () => {
  const { bot, handlers } = fakeBot();
  registerTelegramHandlers(bot);
  const replies = [];
  const ctx = { reply: async (...args) => replies.push(args) };

  await handlers.start(ctx);
  await handlers.commands.get("app")(ctx);

  assert.equal(replies.length, 2);
  assert.equal(replies[0].length, 1);
  assert.match(replies[1][0], /not configured yet/);
});

test("help includes the Mini App command", async () => {
  const { bot, handlers } = fakeBot();
  registerTelegramHandlers(bot, { webAppUrl: "https://smartbiz-staging.onrender.com/app" });
  let message = "";
  await handlers.help({ reply: async (value) => { message = value; } });
  assert.match(message, /\/app - Open the SmartBiz Mini App/);
});

test("configures the default Telegram menu button for the Mini App", async () => {
  let call;
  const bot = { telegram: { setChatMenuButton: async (payload) => { call = payload; return true; } } };
  const url = "https://smartbiz-staging.onrender.com/app";
  const result = await configureTelegramMenuButton(bot, { webAppUrl: url });

  assert.equal(result, true);
  assert.deepEqual(call.menuButton, {
    type: "web_app",
    text: "Open SmartBiz",
    web_app: { url },
  });
});

test("menu button setup failure is non-fatal and logged", async () => {
  const warnings = [];
  const bot = { telegram: { setChatMenuButton: async () => { throw new Error("Telegram unavailable"); } } };
  const result = await configureTelegramMenuButton(bot, {
    webAppUrl: "https://smartbiz-staging.onrender.com/app",
    logger: { warn: (...args) => warnings.push(args) },
  });
  assert.equal(result, false);
  assert.equal(warnings.length, 1);
});


test("Telegram /start consumes a customer-link payload and reports the result", async () => {
  const { bot, handlers } = fakeBot();
  const linkedTokens = [];
  registerTelegramHandlers(bot, {
    onCustomerLink: async (telegramId, token) => {
      linkedTokens.push({ telegramId, token });
      return true;
    },
  });
  let reply = "";
  await handlers.start({
    startPayload: "link_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef",
    from: { id: 123456789 },
    reply: async (value) => { reply = value; },
  });
  assert.deepEqual(linkedTokens, [{
    telegramId: 123456789,
    token: "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef",
  }]);
  assert.match(reply, /now linked to the customer record/);
});

test("Telegram /start rejects a malformed or expired customer-link payload", async () => {
  const { bot, handlers } = fakeBot();
  let callbackCalled = false;
  registerTelegramHandlers(bot, {
    onCustomerLink: async () => { callbackCalled = true; return false; },
  });
  let reply = "";
  await handlers.start({
    startPayload: "link_short",
    from: { id: 123456789 },
    reply: async (value) => { reply = value; },
  });
  assert.equal(callbackCalled, false);
  assert.match(reply, /Welcome to SmartBiz/);
  await handlers.start({
    startPayload: "link_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef",
    from: { id: 123456789 },
    reply: async (value) => { reply = value; },
  });
  assert.match(reply, /invalid, expired, or already used/);
});


test("Telegram /start joins a store membership and returns the digital card link", async () => {
  const { bot, handlers } = fakeBot();
  const linked = [];
  const cardUrl = "https://smartbiz-staging.onrender.com/m/opaque-card-token";
  registerTelegramHandlers(bot, {
    onCustomerJoin: async (telegramUser, token) => {
      linked.push({ telegramUser, token });
      return {
        businessName: "Kerry Coffee",
        memberNumber: "SB-ABCDEF123456",
        pointsBalance: 25,
        cardUrl,
      };
    },
  });

  const replies = [];
  await handlers.start({
    startPayload: "join_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef",
    from: { id: 123456789, first_name: "Sokha", last_name: "Leng", username: "sokha" },
    reply: async (...args) => replies.push(args),
  });

  assert.equal(linked.length, 1);
  assert.equal(linked[0].telegramUser.id, 123456789);
  assert.equal(linked[0].telegramUser.username, "sokha");
  assert.equal(linked[0].token, "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef");
  assert.match(replies[0][0], /Kerry Coffee/);
  assert.match(replies[0][0], /SB-ABCDEF123456/);
  assert.match(replies[0][0], /25/);
  const button = replies[0][1].reply_markup.inline_keyboard[0][0];
  assert.equal(button.text, "View membership card");
  assert.equal(button.url, cardUrl);
});

test("Telegram /start does not create a membership for an invalid join token", async () => {
  const { bot, handlers } = fakeBot();
  let called = false;
  registerTelegramHandlers(bot, {
    onCustomerJoin: async () => { called = true; return false; },
  });
  let reply = "";
  await handlers.start({
    startPayload: "join_ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef",
    from: { id: 123456789 },
    reply: async (value) => { reply = value; },
  });
  assert.equal(called, true);
  assert.match(reply, /expired or was already used/);
});
