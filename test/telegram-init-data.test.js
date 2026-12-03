import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { verifyTelegramInitData, TelegramAuthError } from "../src/auth/telegram-init-data.js";

const token = "test-bot-token";
const now = 1_800_000_000_000;

function signedInitData(overrides = {}) {
  const values = new Map([
    ["auth_date", String(Math.floor(now / 1000))],
    ["query_id", "AAE-test"],
    ["user", JSON.stringify({ id: 123456, first_name: "Test", username: "tester" })],
    ...Object.entries(overrides).map(([key, value]) => [key, String(value)]),
  ]);
  const data = [...values.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  const hash = createHmac("sha256", secret).update(data).digest("hex");
  return new URLSearchParams([...values, ["hash", hash]]).toString();
}

test("verifies Telegram-signed initData and returns minimal identity", () => {
  const result = verifyTelegramInitData(signedInitData(), token, { now });
  assert.equal(result.telegramId, "123456");
  assert.equal(result.user.firstName, "Test");
  assert.equal(Object.isFrozen(result), true);
});

test("rejects tampered initData", () => {
  const data = signedInitData().replace("tester", "attacker");
  assert.throws(() => verifyTelegramInitData(data, token, { now }), TelegramAuthError);
});

test("rejects expired initData", () => {
  const data = signedInitData({ auth_date: Math.floor(now / 1000) - 301 });
  assert.throws(() => verifyTelegramInitData(data, token, { now }), TelegramAuthError);
});

test("rejects duplicate authentication parameters", () => {
  const data = `${signedInitData()}&auth_date=${Math.floor(now / 1000)}`;
  assert.throws(() => verifyTelegramInitData(data, token, { now }), TelegramAuthError);
});
