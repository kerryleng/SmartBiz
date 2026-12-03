import test from "node:test";
import assert from "node:assert/strict";
import { createApiServer } from "../src/api/app.js";

test("serves Telegram Mini App shell with security and cache headers", async () => {
  const app = createApiServer({ prisma: {}, botToken: "miniapp-test-token" });
  const response = await app.inject({ method: "GET", url: "/app" });
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"], /text\/html/);
  assert.equal(response.headers["cache-control"], "no-store");
  assert.match(response.headers["content-security-policy"], /https:\/\/telegram\.org/);
  assert.match(response.body, /id="onboarding-form"/);
  assert.match(response.body, /telegram-web-app\.js/);
  await app.close();
});

test("serves Mini App client which sends Telegram initData in authorization header", async () => {
  const app = createApiServer({ prisma: {}, botToken: "miniapp-test-token" });
  const response = await app.inject({ method: "GET", url: "/app.js" });
  assert.equal(response.statusCode, 200);
  assert.match(response.headers["content-type"], /javascript/);
  assert.match(response.body, /Authorization: `tma \${initData}`/);
  assert.match(response.body, /POST.*api\/v1\/onboarding/s);
  assert.doesNotMatch(response.body, /telegramId\s*:/);
  await app.close();
});
