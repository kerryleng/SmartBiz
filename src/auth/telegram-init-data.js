import { createHmac, timingSafeEqual } from "node:crypto";

export class TelegramAuthError extends Error {
  constructor(message = "Invalid Telegram Mini App authentication.") {
    super(message);
    this.name = "TelegramAuthError";
    this.statusCode = 401;
  }
}

export function verifyTelegramInitData(initData, botToken, {
  now = Date.now(),
  maxAgeSeconds = 300,
  futureToleranceSeconds = 30,
} = {}) {
  if (typeof initData !== "string" || !initData || !botToken) {
    throw new TelegramAuthError();
  }

  const params = new URLSearchParams(initData);
  const entries = [...params.entries()];
  const keys = entries.map(([key]) => key);
  if (new Set(keys).size !== keys.length) throw new TelegramAuthError();

  const hashes = params.getAll("hash");
  if (hashes.length !== 1 || !/^[a-f0-9]{64}$/i.test(hashes[0])) {
    throw new TelegramAuthError();
  }

  const authDates = params.getAll("auth_date");
  if (authDates.length !== 1 || !/^\d+$/.test(authDates[0])) {
    throw new TelegramAuthError();
  }

  const authDate = Number(authDates[0]);
  const nowSeconds = Math.floor(now / 1000);
  if (!Number.isSafeInteger(authDate) ||
      authDate > nowSeconds + futureToleranceSeconds ||
      nowSeconds - authDate > maxAgeSeconds) {
    throw new TelegramAuthError("Telegram authentication data has expired.");
  }

  const dataCheckString = entries
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

  const secretKey = createHmac("sha256", "WebAppData")
    .update(botToken)
    .digest();
  const expected = createHmac("sha256", secretKey)
    .update(dataCheckString)
    .digest();

  const supplied = Buffer.from(hashes[0], "hex");
  if (supplied.length !== expected.length ||
      !timingSafeEqual(supplied, expected)) {
    throw new TelegramAuthError();
  }

  let user;
  try {
    user = JSON.parse(params.get("user") || "null");
  } catch {
    throw new TelegramAuthError();
  }

  if (!user || !Number.isSafeInteger(Number(user.id)) ||
      !/^\d+$/.test(String(user.id)) || Number(user.id) <= 0) {
    throw new TelegramAuthError();
  }

  return Object.freeze({
    telegramId: String(user.id),
    authDate,
    user: Object.freeze({
      id: String(user.id),
      firstName: typeof user.first_name === "string" ? user.first_name : null,
      lastName: typeof user.last_name === "string" ? user.last_name : null,
      username: typeof user.username === "string" ? user.username : null,
      languageCode: typeof user.language_code === "string" ? user.language_code : null,
    }),
  });
}
