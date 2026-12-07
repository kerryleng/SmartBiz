import Fastify from "fastify";
import { readFile } from "node:fs/promises";
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { verifyTelegramInitData, TelegramAuthError } from "../auth/telegram-init-data.js";
import { resolveTenantContext, requireTenantRole, TenantAccessError } from "../auth/tenant-context.js";

const idSchema = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/);
const nameSchema = z.string().trim().min(1).max(160);
const moneySchema = z.coerce.number().finite().min(0).max(100000000);
const quantitySchema = z.coerce.number().finite().min(0).max(100000000);
const CRM_RECENCY_DAYS = 30;

const IMAGE_UPLOAD_MAX_BYTES = 8 * 1024 * 1024;
const IMAGE_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"];
const bookingDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const bookingTimeSchema = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/);
const defaultWeeklyAvailability = Object.freeze([
  { weekday: 0, openTime: "09:00", closeTime: "17:00", isClosed: true },
  { weekday: 1, openTime: "09:00", closeTime: "17:00", isClosed: false },
  { weekday: 2, openTime: "09:00", closeTime: "17:00", isClosed: false },
  { weekday: 3, openTime: "09:00", closeTime: "17:00", isClosed: false },
  { weekday: 4, openTime: "09:00", closeTime: "17:00", isClosed: false },
  { weekday: 5, openTime: "09:00", closeTime: "17:00", isClosed: false },
  { weekday: 6, openTime: "09:00", closeTime: "13:00", isClosed: false },
]);
function bookingDateParts(value) {
  if (!bookingDateSchema.safeParse(value).success) return null;
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day, weekday: date.getUTCDay() };
}
function localBookingTimeToUtc(date, time, timeZone = "Asia/Phnom_Penh") {
  const p = bookingDateParts(date);
  if (!p || !bookingTimeSchema.safeParse(time).success) throw new Error("invalid_booking_datetime");
  const [hour, minute] = time.split(":").map(Number);
  const target = Date.UTC(p.year, p.month - 1, p.day, hour, minute);
  let guess = target;
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(guess))
      .filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]));
    guess += target - Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  }
  return new Date(guess);
}
function nextBookingDate(value) {
  const p = bookingDateParts(value);
  if (!p) throw new Error("invalid_booking_date");
  return new Date(Date.UTC(p.year, p.month - 1, p.day + 1)).toISOString().slice(0, 10);
}
async function slotsForService({ prisma, businessId, date, timeZone, durationMinutes }) {
  const parts = bookingDateParts(date);
  if (!parts) return [];
  const saved = await prisma.businessAvailability.findFirst({ where: { businessId, weekday: parts.weekday } });
  const hours = saved || defaultWeeklyAvailability[parts.weekday];
  if (!hours || hours.isClosed) return [];
  const [openHour, openMinute] = hours.openTime.split(":").map(Number);
  const [closeHour, closeMinute] = hours.closeTime.split(":").map(Number);
  const opening = openHour * 60 + openMinute;
  const closing = closeHour * 60 + closeMinute;
  if (closing <= opening || durationMinutes < 5 || durationMinutes > 480) return [];
  const dayStart = localBookingTimeToUtc(date, "00:00", timeZone);
  const dayEnd = localBookingTimeToUtc(nextBookingDate(date), "00:00", timeZone);
  const existing = await prisma.booking.findMany({
    where: {
      businessId, status: { not: "CANCELED" }, startsAt: { lt: dayEnd },
      OR: [{ endsAt: { gt: dayStart } }, { endsAt: null }],
    },
    select: { startsAt: true, endsAt: true }, take: 500,
  });
  const slots = [];
  for (let minute = opening; minute + durationMinutes <= closing; minute += 15) {
    const label = String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");
    const startsAt = localBookingTimeToUtc(date, label, timeZone);
    const endsAt = new Date(startsAt.getTime() + durationMinutes * 60000);
    if (startsAt.getTime() <= Date.now()) continue;
    const isBusy = existing.some((booking) => {
      const existingStart = new Date(booking.startsAt).getTime();
      const existingEnd = booking.endsAt ? new Date(booking.endsAt).getTime() : existingStart + 30 * 60000;
      return startsAt.getTime() < existingEnd && endsAt.getTime() > existingStart;
    });
    if (!isBusy) slots.push(label);
  }
  return slots;
}

const crmSegments = ["ALL", "NEW", "REPEAT", "AT_RISK", "NO_PURCHASE"];

function crmSegment(completedOrderCount, lastPurchaseAt, now = Date.now()) {
  if (!completedOrderCount || !lastPurchaseAt) return "NO_PURCHASE";
  const ageDays = Math.floor((now - new Date(lastPurchaseAt).getTime()) / 86400000);
  if (ageDays >= CRM_RECENCY_DAYS) return "AT_RISK";
  return completedOrderCount >= 2 ? "REPEAT" : "NEW";
}

function groupCustomerPurchases(groups) {
  const byCustomer = new Map();
  for (const group of groups) {
    if (!group.customerId) continue;
    const stats = byCustomer.get(group.customerId) || {
      completedOrderCount: 0,
      lastPurchaseAt: null,
      lifetimeValueByCurrency: {},
    };
    stats.completedOrderCount += group._count?._all ?? 0;
    const latest = group._max?.createdAt ?? null;
    if (latest && (!stats.lastPurchaseAt || new Date(latest) > new Date(stats.lastPurchaseAt))) {
      stats.lastPurchaseAt = latest;
    }
    const currency = group.currency || "USD";
    stats.lifetimeValueByCurrency[currency] =
      (stats.lifetimeValueByCurrency[currency] || 0) + Number(group._sum?.total ?? 0);
    byCustomer.set(group.customerId, stats);
  }
  return byCustomer;
}

function crmPurchaseStats(groups, now = Date.now()) {
  const customers = groupCustomerPurchases(groups);
  const attributedSalesByCurrency = {};
  const summary = {
    purchasingCustomers: customers.size,
    repeatCustomers: 0,
    newCustomers: 0,
    atRiskCustomers: 0,
    attributedSalesByCurrency,
  };
  for (const stats of customers.values()) {
    const segment = crmSegment(stats.completedOrderCount, stats.lastPurchaseAt, now);
    if (segment === "REPEAT") summary.repeatCustomers += 1;
    if (segment === "NEW") summary.newCustomers += 1;
    if (segment === "AT_RISK") summary.atRiskCustomers += 1;
    for (const [currency, amount] of Object.entries(stats.lifetimeValueByCurrency)) {
      attributedSalesByCurrency[currency] = (attributedSalesByCurrency[currency] || 0) + amount;
    }
  }
  return summary;
}
const roles = {
  read: ["OWNER", "ADMIN", "MANAGER", "STAFF"],
  write: ["OWNER", "ADMIN", "MANAGER"],
  admin: ["OWNER", "ADMIN"],
};
const orderStatusTransitions = Object.freeze({
  PENDING: ["CONFIRMED", "CANCELED"],
  CONFIRMED: ["PREPARING", "CANCELED"],
  PREPARING: ["READY", "CANCELED"],
  READY: ["COMPLETED", "CANCELED"],
  COMPLETED: [],
  CANCELED: [],
});
const paymentStatusTransitions = Object.freeze({
  PENDING: ["VERIFYING", "VERIFIED", "FAILED"],
  VERIFYING: ["VERIFIED", "FAILED"],
  VERIFIED: ["REFUNDED"],
  FAILED: ["PENDING"],
  REFUNDED: [],
});
const entitlementsSchema = z.object({
  tier: z.string().trim().min(1).max(40),
  featureFlags: z.array(z.string().trim().min(1).max(80)).max(200),
  limits: z.record(z.string().trim().min(1).max(80), z.union([
    z.number().finite().nonnegative(), z.boolean(), z.string().max(100),
  ])).refine((limits) => Object.keys(limits).length <= 100),
}).strict();

function parse(schema, value) {
  const result = schema.safeParse(value);
  return result.success ? result.data : null;
}

function sendError(reply, status, error, details) {
  return reply.code(status).send({ error, ...(details ? { details } : {}) });
}

function requiredFeatureForRoute(request) {
  const path = request.routeOptions?.url || request.url?.split("?")[0] || "";
  if (/\/retention-automation(?:\/|$)/.test(path)) return "retention_automation";
  if (/\/analytics(?:\/|$)/.test(path)) return "analytics";
  if (/\/marketing(?:\/|$)/.test(path)) return "marketing_campaigns";
  if (/\/loyalty(?:\/|$)/.test(path)) return "loyalty";
  if (/\/crm(?:\/|$)/.test(path)) return "crm";
  return null;
}

function addBillingPeriod(start, interval) {
  const next = new Date(start);
  const day = next.getUTCDate();
  next.setUTCDate(1);
  if (interval === "ANNUAL") next.setUTCFullYear(next.getUTCFullYear() + 1);
  else next.setUTCMonth(next.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(day, lastDay));
  return next;
}

function sameSecret(left, right) {
  if (typeof left !== "string" || typeof right !== "string" || !left || !right) return false;
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function createApiServer({
  prisma,
  botToken,
  getTelegramStatus = () => "starting",
  getTelegramBotUsername = () => null,
  sendTelegramMessage = null,
  trackingBaseUrl = null,
  runRetentionAutomation = null,
  billingAdminToken = null,
  billingPaymentInstructions = null,
  pilotAdminToken = null,
  imageStorage = null,
}) {
  const imageStorageConfig = imageStorage || {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || "",
    apiKey: process.env.CLOUDINARY_API_KEY || "",
    apiSecret: process.env.CLOUDINARY_API_SECRET || "",
  };
  const imageStorageConfigured = () =>
    /^[a-z0-9-]{1,64}$/i.test(imageStorageConfig.cloudName || "")
    && Boolean(imageStorageConfig.apiKey && imageStorageConfig.apiSecret);
  const app = Fastify({ logger: { level: "error" }, bodyLimit: IMAGE_UPLOAD_MAX_BYTES });
  async function createSmartEventOutbox(tx, { businessId, eventKey, eventType, title, body, metadata = null }) {
    if (!tx?.notificationOutbox?.upsert) return;
    await tx.notificationOutbox.upsert({
      where: { businessId_eventKey: { businessId, eventKey } },
      create: { businessId, eventKey, eventType, payload: { title, body, ...(metadata ? { metadata } : {}) } },
      update: {},
    });
  }

  for (const contentType of IMAGE_CONTENT_TYPES) {
    app.addContentTypeParser(contentType, { parseAs: "buffer", bodyLimit: IMAGE_UPLOAD_MAX_BYTES },
      (_request, body, done) => done(null, body));
  }
  let publicTrackingOrigin = null;
  try {
    const parsedTrackingUrl = new URL(trackingBaseUrl);
    if (parsedTrackingUrl.protocol === "https:" && !parsedTrackingUrl.username && !parsedTrackingUrl.password) {
      publicTrackingOrigin = parsedTrackingUrl.origin;
    }
  } catch {
    publicTrackingOrigin = null;
  }

  async function identityFromRequest(request) {
    const authorization = request.headers.authorization || "";
    if (!authorization.startsWith("tma ")) throw new TelegramAuthError();
    return verifyTelegramInitData(authorization.slice(4), botToken);
  }

  function tenantRoute(allowedRoles, handler) {
    return async (request, reply) => {
      let identity;
      try {
        identity = await identityFromRequest(request);
      } catch {
        return sendError(reply, 401, "unauthorized");
      }
      const businessId = parse(idSchema, request.params.businessId);
      if (!businessId) return sendError(reply, 400, "invalid_business_id");
      let context;
      try {
        context = await resolveTenantContext({ prisma, telegramId: identity.telegramId, businessId });
        requireTenantRole(context, allowedRoles);
      } catch (error) {
        if (error instanceof TenantAccessError) return sendError(reply, 403, "business_access_denied");
        request.log.error({ err: error }, "Tenant authorization failed");
        return sendError(reply, 503, "service_unavailable");
      }
      let subscription;
      try {
        subscription = await prisma.subscription.findUnique({
          where: { businessId },
          include: { plan: { select: { id: true, code: true, name: true, entitlements: true } } },
        });
      } catch (error) {
        request.log.error({ err: error }, "Subscription lookup failed");
        return sendError(reply, 503, "service_unavailable");
      }
      const periodExpired = subscription?.currentPeriodEnd
        && new Date(subscription.currentPeriodEnd).getTime() <= Date.now();
      if (!subscription || !["ACTIVE", "TRIALING"].includes(subscription.status) || periodExpired) {
        return sendError(reply, 402, "subscription_inactive", {
          status: periodExpired ? "EXPIRED" : (subscription?.status ?? "MISSING"),
          action: "renew_or_contact_support",
        });
      }
      if (!subscription.plan || !entitlementsSchema.safeParse(subscription.plan.entitlements).success) {
        request.log.error({ businessId }, "Plan or plan entitlements are not configured correctly");
        return sendError(reply, 503, "plan_configuration_error");
      }
      const entitlements = entitlementsSchema.parse(subscription.plan.entitlements);
      context = Object.freeze({ ...context, subscription, entitlements });
      const requiredFeature = requiredFeatureForRoute(request);
      if (requiredFeature && !entitlements.featureFlags.includes(requiredFeature)) {
        return sendError(reply, 402, "feature_not_in_plan", {
          feature: requiredFeature, planCode: subscription.plan.code, action: "upgrade_plan",
        });
      }
      try {
        return await handler({ request, reply, context, identity });
      } catch (error) {
        request.log.error({ err: error }, "Business API request failed");
        if (error?.code === "P2002") return sendError(reply, 409, "duplicate_record");
        if (error?.code === "P2003" || error?.code === "P2025") return sendError(reply, 400, "invalid_reference");
        if (error?.code === "STOCK_NEGATIVE") return sendError(reply, 409, "insufficient_stock");
        if (error?.code === "INVENTORY_NOT_ENABLED") return sendError(reply, 409, "inventory_not_enabled");
        if (error?.code === "P2034") return sendError(reply, 409, "concurrent_update_retry");
        if (error?.code === "PAYMENT_EXCEEDS_BALANCE") return sendError(reply, 409, "payment_exceeds_balance");
        if (error?.code === "PAYMENT_ORDER_CANCELED") return sendError(reply, 409, "payment_order_canceled");
        if (error?.code === "LOYALTY_INSUFFICIENT") return sendError(reply, 409, "insufficient_loyalty_points");
        if (error?.code === "OFFER_NOT_ELIGIBLE") return sendError(reply, 409, "offer_not_eligible");
        if (error?.code === "OFFER_ALREADY_USED") return sendError(reply, 409, "offer_already_reserved_or_redeemed");
        if (error?.code === "OFFER_REDEMPTION_LIMIT") return sendError(reply, 409, "offer_redemption_limit_reached");
        if (error?.code === "OFFER_CURRENCY_MISMATCH") return sendError(reply, 409, "offer_currency_mismatch");
        if (error?.code === "OFFER_INVALID_VALUE") return sendError(reply, 409, "offer_invalid_discount");
        return sendError(reply, 500, "internal_error");
      }
    };
  }

  function billingTenantRoute(allowedRoles, handler) {
    return async (request, reply) => {
      let identity;
      try { identity = await identityFromRequest(request); }
      catch { return sendError(reply, 401, "unauthorized"); }
      const businessId = parse(idSchema, request.params.businessId);
      if (!businessId) return sendError(reply, 400, "invalid_business_id");
      let context;
      try {
        context = await resolveTenantContext({ prisma, telegramId: identity.telegramId, businessId });
        requireTenantRole(context, allowedRoles);
      } catch (error) {
        if (error instanceof TenantAccessError) return sendError(reply, 403, "business_access_denied");
        request.log.error({ err: error }, "Billing tenant authorization failed");
        return sendError(reply, 503, "service_unavailable");
      }
      try { return await handler({ request, reply, context, identity }); }
      catch (error) {
        request.log.error({ err: error }, "Subscription billing request failed");
        if (error?.code === "P2034") return sendError(reply, 409, "concurrent_update_retry");
        return sendError(reply, 500, "billing_request_failed");
      }
    };
  }

  // Public campaign offer landing page. The opaque token is stored only as a hash;
  // clicks are recorded only for an actually sent message and an opted-in customer.
  app.get("/c/:token", async (request, reply) => {
    const token = parse(z.string().regex(/^[A-Za-z0-9_-]{32,64}$/), request.params.token);
    const headers = reply
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
    const unavailable = () => headers.code(404).type("text/html; charset=utf-8").send(
      "<!doctype html><html lang=\"en\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>Offer unavailable</title><body><main><h1>Offer unavailable</h1><p>This offer link is invalid or has expired. Please contact the business for current offers.</p></main></body></html>"
    );
    if (!token) return unavailable();

    const now = new Date();
    const attribution = await prisma.campaignAttribution.findFirst({
      where: {
        tokenHash: createHash("sha256").update(token).digest("hex"),
        tokenExpiresAt: { gt: now },
        sentAt: { not: null },
      },
      select: {
        id: true, businessId: true, clickedAt: true,
        customer: { select: { marketingOptIn: true } },
        campaign: {
          select: {
            name: true, message: true, promotionText: true,
            offerType: true, discountValue: true, maxDiscount: true, maxRedemptions: true, offerValidUntil: true,
            business: { select: { name: true, currency: true } },
          },
        },
      },
    });
    if (!attribution || !attribution.customer.marketingOptIn) return unavailable();

    if (!attribution.clickedAt) {
      const firstClick = await prisma.campaignAttribution.updateMany({
        where: {
          id: attribution.id, businessId: attribution.businessId,
          tokenExpiresAt: { gt: now }, sentAt: { not: null }, clickedAt: null,
        },
        data: {
          clickedAt: now,
          attributionExpiresAt: new Date(now.getTime() + 7 * 86400000),
          clickCount: { increment: 1 },
        },
      });
      if (firstClick.count === 0) {
        await prisma.campaignAttribution.updateMany({
          where: {
            id: attribution.id, businessId: attribution.businessId,
            tokenExpiresAt: { gt: now }, sentAt: { not: null }, clickedAt: { not: null },
          },
          data: { clickCount: { increment: 1 } },
        });
      }
    } else {
      await prisma.campaignAttribution.updateMany({
        where: {
          id: attribution.id, businessId: attribution.businessId,
          tokenExpiresAt: { gt: now }, sentAt: { not: null }, clickedAt: { not: null },
        },
        data: { clickCount: { increment: 1 } },
      });
    }

    const businessName = escapeHtml(attribution.campaign.business.name);
    const campaignName = escapeHtml(attribution.campaign.name);
    const message = escapeHtml(attribution.campaign.message).replace(/\n/g, "<br>");
    const campaignOffer = attribution.campaign.offerType === "PERCENT"
      ? `${Number(attribution.campaign.discountValue)}% off${attribution.campaign.maxDiscount ? ` · maximum ${escapeHtml(attribution.campaign.business.currency)} ${Number(attribution.campaign.maxDiscount).toFixed(2)}` : ""}`
      : attribution.campaign.offerType === "FIXED"
        ? `${escapeHtml(attribution.campaign.business.currency)} ${Number(attribution.campaign.discountValue).toFixed(2)} off`
        : "";
    const offerTerms = [
      attribution.campaign.promotionText,
      campaignOffer,
      attribution.campaign.maxRedemptions ? `Limited to ${attribution.campaign.maxRedemptions} redemptions` : "",
      attribution.campaign.offerValidUntil
        ? `Valid until ${new Date(attribution.campaign.offerValidUntil).toLocaleDateString()}`
        : "",
    ].filter(Boolean);
    const promotion = offerTerms.length
      ? `<section class="offer"><strong>Offer terms</strong><p>${offerTerms.map(escapeHtml).join("<br>")}</p></section>`
      : "";
    return headers.code(200).type("text/html; charset=utf-8").send(
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${campaignName} · ${businessName}</title><style>
      *{box-sizing:border-box}body{margin:0;padding:24px 16px;background:#f3f5f8;color:#1f2937;font:16px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif}
      main{max-width:520px;margin:7vh auto;padding:28px;background:#fff;border-radius:18px;box-shadow:0 8px 32px #17202a12}
      .brand{font-size:12px;letter-spacing:.15em;font-weight:800;color:#2563eb}h1{font-size:25px;line-height:1.2;margin:12px 0 4px}
      .business{color:#64748b;margin:0 0 22px}.message{margin:20px 0}.offer{padding:16px;background:#eff6ff;border-radius:12px}
      .offer p{margin:6px 0 0;font-weight:650}.note{font-size:13px;color:#64748b;margin-top:24px;padding-top:16px;border-top:1px solid #e2e8f0}
      </style></head><body><main><div class="brand">SMARTBIZ OFFER</div><h1>${campaignName}</h1><p class="business">${businessName}</p><div class="message">${message}</div>${promotion}<p class="note">Show this offer to the business when placing your order. Any discount or reward is subject to the business's terms and is not automatically applied at checkout.</p></main></body></html>`
    );
  });

  // Public customer membership registration. Phone ownership must be proven by SMS OTP.
  // Store membership joins use Telegram identity; no phone number, OTP, or password is collected.
  app.get("/join/:slug", async (request, reply) => {
    const slug = parse(z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), request.params.slug);
    if (!slug) return reply.code(404).type("text/plain; charset=utf-8").send("Store not found");

    const business = await prisma.business.findFirst({
      where: { slug, isActive: true },
      select: { id: true },
    });
    if (!business) return reply.code(404).type("text/plain; charset=utf-8").send("Store not found");

    const botUsername = String(getTelegramBotUsername() || "");
    if (!/^[A-Za-z0-9_]{5,32}$/.test(botUsername)) {
      return reply
        .header("Cache-Control", "no-store")
        .header("Referrer-Policy", "no-referrer")
        .code(503)
        .type("text/plain; charset=utf-8")
        .send("Telegram membership is temporarily unavailable. Please try again shortly.");
    }

    const token = randomBytes(24).toString("base64url");
    const now = new Date();
    await prisma.customerTelegramJoin.create({
      data: {
        businessId: business.id,
        tokenHash: createHash("sha256").update(token).digest("hex"),
        expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
      },
    });

    const telegramUrl = new URL("https://t.me/" + botUsername);
    telegramUrl.searchParams.set("start", "join_" + token);
    return reply
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Content-Type-Options", "nosniff")
      .redirect(telegramUrl.toString(), 302);
  });

  app.get("/m/:token", async (request, reply) => {
    const token = parse(z.string().regex(/^[A-Za-z0-9_-]{43}$/), request.params.token);
    const headers = reply
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Content-Type-Options", "nosniff")
      .header("X-Frame-Options", "DENY")
      .header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; img-src https://api.qrserver.com data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
    const unavailable = () => headers.code(404).type("text/html; charset=utf-8").send(
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Membership card unavailable</title><body><main><h1>Membership card unavailable</h1><p>Return to your store and tap Join with Telegram to retrieve your card again.</p></main></body></html>'
    );
    if (!token) return unavailable();
    const membership = await prisma.membershipCard.findFirst({
      where: { qrTokenHash: createHash("sha256").update(token).digest("hex"), status: "ACTIVE" },
      select: {
        memberNumber: true,
        createdAt: true,
        business: { select: { name: true } },
        customer: {
          select: {
            displayName: true,
            firstName: true,
            loyaltyAccount: { select: { balance: true } },
          },
        },
      },
    });
    if (!membership) return unavailable();

    const storeName = escapeHtml(membership.business.name);
    const memberName = escapeHtml(membership.customer.displayName || membership.customer.firstName || "Member");
    const memberNumber = escapeHtml(membership.memberNumber);
    const pointsBalance = Math.max(0, Number(membership.customer.loyaltyAccount?.balance || 0));
    const qrPayload = encodeURIComponent("SMARTBIZ|MEMBER|" + membership.memberNumber);
    const qrUrl = "https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=12&format=png&data=" + qrPayload;
    const joinedDate = new Date(membership.createdAt).toLocaleDateString();
    const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<meta name="robots" content="noindex,nofollow"><meta name="theme-color" content="#14233b">' +
      '<title>Membership card · ' + storeName + '</title><style>' +
      "*{box-sizing:border-box}body{margin:0;min-height:100vh;padding:26px 16px;background:#f2f5f9;color:#16243a;font:16px/1.5 system-ui,-apple-system,'Segoe UI',sans-serif}" +
      ".wrap{width:min(100%,430px);margin:5vh auto}.brand{text-align:center;font-size:11px;font-weight:850;letter-spacing:.18em;color:#2878d0;margin-bottom:14px}" +
      ".card{padding:25px;border-radius:22px;background:linear-gradient(145deg,#152943,#254b71);color:#fff;box-shadow:0 16px 42px #14243b30}" +
      ".store{font-size:12px;opacity:.8}.name{font-size:25px;font-weight:800;line-height:1.15;margin:15px 0 5px;overflow-wrap:anywhere}" +
      ".member{font-size:13px;letter-spacing:.1em;opacity:.9}.balance{display:flex;justify-content:space-between;align-items:end;margin-top:24px;padding-top:17px;border-top:1px solid #ffffff3b}" +
      ".balance strong{font-size:30px}.balance span{font-size:12px;opacity:.8}.qr{margin:18px 0;padding:18px;background:#fff;border-radius:16px;text-align:center}" +
      ".qr img{display:block;width:210px;max-width:100%;height:auto;margin:auto}.qr p{margin:8px 0 0;color:#475569;font-size:11px}" +
      ".foot{text-align:center;color:#64748b;font-size:12px;margin-top:16px}.joined{margin-top:10px;font-size:11px;opacity:.75;text-align:right}" +
      "@media print{body{background:#fff;padding:0}.wrap{margin:0 auto}.foot{display:none}.card{box-shadow:none;print-color-adjust:exact;-webkit-print-color-adjust:exact}}" +
      "</style></head><body><main class=\"wrap\"><div class=\"brand\">SMARTBIZ DIGITAL MEMBERSHIP</div>" +
      '<section class="card"><div class="store">' + storeName + '</div><div class="name">' + memberName + '</div>' +
      '<div class="member">MEMBER NO. ' + memberNumber + '</div><div class="balance"><div><strong>' + pointsBalance.toLocaleString("en-US") +
      '</strong><br><span>LOYALTY POINTS</span></div><div style="text-align:right"><span>MEMBER</span></div></div>' +
      '<div class="joined">Member since ' + escapeHtml(joinedDate) + '</div></section>' +
      '<section class="qr"><img src="' + escapeHtml(qrUrl) + '" alt="Membership QR code"><p>Show this code to the store team when collecting or using rewards.</p></section>' +
      '<p class="foot">Keep this card link private. The QR contains your membership number, not a payment code.</p></main></body></html>';
    return headers.code(200).type("text/html; charset=utf-8").send(html);
  });

  // Public seller checkout creates a pending order from server-priced active products.
  const publicCheckoutAttempts = new Map();
  app.post("/api/v1/public/stores/:slug/orders", async (request, reply) => {
    const slug = parse(z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), request.params.slug);
    const body = parse(z.object({
      checkoutToken: z.string().uuid(),
      customerName: z.string().trim().min(2).max(160),
      customerPhone: z.string().trim().regex(/^\+?[0-9 ()-]{7,24}$/),
      customerEmail: z.string().trim().email().max(254).optional(),
      customerNote: z.string().trim().max(1000).optional(),
      items: z.array(z.object({ productId: idSchema, quantity: z.coerce.number().int().min(1).max(99) }).strict()).min(1).max(50),
    }).strict(), request.body);
    if (!slug || !body) return sendError(reply, 400, "invalid_checkout_request");

    const now = Date.now();
    const ip = request.ip || "unknown";
    const attempts = (publicCheckoutAttempts.get(ip) || []).filter((time) => now - time < 10 * 60 * 1000);
    if (attempts.length >= 10) return sendError(reply, 429, "checkout_rate_limited");
    attempts.push(now);
    publicCheckoutAttempts.set(ip, attempts);
    if (publicCheckoutAttempts.size > 5000) {
      for (const [key, values] of publicCheckoutAttempts) {
        if (!values.length || now - values[values.length - 1] >= 10 * 60 * 1000) publicCheckoutAttempts.delete(key);
      }
    }

    const business = await prisma.business.findFirst({
      where: { slug, isActive: true, type: { in: ["ONLINE_SELLER", "RESTAURANT"] } },
      select: { id: true, currency: true, type: true },
    });
    if (!business) return sendError(reply, 404, "store_not_found");

    const phone = body.customerPhone.replace(/[ ()-]/g, "");
    const quantities = new Map();
    for (const item of body.items) quantities.set(item.productId, (quantities.get(item.productId) || 0) + item.quantity);
    if ([...quantities.values()].some((quantity) => quantity > 99)) return sendError(reply, 400, "invalid_checkout_quantity");

    try {
      let duplicate = false;
      const order = await prisma.$transaction(async (tx) => {
        const existing = await tx.order.findFirst({
          where: { businessId: business.id, publicCheckoutToken: body.checkoutToken },
          include: { items: true },
        });
        if (existing) { duplicate = true; return existing; }

        const productIds = [...quantities.keys()];
        const products = await tx.product.findMany({
          where: { businessId: business.id, id: { in: productIds }, status: "ACTIVE" },
        });
        if (products.length !== productIds.length) {
          throw Object.assign(new Error("One or more products are no longer available."), { code: "CHECKOUT_PRODUCT_UNAVAILABLE" });
        }
        const byId = new Map(products.map((product) => [product.id, product]));
        const items = productIds.map((productId) => {
          const product = byId.get(productId);
          const quantity = quantities.get(productId);
          const unitPrice = Number(product.price);
          if (!Number.isFinite(unitPrice) || unitPrice < 0) {
            throw Object.assign(new Error("A product has an invalid price."), { code: "CHECKOUT_INVALID_PRICE" });
          }
          return { productId: product.id, productName: product.name, quantity: quantity.toFixed(3),
            unitPrice: unitPrice.toFixed(2), lineTotal: (unitPrice * quantity).toFixed(2) };
        });
        const subtotal = Math.round((items.reduce((sum, item) => sum + Number(item.lineTotal), 0) + Number.EPSILON) * 100) / 100;
        let customer = await tx.customer.findFirst({
          where: { businessId: business.id, phone }, select: { id: true },
        });
        if (!customer) customer = await tx.customer.create({
          data: { businessId: business.id, displayName: body.customerName, phone, email: body.customerEmail || null },
          select: { id: true },
        });
        const orderNumber = `SB-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 5).toUpperCase()}`;
        const created = await tx.order.create({
          data: {
            business: { connect: { id: business.id } },
            customer: { connect: { businessId_id: { businessId: business.id, id: customer.id } } },
            publicCheckoutToken: body.checkoutToken,
            orderNumber, currency: business.currency || "USD",
            subtotal: subtotal.toFixed(2), discount: "0.00", total: subtotal.toFixed(2),
            customerNote: body.customerNote || null,
            items: { create: items.map((item) => ({
              productName: item.productName, quantity: item.quantity, unitPrice: item.unitPrice, lineTotal: item.lineTotal,
              product: { connect: { businessId_id: { businessId: business.id, id: item.productId } } },
            })) },
          },
          include: { items: true },
        });
        await createSmartEventOutbox(tx, {
          businessId: business.id, eventKey: "order:" + created.id + ":created",
          eventType: "ORDER_CREATED", title: "New storefront order received",
          body: created.orderNumber + " · " + created.currency + " " + Number(created.total).toFixed(2),
          metadata: { orderId: created.id, source: "PUBLIC_STOREFRONT", businessType: business.type },
        });
        return created;
      }, { isolationLevel: "Serializable" });
      return reply.code(duplicate ? 200 : 201).send({
        order: { id: order.id, orderNumber: order.orderNumber, status: order.status,
          subtotal: order.subtotal, total: order.total, currency: order.currency,
          items: (order.items || []).map((item) => ({ productName: item.productName, quantity: item.quantity,
            unitPrice: item.unitPrice, lineTotal: item.lineTotal })) },
        duplicate,
        message: "Your order request has been received. The seller will contact you to confirm availability and payment.",
      });
    } catch (error) {
      if (error?.code === "CHECKOUT_PRODUCT_UNAVAILABLE") return sendError(reply, 409, "product_unavailable");
      if (error?.code === "CHECKOUT_INVALID_PRICE") return sendError(reply, 409, "product_price_unavailable");
      if (error?.code === "P2002") {
        const existing = await prisma.order.findFirst({
          where: { businessId: business.id, publicCheckoutToken: body.checkoutToken }, include: { items: true },
        });
        if (existing) return reply.code(200).send({
          order: { id: existing.id, orderNumber: existing.orderNumber, status: existing.status,
            subtotal: existing.subtotal, total: existing.total, currency: existing.currency,
            items: (existing.items || []).map((item) => ({ productName: item.productName, quantity: item.quantity,
              unitPrice: item.unitPrice, lineTotal: item.lineTotal })) },
          duplicate: true, message: "Your order request has already been received.",
        });
      }
      if (error?.code === "P2034") return sendError(reply, 409, "checkout_conflict_retry");
      request.log.error({ err: error }, "Public storefront checkout failed");
      return sendError(reply, 503, "checkout_unavailable");
    }
  });

  // Public storefront presentation changes by business type while using the same tenant-safe catalog.
  app.get("/s/:slug", async (request, reply) => {
    const slug = parse(z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), request.params.slug);
    const scriptNonce = Buffer.from(randomUUID()).toString("base64");
    const headers = reply
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Content-Type-Options", "nosniff")
      .header("Content-Security-Policy", `default-src 'none'; script-src 'nonce-${scriptNonce}'; style-src 'unsafe-inline'; img-src https: data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
    const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (character) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
    })[character]);
    const notFound = () => headers.code(404).type("text/html; charset=utf-8").send(
      '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Store not found</title><body><main><h1>Store not found</h1><p>This store link may be incorrect or the store is unavailable.</p></main></body></html>'
    );
    if (!slug) return notFound();

    const business = await prisma.business.findFirst({
      where: { slug, isActive: true },
      select: {
        name: true, logoUrl: true, type: true, phone: true, address: true, currency: true,
        products: {
          where: { status: "ACTIVE" },
          orderBy: [{ category: { sortOrder: "asc" } }, { createdAt: "desc" }],
          select: {
            id: true, name: true, description: true, price: true, imageUrl: true, durationMinutes: true,
            category: { select: { id: true, name: true, sortOrder: true } },
          },
        },
      },
    });
    if (!business) return notFound();

    const type = business.type || "OTHER";
    const supportsOrdering = ["ONLINE_SELLER", "RESTAURANT"].includes(type);
    const presentation = {
      RESTAURANT: {
        eyebrow: "FRESHLY PREPARED",
        title: "Our Menu",
        intro: "Explore our menu and discover something you'll love.",
        catalogLabel: "Menu",
        categoryLabel: "Browse menu",
        contactLabel: "Call to order",
        cardMode: "menu",
        emptyTitle: "Our menu is being prepared",
        emptyText: "Please contact us for today's menu and availability.",
      },
      ONLINE_SELLER: {
        eyebrow: "OFFICIAL ONLINE STORE",
        title: "Shop our products",
        intro: "Discover our collection and find something you'll love.",
        catalogLabel: "Products",
        categoryLabel: "Shop by category",
        contactLabel: "Contact seller",
        cardMode: "product",
        emptyTitle: "Our collection is coming soon",
        emptyText: "Please contact the seller for current products and availability.",
      },
      CLINIC: {
        eyebrow: "CARE & WELLNESS", title: "Our Services",
        intro: "Choose a service and request an appointment at a convenient time.",
        catalogLabel: "Services", categoryLabel: "Browse services", contactLabel: "Call to book",
        cardMode: "service", emptyTitle: "Our services are being updated",
        emptyText: "Please contact our team to discuss your appointment.",
      },
      SERVICE: {
        eyebrow: "BOOK A SERVICE", title: "Our Services",
        intro: "Choose a service and a time that works for you.",
        catalogLabel: "Services", categoryLabel: "Browse services", contactLabel: "Contact us",
        cardMode: "service", emptyTitle: "Our services are being updated",
        emptyText: "Please contact us for current services and availability.",
      },
      OTHER: {
        eyebrow: "BUSINESS CATALOG",
        title: "Explore our offerings",
        intro: "Discover the products and services available from our business.",
        catalogLabel: "Catalog",
        categoryLabel: "Browse categories",
        contactLabel: "Contact business",
        cardMode: "product",
        emptyTitle: "Our catalog is being prepared",
        emptyText: "Please contact us for current products and services.",
      },
    }[type] || {
      eyebrow: "BUSINESS CATALOG",
      title: "Explore our offerings",
      intro: "Discover the products and services available from our business.",
      catalogLabel: "Catalog",
      categoryLabel: "Browse categories",
      contactLabel: "Contact business",
      cardMode: "product",
      emptyTitle: "Our catalog is being prepared",
      emptyText: "Please contact us for current products and services.",
    };

    const businessName = escapeHtml(business.name);
    const typeLabel = escapeHtml(String(type).replaceAll("_", " ").toLowerCase());
    const safePhone = String(business.phone || "").replace(/[^0-9+]/g, "").slice(0, 24);
    const phoneLink = safePhone
      ? '<a class="button ' + (type === "RESTAURANT" ? "button-outline" : "button-primary") + '" href="tel:' + escapeHtml(safePhone) + '">' + escapeHtml(presentation.contactLabel) + '</a>'
      : "";
    const joinLink = '<a class="button button-outline" href="/join/' + encodeURIComponent(slug) + '">Join with Telegram</a>';
    const address = business.address
      ? '<span class="detail-item"><span class="detail-icon">⌖</span>' + escapeHtml(business.address) + '</span>'
      : "";

    const groups = new Map();
    for (const product of business.products || []) {
      const key = product.category?.id || (product.category?.name ? "name:" + product.category.name : "__uncategorized__");
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(product);
    }
    const categoryAnchor = (key) => "category-" + String(key).toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 64);
    const categoryInfo = [...groups.entries()].map(([key, items]) => ({
      key,
      title: items[0].category?.name || (key === "__uncategorized__" ? "More items" : "Other"),
      anchor: categoryAnchor(key),
      items,
    }));
    const categoryNav = categoryInfo.length
      ? '<nav class="category-nav" aria-label="' + escapeHtml(presentation.categoryLabel) + '"><span class="category-nav-label">' +
        escapeHtml(presentation.categoryLabel) + '</span>' +
        categoryInfo.map((group) => '<a href="#' + escapeHtml(group.anchor) + '">' + escapeHtml(group.title) + '</a>').join("") +
        '</nav>'
      : "";

    const productCards = (items) => items.map((product) => {
      let imageUrl = null;
      try {
        const parsed = new URL(product.imageUrl);
        if (parsed.protocol === "https:") imageUrl = parsed.toString();
      } catch {}
      const image = imageUrl
        ? '<img src="' + escapeHtml(imageUrl) + '" alt="' + escapeHtml(product.name) + '" loading="lazy">'
        : '<div class="photo-placeholder" aria-label="Product photo not available"><span>' + escapeHtml(String(product.name || "Item").trim().slice(0, 1).toUpperCase()) + '</span></div>';
      const description = product.description
        ? '<p class="item-description">' + escapeHtml(product.description) + '</p>'
        : "";
      const price = escapeHtml(business.currency || "USD") + " " +
        Number(product.price || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      const name = escapeHtml(product.name);
      const searchable = escapeHtml([product.name, product.description || "", product.category?.name || ""].join(" ").toLowerCase());
      const addToCart = supportsOrdering
        ? '<button class="add-to-cart" type="button" data-add-to-cart data-product-id="' + escapeHtml(product.id) +
          '" data-product-name="' + name + '" data-product-price="' + Number(product.price || 0).toFixed(2) + '">' + (type === "RESTAURANT" ? "Add to order" : "Add to cart") + '</button>'
        : "";
      return '<article class="catalog-card ' + presentation.cardMode + '-card" data-store-item data-search="' + searchable + '">' +
        '<div class="catalog-photo">' + image + '</div>' +
        '<div class="catalog-copy"><h4>' + name + '</h4>' + description +
        '<strong class="item-price">' + price + '</strong>' + addToCart + '</div></article>';
    }).join("");

    const categorySections = categoryInfo.map((group) => {
      return '<section class="category-section" id="' + escapeHtml(group.anchor) + '">' +
        '<div class="section-heading"><div><span class="section-kicker">' + escapeHtml(presentation.catalogLabel) + '</span>' +
        '<h3>' + escapeHtml(group.title) + '</h3></div><span class="item-count">' + group.items.length + ' ' +
        (group.items.length === 1 ? "item" : "items") + '</span></div>' +
        '<div class="catalog-grid ' + presentation.cardMode + '-grid">' + productCards(group.items) + '</div></section>';
    }).join("");

    const catalogContent = categoryInfo.length
      ? categorySections
      : '<div class="empty-state"><div class="empty-icon">✦</div><h3>' + escapeHtml(presentation.emptyTitle) + '</h3><p>' +
        escapeHtml(presentation.emptyText) + '</p>' + (phoneLink ? '<div class="empty-action">' + phoneLink + '</div>' : '') + '</div>';

    const supportsBooking = ["SERVICE", "CLINIC"].includes(type);
    const serviceOptions = (business.products || []).map((product) =>
      '<option value="' + escapeHtml(product.id) + '">' + escapeHtml(product.name) + ' · ' +
      (product.durationMinutes || 30) + ' min</option>'
    ).join("");
    const bookingSection = supportsBooking
      ? '<section class="booking-panel" id="booking"><div class="booking-inner"><span class="catalog-kicker">APPOINTMENT REQUEST</span><h2>Book an appointment</h2>' +
        '<p>Select a service, date and available time. Your request will be sent to the business for confirmation.</p>' +
        (serviceOptions
          ? '<form id="store-booking-form"><label for="booking-service">Service</label><select id="booking-service" required><option value="">Choose a service</option>' + serviceOptions + '</select>' +
            '<label for="booking-date">Date</label><input id="booking-date" type="date" required>' +
            '<button id="booking-find" class="button button-primary" type="button">Find available times</button>' +
            '<label for="booking-time">Available time</label><select id="booking-time" required disabled><option value="">Choose a date first</option></select>' +
            '<label for="booking-name">Your name</label><input id="booking-name" type="text" maxlength="160" required>' +
            '<label for="booking-phone">Phone number</label><input id="booking-phone" type="tel" maxlength="24" required placeholder="+855...">' +
            '<label for="booking-note">Note (optional)</label><textarea id="booking-note" rows="3" maxlength="1000"></textarea>' +
            '<button id="booking-submit" class="button button-primary" type="submit" disabled>Request appointment</button><p id="booking-result" role="status" aria-live="polite"></p></form>'
          : '<p class="booking-empty">Online booking will be available once the business adds active services.</p>') +
        '</div></section>'
      : "";
    const storefrontSearchScript = supportsOrdering
      ? '<script nonce="' + scriptNonce + '">(()=>{' +
        'const input=document.getElementById("store-search"),count=document.getElementById("store-result-count"),cartPanel=document.getElementById("cart-panel"),cartDock=document.getElementById("cart-dock"),cartItems=document.getElementById("cart-items"),cartTotal=document.getElementById("cart-total"),cartSummary=document.getElementById("cart-summary"),checkoutForm=document.getElementById("store-checkout-form"),checkoutResult=document.getElementById("checkout-result"),checkoutButton=document.getElementById("checkout-submit");' +
        'const cards=[...document.querySelectorAll("[data-store-item]")],sections=[...document.querySelectorAll(".category-section")],cart=new Map();let checkoutToken=crypto.randomUUID();const currency=' + JSON.stringify(business.currency || "USD") + ';' +
        'const money=value=>new Intl.NumberFormat("en-US",{minimumFractionDigits:2,maximumFractionDigits:2}).format(value);' +
        'function filter(){const q=(input?.value||"").trim().toLocaleLowerCase();let visible=0;cards.forEach(card=>{const searchable=card.dataset.search||card.textContent;const show=!q||searchable.toLocaleLowerCase().includes(q);card.hidden=!show;if(show)visible++;});sections.forEach(section=>{section.hidden=!section.querySelector("[data-store-item]:not([hidden])");});if(count)count.textContent=visible+" products shown";}' +
        'function renderCart(){cartItems.replaceChildren();let total=0,units=0;for(const [id,item] of cart){total+=item.price*item.quantity;units+=item.quantity;const row=document.createElement("div");row.className="cart-line";const info=document.createElement("div");const title=document.createElement("strong");title.textContent=item.name;const detail=document.createElement("span");detail.textContent=money(item.price)+" × "+item.quantity;info.append(title,detail);const controls=document.createElement("div");controls.className="cart-controls";const minus=document.createElement("button");minus.type="button";minus.textContent="−";minus.setAttribute("aria-label","Remove one "+item.name);minus.addEventListener("click",()=>changeQuantity(id,-1));const qty=document.createElement("span");qty.textContent=String(item.quantity);const plus=document.createElement("button");plus.type="button";plus.textContent="+";plus.setAttribute("aria-label","Add one "+item.name);plus.addEventListener("click",()=>changeQuantity(id,1));controls.append(minus,qty,plus);row.append(info,controls);cartItems.append(row);}cartTotal.textContent=money(total);cartSummary.textContent=units+" item"+(units===1?"":"s")+" · "+money(total)+" "+currency;cartDock.hidden=units===0;cartPanel.hidden=units===0&&!checkoutResult.textContent;}' +
        'function changeQuantity(id,delta){const item=cart.get(id);if(!item)return;item.quantity+=delta;if(item.quantity<=0)cart.delete(id);else item.quantity=Math.min(99,item.quantity);checkoutResult.textContent="";checkoutButton.disabled=false;renderCart();}' +
        'document.querySelectorAll("[data-add-to-cart]").forEach(button=>button.addEventListener("click",()=>{const id=button.dataset.productId,existing=cart.get(id);if(existing)existing.quantity=Math.min(99,existing.quantity+1);else cart.set(id,{name:button.dataset.productName,price:Number(button.dataset.productPrice),quantity:1});checkoutResult.textContent="";checkoutButton.disabled=false;renderCart();cartPanel.hidden=false;cartPanel.scrollIntoView({behavior:"smooth",block:"start"});}));' +
        'document.getElementById("cart-open").addEventListener("click",()=>{cartPanel.hidden=false;cartPanel.scrollIntoView({behavior:"smooth",block:"start"});});' +
        'document.getElementById("cart-close").addEventListener("click",()=>{cartPanel.hidden=true;});' +
        'checkoutForm.addEventListener("submit",async event=>{event.preventDefault();if(!cart.size)return;checkoutButton.disabled=true;checkoutResult.textContent="Submitting your order…";const values=new FormData(checkoutForm);const fulfillment=String(values.get("fulfillment")||"");const noteParts=[];if(fulfillment)noteParts.push("Fulfillment: "+fulfillment);const customerNote=String(values.get("customerNote")||"").trim().slice(0,950);if(customerNote)noteParts.push(customerNote);' +
        'try{const response=await fetch("/api/v1/public/stores/' + encodeURIComponent(slug) + '/orders",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({checkoutToken,customerName:String(values.get("customerName")||"").trim(),customerPhone:String(values.get("customerPhone")||"").trim(),customerEmail:String(values.get("customerEmail")||"").trim()||undefined,customerNote:noteParts.join(" · ")||undefined,items:[...cart.entries()].map(([productId,item])=>({productId,quantity:item.quantity}))})});const data=await response.json();if(!response.ok)throw new Error(data.error==="product_unavailable"?"One or more products are no longer available. Please refresh your cart.":data.error==="checkout_conflict_retry"?"Please submit your order again.":data.error||"Checkout is temporarily unavailable.");' +
        'checkoutResult.textContent="Order "+data.order.orderNumber+" received. "+' + JSON.stringify(orderSuccessMessage) + ';cart.clear();checkoutToken=crypto.randomUUID();checkoutForm.reset();renderCart();checkoutButton.disabled=true;' +
        '}catch(error){checkoutResult.textContent=error.message;checkoutButton.disabled=false;}});' +
        'input?.addEventListener("input",filter);filter();renderCart();})();</script>'
      : "";
    const bookingScript = supportsBooking && serviceOptions
      ? '<script nonce="' + scriptNonce + '">(()=>{const form=document.getElementById("store-booking-form");if(!form)return;' +
        'const service=document.getElementById("booking-service"),date=document.getElementById("booking-date"),time=document.getElementById("booking-time"),find=document.getElementById("booking-find"),submit=document.getElementById("booking-submit"),result=document.getElementById("booking-result");' +
        'const base="/api/v1/public/stores/' + encodeURIComponent(slug) + '";' +
        'const today=new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10);date.min=today;date.value=today;' +
        'async function loadSlots(){time.disabled=true;submit.disabled=true;time.replaceChildren(new Option("Checking…",""));result.textContent="";' +
        'if(!service.value||!date.value){result.textContent="Choose a service and date.";return;}' +
        'try{const r=await fetch(base+"/availability?serviceId="+encodeURIComponent(service.value)+"&date="+encodeURIComponent(date.value));const d=await r.json();if(!r.ok)throw new Error(d.error||"Availability unavailable");' +
        'time.replaceChildren(new Option(d.slots.length?"Choose a time":"No available times",""));d.slots.forEach(v=>time.add(new Option(v,v)));time.disabled=!d.slots.length;result.textContent=d.slots.length?d.slots.length+" available times.":"Choose another date.";}' +
        'catch(e){time.replaceChildren(new Option("Availability unavailable",""));result.textContent=e.message;}}' +
        'find.addEventListener("click",loadSlots);service.addEventListener("change",loadSlots);date.addEventListener("change",loadSlots);time.addEventListener("change",()=>submit.disabled=!time.value);' +
        'form.addEventListener("submit",async e=>{e.preventDefault();submit.disabled=true;result.textContent="Submitting request…";' +
        'try{const r=await fetch(base+"/bookings",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({serviceId:service.value,date:date.value,time:time.value,customerName:document.getElementById("booking-name").value.trim(),customerPhone:document.getElementById("booking-phone").value.trim(),customerNote:document.getElementById("booking-note").value.trim()})});' +
        'const d=await r.json();if(!r.ok)throw new Error(d.error==="booking_slot_unavailable"?"This time was just taken. Please choose another.":d.error||"Could not submit request.");' +
        'result.textContent="Request received · "+d.booking.reference+". The business will confirm your appointment.";form.reset();date.value=today;time.replaceChildren(new Option("Choose a date first",""));time.disabled=true;' +
        '}catch(e){result.textContent=e.message;submit.disabled=false;}});})();</script>'
      : "";
    const bookingCta = supportsBooking ? '<a class="button button-outline" href="#booking">Book appointment</a>' : "";
    const restaurantOrderCta = type === "RESTAURANT" ? '<a class="button button-primary" href="#catalog">Order online</a>' : "";


    const firstLetter = escapeHtml(String(business.name || "S").trim().slice(0, 1).toUpperCase() || "S");
    let storeLogoUrl = null;
    try {
      const parsedLogo = new URL(business.logoUrl);
      if (parsedLogo.protocol === "https:" && parsedLogo.hostname === "res.cloudinary.com") {
        storeLogoUrl = parsedLogo.toString();
      }
    } catch {}
    const storeAvatarContent = storeLogoUrl
      ? '<img src="' + escapeHtml(storeLogoUrl) + '" alt="" loading="eager">'
      : firstLetter;
    const html = '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
      '<meta name="theme-color" content="#14243b"><meta name="robots" content="index,follow">' +
      '<meta name="description" content="' + escapeHtml(presentation.intro + " " + business.name) + '">' +
      '<meta property="og:title" content="' + businessName + ' · SmartBiz">' +
      '<meta property="og:description" content="' + escapeHtml(presentation.intro) + '">' +
      '<title>' + businessName + ' · ' + escapeHtml(presentation.catalogLabel) + '</title>' +
      '<style>' +
      '*{box-sizing:border-box}html{scroll-behavior:smooth;scroll-padding-top:88px}body{margin:0;background:#f5f6f8;color:#182435;font:15px/1.55 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}' +
      'a{color:inherit}.page-shell{width:min(100% - 32px,1080px);margin:0 auto;padding:18px 0 42px}.topbar{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:5px 0 16px}.wordmark{font-size:12px;font-weight:900;letter-spacing:.16em;color:#536276}.topbar-tag{font-size:11px;color:#8390a0}' +
      '.store-hero{position:relative;overflow:hidden;border-radius:25px;padding:clamp(24px,5vw,48px);background:radial-gradient(circle at 85% 18%,#516d8b 0,transparent 36%),linear-gradient(125deg,#14243b,#263e59 62%,#405a74);color:#fff;box-shadow:0 20px 50px rgba(25,42,64,.13)}.store-hero:after{content:"";position:absolute;width:270px;height:270px;border:1px solid rgba(255,255,255,.12);border-radius:50%;right:-88px;bottom:-164px;box-shadow:0 0 0 28px rgba(255,255,255,.025),0 0 0 56px rgba(255,255,255,.018)}.hero-inner{position:relative;z-index:1;max-width:720px}.eyebrow{font-size:10px;letter-spacing:.19em;font-weight:850;color:#c7d5e4}.identity-row{display:flex;align-items:center;gap:15px;margin:18px 0}.store-avatar{width:58px;height:58px;flex:0 0 58px;border-radius:17px;display:grid;place-items:center;background:rgba(255,255,255,.13);border:1px solid rgba(255,255,255,.2);font-size:25px;font-weight:800}.identity-copy{min-width:0}.store-avatar img{display:block;width:100%;height:100%;object-fit:contain;border-radius:inherit;background:#fff;padding:5px}.identity-copy h1{font-size:clamp(27px,5vw,40px);line-height:1.07;letter-spacing:-.035em;margin:0;overflow-wrap:anywhere}.business-type{display:inline-block;margin-top:7px;color:#d7e2ec;font-size:11px;letter-spacing:.08em;text-transform:uppercase}.hero-intro{max-width:590px;margin:13px 0 0;color:#e0e8ef;font-size:15px;line-height:1.65}.store-details{display:flex;flex-wrap:wrap;gap:8px 19px;margin-top:17px}.detail-item{display:inline-flex;align-items:center;gap:7px;color:#d7e2ec;font-size:12px}.detail-icon{font-size:16px}.hero-actions{display:flex;flex-wrap:wrap;gap:9px;margin-top:23px}.button{display:inline-flex;align-items:center;justify-content:center;min-height:43px;padding:10px 16px;border-radius:11px;text-decoration:none;font-size:13px;font-weight:800;transition:transform .15s ease,background .15s ease}.button:hover{transform:translateY(-1px)}.button-primary{background:#fff;color:#172b43}.button-outline{border:1px solid rgba(255,255,255,.45);color:#fff;background:rgba(255,255,255,.07)}' +
      '.add-to-cart{display:inline-flex;align-items:center;justify-content:center;min-height:40px;width:100%;margin-top:12px;border:0;border-radius:10px;background:#172e49;color:#fff;font:inherit;font-size:13px;font-weight:700;cursor:pointer}.cart-panel{margin:22px 0;padding:22px;border:1px solid #dce3eb;border-radius:18px;background:#fff;scroll-margin-top:18px}.cart-panel[hidden],.cart-dock[hidden]{display:none}.cart-panel h2{margin:0 0 12px}.cart-line{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:12px 0;border-bottom:1px solid #edf0f3}.cart-line strong,.cart-line span{display:block}.cart-line span{font-size:12px;color:#68788a}.cart-controls{display:flex;align-items:center;gap:10px}.cart-controls button{width:34px;height:34px;border:1px solid #dbe2e9;border-radius:9px;background:#fff;font-size:18px}.cart-total{display:flex;justify-content:space-between;padding:14px 0;font-weight:850}.checkout-form{display:grid;gap:9px;max-width:620px}.checkout-form label{font-size:12px;font-weight:750;color:#334155}.checkout-form input,.checkout-form textarea{width:100%;padding:12px;border:1px solid #d9e0e7;border-radius:10px;background:#fff;color:#182435;font:inherit}.checkout-form select{width:100%;padding:12px;border:1px solid #d9e0e7;border-radius:10px;background:#fff;color:#182435;font:inherit}.checkout-form button{width:100%;border:0;cursor:pointer}.checkout-form button:disabled{opacity:.55;cursor:not-allowed}#checkout-result{min-height:22px;color:#276749;font-size:13px}.cart-dock{position:sticky;bottom:10px;z-index:8;display:flex;justify-content:space-between;align-items:center;gap:12px;margin:18px 0;padding:12px 14px;border:1px solid #dbe2e9;border-radius:15px;background:#172e49;color:#fff;box-shadow:0 8px 30px #172e4933}.cart-dock button{min-height:40px;padding:8px 14px;border:0;border-radius:10px;background:#fff;color:#172e49;font-weight:800}' +
      '.booking-panel{margin-top:22px;padding:24px;border:1px solid #e1e6ec;border-radius:18px;background:#fff}.booking-inner{max-width:620px;margin:auto}.booking-panel h2{margin:5px 0;font-size:24px}.booking-panel p{color:#778495;font-size:13px}.booking-panel form{display:grid;gap:8px}.booking-panel label{font-size:12px;font-weight:750;color:#334155;margin-top:7px}.booking-panel input,.booking-panel select,.booking-panel textarea{width:100%;padding:12px;border:1px solid #d9e0e7;border-radius:10px;background:#fff;color:#182435;font:inherit}.booking-panel .button{width:100%;border:0;cursor:pointer}.booking-panel .button:disabled{opacity:.5;cursor:not-allowed}#booking-result{min-height:20px;color:#536276}.booking-empty{padding:14px;border:1px dashed #d9e0e7;border-radius:12px}.catalog-shell{margin-top:24px}.store-discovery{position:sticky;top:0;z-index:6;background:#f5f6f8;padding:10px 0 12px}.store-discovery label{display:block;font-size:12px;font-weight:800;margin-bottom:6px}.store-discovery input{width:100%;min-height:48px;border:1px solid #d7dee8;border-radius:14px;padding:0 14px;font:inherit;background:#fff}.store-discovery p{font-size:11px;color:#64748b;margin:5px 2px 0}.catalog-card[hidden],.category-section[hidden]{display:none!important}.catalog-header{display:flex;align-items:end;justify-content:space-between;gap:12px;padding:8px 2px 14px}.catalog-header h2{margin:3px 0 0;font-size:clamp(22px,4vw,29px);letter-spacing:-.025em}.catalog-kicker,.section-kicker{font-size:10px;text-transform:uppercase;letter-spacing:.15em;font-weight:850;color:#7c8998}.catalog-subtitle{color:#778495;font-size:12px;margin:6px 0 0}.category-nav{position:sticky;top:0;z-index:5;display:flex;align-items:center;gap:8px;overflow-x:auto;padding:11px 2px 13px;margin:0 0 8px;background:rgba(245,246,248,.95);backdrop-filter:blur(12px);scrollbar-width:none}.category-nav::-webkit-scrollbar{display:none}.category-nav-label{flex:0 0 auto;margin-right:3px;color:#8390a0;font-size:10px;text-transform:uppercase;letter-spacing:.1em;font-weight:800}.category-nav a{flex:0 0 auto;display:inline-flex;align-items:center;padding:8px 13px;border:1px solid #e1e6ec;border-radius:999px;background:#fff;color:#42546a;text-decoration:none;font-size:12px;font-weight:700}.category-nav a:hover{border-color:#9aabba;color:#182e46}' +
      '.category-section{scroll-margin-top:76px;margin:8px 0 28px}.section-heading{display:flex;align-items:end;justify-content:space-between;gap:10px;margin:0 1px 12px}.section-heading h3{font-size:19px;letter-spacing:-.02em;margin:3px 0 0}.item-count{font-size:11px;color:#8793a1}.catalog-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:15px}.catalog-card{overflow:hidden;border:1px solid #e6eaf0;border-radius:16px;background:#fff;box-shadow:0 5px 18px rgba(28,44,64,.035);min-width:0}.catalog-photo{overflow:hidden;background:#edf1f4;aspect-ratio:4/3}.catalog-photo img{display:block;width:100%;height:100%;object-fit:cover;transition:transform .25s ease}.catalog-card:hover .catalog-photo img{transform:scale(1.035)}.photo-placeholder{display:grid;place-items:center;width:100%;height:100%;background:linear-gradient(140deg,#e6ebef,#f4f6f8);color:#8694a3}.photo-placeholder span{display:grid;place-items:center;width:43px;height:43px;border:1px solid #cad3dc;border-radius:14px;font-size:18px;font-weight:800}.catalog-copy{padding:14px 15px 16px}.catalog-copy h4{margin:0;color:#1b2b3d;font-size:15px;line-height:1.35;overflow-wrap:anywhere}.item-description{margin:7px 0 0;color:#778495;font-size:12px;line-height:1.55;overflow-wrap:anywhere}.item-price{display:block;margin-top:12px;color:#172e49;font-size:15px;font-weight:850;font-variant-numeric:tabular-nums}' +
      '.menu-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.menu-card{display:flex;align-items:stretch;min-height:122px}.menu-card .catalog-photo{order:2;flex:0 0 116px;aspect-ratio:auto;min-height:122px}.menu-card .catalog-copy{flex:1;padding:14px;display:flex;flex-direction:column;align-items:flex-start}.menu-card .item-price{margin-top:auto;padding-top:10px}.service-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.service-card{display:flex;align-items:stretch}.service-card .catalog-photo{flex:0 0 104px;aspect-ratio:auto;min-height:112px}.service-card .catalog-copy{flex:1}.empty-state{padding:42px 22px;text-align:center;border:1px dashed #d7dfe7;border-radius:19px;background:#fff}.empty-icon{display:grid;place-items:center;width:46px;height:46px;margin:0 auto 12px;border-radius:15px;background:#edf2f6;color:#5d7188;font-size:22px}.empty-state h3{margin:0;font-size:17px}.empty-state p{max-width:430px;margin:8px auto 0;color:#778495;font-size:13px}.empty-action{margin-top:15px}.store-footer{margin-top:30px;padding:20px 4px;border-top:1px solid #e1e6ec;display:flex;justify-content:space-between;align-items:center;gap:12px;color:#8a96a3;font-size:11px}.store-footer strong{color:#586779;font-size:12px}' +
      '@media(max-width:760px){.catalog-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.menu-grid{grid-template-columns:1fr}.service-grid{grid-template-columns:1fr}}@media(max-width:480px){.page-shell{width:min(100% - 22px,1080px);padding-top:10px}.store-hero{border-radius:20px;padding:24px 19px}.store-avatar{width:49px;height:49px;flex-basis:49px;border-radius:14px}.hero-intro{font-size:13px}.hero-actions .button{flex:1}.catalog-grid{gap:10px}.product-card .catalog-copy{padding:11px}.product-card .catalog-copy h4{font-size:13px}.store-footer{align-items:flex-start;flex-direction:column}}@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}.button,.catalog-photo img{transition:none}}' +
      '</style></head><body><main class="page-shell"><div class="topbar"><span class="wordmark">SMARTBIZ</span><span class="topbar-tag">Official business page</span></div>' +
      '<header class="store-hero"><div class="hero-inner"><div class="eyebrow">' + escapeHtml(presentation.eyebrow) + '</div>' +
      '<div class="identity-row"><div class="store-avatar" aria-hidden="true">' + storeAvatarContent + '</div><div class="identity-copy"><h1>' + businessName +
      '</h1><span class="business-type">' + typeLabel + '</span></div></div><p class="hero-intro">' + escapeHtml(presentation.intro) + '</p>' +
      '<div class="store-details">' + address + '</div><div class="hero-actions">' + restaurantOrderCta + phoneLink + bookingCta + joinLink + '</div></div></header>' +
      bookingSection +
      '<section class="catalog-shell" id="catalog"><div class="catalog-header"><div><span class="catalog-kicker">' + escapeHtml(presentation.eyebrow) +
      '</span><h2>' + escapeHtml(presentation.title) + '</h2><p class="catalog-subtitle">' + escapeHtml(presentation.intro) + '</p></div></div>' +
      (supportsOrdering ? '<div class="store-discovery"><label for="store-search">' + (type === "RESTAURANT" ? "Find menu items" : "Find products") + '</label><input id="store-search" type="search" placeholder="' + (type === "RESTAURANT" ? "Search menu..." : "Search products...") + '" autocomplete="off"><p id="store-result-count" aria-live="polite"></p></div>' : '') +
      categoryNav + catalogContent + '</section>' +
      (supportsOrdering ? '<section class="cart-panel" id="cart-panel" hidden><div style="display:flex;justify-content:space-between;align-items:center;gap:12px"><h2>' + (type === "RESTAURANT" ? "Your order" : "Your cart") + '</h2><button id="cart-close" type="button" class="button button-outline" style="background:#fff;color:#172e49;border-color:#dbe2e9">Close</button></div><div id="cart-items"></div><div class="cart-total"><span>Subtotal</span><strong>' + escapeHtml(business.currency || "USD") + ' <span id="cart-total">0.00</span></strong></div><p class="catalog-subtitle">' + (type === "RESTAURANT" ? "The cafe will confirm your order and estimated preparation time. Payment is arranged directly with the restaurant." : "The seller will confirm product availability, delivery arrangements and payment after receiving your order.") + '</p><form id="store-checkout-form" class="checkout-form"><label for="checkout-name">Full name</label><input id="checkout-name" name="customerName" autocomplete="name" maxlength="160" required minlength="2"><label for="checkout-phone">Phone number</label><input id="checkout-phone" name="customerPhone" type="tel" autocomplete="tel" placeholder="+855..." maxlength="24" required><label for="checkout-email">Email (optional)</label><input id="checkout-email" name="customerEmail" type="email" autocomplete="email" maxlength="254">' + (type === "RESTAURANT" ? '<label for="checkout-fulfillment">How would you like to receive your order?</label><select id="checkout-fulfillment" name="fulfillment"><option value="PICKUP">Pickup</option><option value="DELIVERY">Delivery</option></select>' : "") + '<label for="checkout-note">' + (type === "RESTAURANT" ? "Delivery address / special instructions" : "Order note (optional)") + '</label><textarea id="checkout-note" name="customerNote" rows="3" maxlength="1000" placeholder="Delivery address or other instructions"></textarea><button id="checkout-submit" type="submit" class="button button-primary">' + (type === "RESTAURANT" ? "Place restaurant order" : "Place order request") + '</button><p id="checkout-result" role="status" aria-live="polite"></p></form></section><div class="cart-dock" id="cart-dock" hidden><span id="cart-summary">0 items</span><button id="cart-open" type="button">' + (type === "RESTAURANT" ? "View order" : "View cart") + '</button></div>' : '') +
      '<footer class="store-footer"><strong>' + businessName +
      '</strong><span>Store information provided by the business · Powered by SmartBiz</span></footer></main>' + storefrontSearchScript + bookingScript + '</body></html>';

    return headers.code(200).type("text/html; charset=utf-8").send(html);
  });

  // Friendly web entry point: the Telegram Mini App lives at /app.
  // Ignore tracking query parameters and send visitors to the actual workspace.
  app.get("/", async (_request, reply) => reply.redirect("/app", 302));

  // Telegram Mini App static shell. Telegram initData is sent only in the
  // Authorization header; the client never supplies a trusted user identity.
  app.get("/app", async (_request, reply) => {
    const html = await readFile(new URL("../miniapp/index.html", import.meta.url), "utf8");
    return reply
      .header("Cache-Control", "no-store")
      .header("Content-Security-Policy", "default-src 'self'; script-src 'self' https://telegram.org; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: https: blob:")
      .type("text/html; charset=utf-8")
      .send(html);
  });

  app.get("/app.js", async (_request, reply) => {
    const javascript = await readFile(new URL("../miniapp/app.js", import.meta.url), "utf8");
    return reply.header("Cache-Control", "no-store").type("application/javascript; charset=utf-8").send(javascript);
  });

  app.get("/pilot", async (_request, reply) => {
    const html = await readFile(new URL("../miniapp/pilot.html", import.meta.url), "utf8");
    return reply
      .header("Cache-Control", "no-store")
      .header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data: https:")
      .type("text/html; charset=utf-8")
      .send(html);
  });

  app.get("/pilot.js", async (_request, reply) => {
    const javascript = await readFile(new URL("../miniapp/pilot.js", import.meta.url), "utf8");
    return reply.header("Cache-Control", "no-store").type("application/javascript; charset=utf-8").send(javascript);
  });

  app.get("/pilot-admin", async (_request, reply) => {
    const html = await readFile(new URL("../miniapp/pilot-admin.html", import.meta.url), "utf8");
    return reply
      .header("Cache-Control", "no-store")
      .header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:")
      .type("text/html; charset=utf-8")
      .send(html);
  });

  app.get("/pilot-admin.js", async (_request, reply) => {
    const javascript = await readFile(new URL("../miniapp/pilot-admin.js", import.meta.url), "utf8");
    return reply.header("Cache-Control", "no-store").type("application/javascript; charset=utf-8").send(javascript);
  });

  app.get("/health", async () => ({
    status: "ok", service: "SmartBiz", telegram: getTelegramStatus(), api: "running",
  }));

  app.get("/api/v1/businesses/:businessId/context",
    tenantRoute(roles.read, async ({ context }) => ({
      businessId: context.businessId, role: context.role,
    }))
  );

  // Return only businesses linked to the verified Telegram user.
  app.get("/api/v1/me/businesses", async (request, reply) => {
    let identity;
    try { identity = await identityFromRequest(request); }
    catch { return sendError(reply, 401, "unauthorized"); }
    const user = await prisma.user.findUnique({
      where: { telegramId: BigInt(identity.telegramId) },
      select: {
        memberships: {
          where: { isActive: true, business: { isActive: true } },
          select: {
            role: true,
            business: {
              select: {
                id: true, name: true, type: true, currency: true,
                subscription: { select: { status: true, plan: { select: { code: true, name: true } } } },
              },
            },
          },
          orderBy: { createdAt: "asc" },
        },
      },
    });
    return (user?.memberships ?? []).map(({ role, business }) => ({
      businessId: business.id, name: business.name, type: business.type,
      currency: business.currency, role,
      subscription: business.subscription ? {
        status: business.subscription.status,
        planCode: business.subscription.plan?.code ?? null,
        planName: business.subscription.plan?.name ?? null,
      } : null,
    }));
  });

  // User-level interface language preference. Khmer is the default for Cambodian merchants.
  app.get("/api/v1/me/preferences", async (request, reply) => {
    let identity;
    try { identity = await identityFromRequest(request); }
    catch { return sendError(reply, 401, "unauthorized"); }
    const user = await prisma.user.findUnique({
      where: { telegramId: BigInt(identity.telegramId) },
      select: { preferredLanguage: true },
    });
    return { language: user?.preferredLanguage || "km" };
  });

  app.put("/api/v1/me/preferences", async (request, reply) => {
    let identity;
    try { identity = await identityFromRequest(request); }
    catch { return sendError(reply, 401, "unauthorized"); }
    const body = parse(z.object({ language: z.enum(["km", "en"]) }).strict(), request.body);
    if (!body) return sendError(reply, 400, "invalid_request");
    await prisma.user.upsert({
      where: { telegramId: BigInt(identity.telegramId) },
      create: {
        telegramId: BigInt(identity.telegramId),
        firstName: identity.user.firstName,
        lastName: identity.user.lastName,
        username: identity.user.username,
        languageCode: identity.user.languageCode,
        preferredLanguage: body.language,
      },
      update: { preferredLanguage: body.language },
    });
    return { language: body.language };
  });

  // Merchant onboarding creates the owner and tenant atomically. The plan is server-selected.
  app.post("/api/v1/onboarding", async (request, reply) => {
    let identity;
    try { identity = await identityFromRequest(request); }
    catch { return sendError(reply, 401, "unauthorized"); }

    const bodySchema = z.object({
      name: nameSchema,
      type: z.enum(["RESTAURANT", "ONLINE_SELLER", "CLINIC", "SERVICE", "OTHER"]),
      phone: z.string().trim().max(40).optional(),
      address: z.string().trim().max(300).optional(),
      currency: z.enum(["USD", "KHR"]).default("USD"),
    }).strict();
    const body = parse(bodySchema, request.body);
    if (!body) return sendError(reply, 400, "invalid_request");

    const result = await prisma.$transaction(async (tx) => {
      const user = await tx.user.upsert({
        where: { telegramId: BigInt(identity.telegramId) },
        update: {
          firstName: identity.user.firstName,
          lastName: identity.user.lastName,
          username: identity.user.username,
          languageCode: identity.user.languageCode,
        },
        create: {
          telegramId: BigInt(identity.telegramId),
          firstName: identity.user.firstName,
          lastName: identity.user.lastName,
          username: identity.user.username,
          languageCode: identity.user.languageCode,
        },
      });
      const freePlan = await tx.plan.findFirst({ where: { code: "FREE", isActive: true } });
      if (!freePlan) throw new Error("FREE_PLAN_NOT_CONFIGURED");
      const business = await tx.business.create({
        data: {
          name: body.name,
          slug: `${body.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 36) || "business"}-${randomUUID().slice(0, 8)}`,
          type: body.type,
          phone: body.phone,
          address: body.address,
          currency: body.currency,
          createdByUserId: user.id,
        },
      });
      if (["SERVICE", "CLINIC"].includes(body.type)) {
        await tx.businessAvailability.createMany({
          data: defaultWeeklyAvailability.map((day) => ({ ...day, businessId: business.id })),
        });
      }
      await tx.businessMember.create({
        data: { businessId: business.id, userId: user.id, role: "OWNER" },
      });
      await tx.subscription.create({
        data: { businessId: business.id, planId: freePlan.id, status: "ACTIVE", currency: body.currency },
      });
      return { businessId: business.id, name: business.name, type: business.type, role: "OWNER", plan: "FREE" };
    });
    return reply.code(201).send(result);
  });

  app.get("/api/v1/businesses/:businessId/subscription", tenantRoute(roles.read, async ({ context }) => ({
    status: context.subscription.status,
    plan: {
      code: context.subscription.plan.code,
      name: context.subscription.plan.name,
      entitlements: context.entitlements,
    },
    billingInterval: context.subscription.billingInterval,
    currentPeriodEnd: context.subscription.currentPeriodEnd,
    cancelAtPeriodEnd: context.subscription.cancelAtPeriodEnd,
    earlyAdopter: context.subscription.earlyAdopter,
  })));


  // Billing routes use a separate tenant guard so expired merchants can renew.
  app.get("/api/v1/businesses/:businessId/subscription/billing",
    billingTenantRoute(roles.read, async ({ context }) => {
      const now = new Date();
      await prisma.subscriptionInvoice.updateMany({
        where: { businessId: context.businessId, status: "PENDING", expiresAt: { lte: now } },
        data: { status: "EXPIRED" },
      });
      const [subscription, plans, invoices, paidEarlyAdopters, pendingEarlyAdopters] = await Promise.all([
        prisma.subscription.findUnique({ where: { businessId: context.businessId }, include: { plan: true } }),
        prisma.plan.findMany({ where: { isActive: true }, orderBy: { monthlyPrice: "asc" } }),
        prisma.subscriptionInvoice.findMany({
          where: { businessId: context.businessId },
          include: { plan: { select: { code: true, name: true } } },
          orderBy: { createdAt: "desc" }, take: 10,
        }),
        prisma.subscription.count({ where: { earlyAdopter: true } }),
        prisma.subscriptionInvoice.count({ where: { earlyAdopter: true, status: "PENDING", expiresAt: { gt: now } } }),
      ]);
      return {
        subscription: subscription ? {
          status: subscription.status === "ACTIVE" && subscription.currentPeriodEnd && subscription.currentPeriodEnd <= now
            ? "EXPIRED" : subscription.status,
          planCode: subscription.plan.code, planName: subscription.plan.name,
          billingInterval: subscription.billingInterval, priceAtSignup: subscription.priceAtSignup,
          currency: subscription.currency, currentPeriodStart: subscription.currentPeriodStart,
          currentPeriodEnd: subscription.currentPeriodEnd, cancelAtPeriodEnd: subscription.cancelAtPeriodEnd,
          earlyAdopter: subscription.earlyAdopter,
        } : null,
        plans: plans.map((plan) => ({
          code: plan.code, name: plan.name, monthlyPrice: plan.monthlyPrice, annualPrice: plan.annualPrice,
        })),
        invoices,
        earlyAdopterOffer: {
          available: paidEarlyAdopters + pendingEarlyAdopters < 100,
          remaining: Math.max(0, 100 - paidEarlyAdopters - pendingEarlyAdopters),
          monthlyProPrice: "5.00",
          protection: "The USD 5 monthly Pro price is retained while the subscription remains continuously active.",
        },
        paymentInstructions: typeof billingPaymentInstructions === "string" && billingPaymentInstructions.trim()
          ? billingPaymentInstructions.trim() : null,
      };
    })
  );

  app.post("/api/v1/businesses/:businessId/subscription/invoices",
    billingTenantRoute(roles.admin, async ({ request, context, reply }) => {
      const body = parse(z.object({
        planCode: z.enum(["PRO", "PRO_PLUS"]),
        billingInterval: z.enum(["MONTHLY", "ANNUAL"]),
      }).strict(), request.body);
      if (!body) return sendError(reply, 400, "invalid_request");
      const now = new Date();
      const result = await prisma.$transaction(async (tx) => {
        await tx.subscriptionInvoice.updateMany({
          where: { businessId: context.businessId, status: "PENDING", expiresAt: { lte: now } },
          data: { status: "EXPIRED" },
        });
        const openInvoice = await tx.subscriptionInvoice.findFirst({
          where: { businessId: context.businessId, status: "PENDING", expiresAt: { gt: now } },
          select: { id: true },
        });
        if (openInvoice) return { conflict: true };
        const plan = await tx.plan.findFirst({ where: { code: body.planCode, isActive: true } });
        if (!plan) return { unavailable: true };
        const current = await tx.subscription.findUnique({
          where: { businessId: context.businessId }, include: { plan: { select: { code: true } } },
        });
        if (!current) return { unavailable: true };
        const ongoingEarlyAdopter = current?.earlyAdopter === true && current.plan?.code === "PRO"
          && body.planCode === "PRO" && body.billingInterval === "MONTHLY"
          && current.status === "ACTIVE" && !current.cancelAtPeriodEnd
          && (!current.currentPeriodEnd || current.currentPeriodEnd > now)
          && current.priceAtSignup !== null;
        let earlyAdopter = ongoingEarlyAdopter;
        let amount = ongoingEarlyAdopter ? Number(current.priceAtSignup)
          : Number(body.billingInterval === "MONTHLY" ? plan.monthlyPrice : plan.annualPrice);
        if (!ongoingEarlyAdopter && body.planCode === "PRO" && body.billingInterval === "MONTHLY") {
          const paidCount = await tx.subscription.count({ where: { earlyAdopter: true } });
          const reservedCount = await tx.subscriptionInvoice.count({
            where: { earlyAdopter: true, status: "PENDING", expiresAt: { gt: now } },
          });
          if (paidCount + reservedCount < 100) { earlyAdopter = true; amount = 5; }
        }
        const invoice = await tx.subscriptionInvoice.create({
          data: {
            businessId: context.businessId, subscriptionId: current.id, planId: plan.id,
            invoiceNumber: "SB-" + now.toISOString().slice(0, 10).replaceAll("-", "") + "-" + randomBytes(3).toString("hex").toUpperCase(),
            amount: amount.toFixed(2), currency: "USD", billingInterval: body.billingInterval,
            earlyAdopter, status: "PENDING", expiresAt: new Date(now.getTime() + 48 * 60 * 60 * 1000),
          },
        });
        return { invoice };
      }, { isolationLevel: "Serializable" });
      if (result.conflict) return sendError(reply, 409, "pending_subscription_invoice_exists");
      if (result.unavailable) return sendError(reply, 404, "plan_not_available");
      return reply.code(201).send({
        ...result.invoice,
        paymentInstructions: typeof billingPaymentInstructions === "string" && billingPaymentInstructions.trim()
          ? billingPaymentInstructions.trim() : null,
        note: "This is a payment request. Paid access activates only after SmartBiz verifies the transfer.",
      });
    })
  );

  app.put("/api/v1/businesses/:businessId/subscription/invoices/:invoiceId/payment-reference",
    billingTenantRoute(roles.admin, async ({ request, context, reply }) => {
      const invoiceId = parse(idSchema, request.params.invoiceId);
      const body = parse(z.object({ paymentReference: z.string().trim().min(3).max(160) }).strict(), request.body);
      if (!invoiceId || !body) return sendError(reply, 400, "invalid_request");
      const changed = await prisma.subscriptionInvoice.updateMany({
        where: { id: invoiceId, businessId: context.businessId, status: "PENDING", expiresAt: { gt: new Date() } },
        data: { paymentReference: body.paymentReference },
      });
      if (changed.count !== 1) return sendError(reply, 409, "invoice_not_pending_or_expired");
      return { invoiceId, paymentReference: body.paymentReference, status: "PENDING", verificationRequired: true };
    })
  );

  app.post("/api/v1/businesses/:businessId/subscription/cancel",
    billingTenantRoute(roles.admin, async ({ context, reply }) => {
      const changed = await prisma.$transaction(async (tx) => {
        const updated = await tx.subscription.updateMany({
          where: { businessId: context.businessId, status: { in: ["ACTIVE", "TRIALING"] }, currentPeriodEnd: { gt: new Date() } },
          data: { cancelAtPeriodEnd: true },
        });
        if (updated.count !== 1) return 0;
        await tx.subscriptionInvoice.updateMany({
          where: { businessId: context.businessId, status: "PENDING" },
          data: { status: "VOID" },
        });
        return updated.count;
      }, { isolationLevel: "Serializable" });
      if (changed !== 1) return sendError(reply, 409, "subscription_not_active_or_period_ended");
      return { cancelAtPeriodEnd: true, pendingInvoicesVoided: true };
    })
  );

  app.post("/api/v1/businesses/:businessId/subscription/resume",
    billingTenantRoute(roles.admin, async ({ context, reply }) => {
      const changed = await prisma.subscription.updateMany({
        where: { businessId: context.businessId, status: { in: ["ACTIVE", "TRIALING"] }, cancelAtPeriodEnd: true },
        data: { cancelAtPeriodEnd: false },
      });
      if (changed.count !== 1) return sendError(reply, 409, "subscription_not_scheduled_for_cancellation");
      return { cancelAtPeriodEnd: false };
    })
  );

  // A platform operator verifies the bank/KHQR transfer outside SmartBiz before calling this route.
  app.post("/api/v1/platform/subscription-invoices/:invoiceId/verify", async (request, reply) => {
    if (!billingAdminToken) return sendError(reply, 503, "billing_verification_not_configured");
    const supplied = request.headers["x-smartbiz-billing-admin-key"];
    if (!sameSecret(typeof supplied === "string" ? supplied : "", billingAdminToken)) return sendError(reply, 401, "unauthorized");
    const invoiceId = parse(idSchema, request.params.invoiceId);
    const body = parse(z.object({ paymentReference: z.string().trim().min(3).max(160) }).strict(), request.body);
    if (!invoiceId || !body) return sendError(reply, 400, "invalid_request");
    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      const invoice = await tx.subscriptionInvoice.findUnique({
        where: { id: invoiceId }, include: { plan: { select: { code: true } } },
      });
      if (!invoice) return { error: "invoice_not_found" };
      if (invoice.status === "PAID") return { invoiceNumber: invoice.invoiceNumber, alreadyPaid: true };
      if (invoice.status !== "PENDING" || invoice.expiresAt <= now) return { error: "invoice_not_pending_or_expired" };
      if (!invoice.paymentReference || invoice.paymentReference !== body.paymentReference) return { error: "payment_reference_mismatch" };
      const claimed = await tx.subscriptionInvoice.updateMany({
        where: { id: invoice.id, status: "PENDING", paymentReference: body.paymentReference, expiresAt: { gt: now } },
        data: { status: "PAID", paidAt: now, verifiedAt: now, verifiedBy: "platform-billing-admin" },
      });
      if (claimed.count !== 1) return { error: "invoice_verification_conflict" };
      const current = await tx.subscription.findUnique({
        where: { businessId: invoice.businessId }, include: { plan: { select: { code: true } } },
      });
      const retainEarlyAdopter = invoice.earlyAdopter || (
        current?.earlyAdopter === true && current.plan?.code === "PRO" && invoice.plan.code === "PRO"
        && invoice.billingInterval === "MONTHLY" && current.priceAtSignup !== null
        && current.status === "ACTIVE" && !current.cancelAtPeriodEnd
        && current.currentPeriodEnd && current.currentPeriodEnd > now
      );
      const samePlanRenewal = current?.planId === invoice.planId
        && current.billingInterval === invoice.billingInterval
        && current.status === "ACTIVE" && !current.cancelAtPeriodEnd
        && current.currentPeriodEnd && current.currentPeriodEnd > now;
      const periodStart = samePlanRenewal ? current.currentPeriodEnd : now;
      await tx.subscription.update({
        where: { businessId: invoice.businessId },
        data: {
          planId: invoice.planId, status: "ACTIVE", billingInterval: invoice.billingInterval,
          priceAtSignup: invoice.amount, currency: invoice.currency,
          currentPeriodStart: samePlanRenewal ? (current.currentPeriodStart || now) : now,
          currentPeriodEnd: addBillingPeriod(periodStart, invoice.billingInterval),
          cancelAtPeriodEnd: false, earlyAdopter: retainEarlyAdopter,
        },
      });
      return { invoiceNumber: invoice.invoiceNumber, activated: true };
    }, { isolationLevel: "Serializable" });
    if (result.error === "invoice_not_found") return sendError(reply, 404, result.error);
    if (result.error) return sendError(reply, 409, result.error);
    return { status: "PAID", activated: result.activated === true, invoiceNumber: result.invoiceNumber };
  });
  // Public merchant pilot interest form. Only explicit contact consent is accepted.
  const pilotSubmissionAttempts = new Map();
  app.post("/api/v1/public/pilot-leads", async (request, reply) => {
    const input = request.body && typeof request.body === "object" ? request.body : {};
    if (typeof input.website === "string" && input.website.trim()) {
      return reply.code(202).send({ accepted: true });
    }
    const body = parse(z.object({
      leadName: z.string().trim().min(2).max(120),
      businessName: nameSchema,
      businessType: z.enum(["RESTAURANT", "ONLINE_SELLER", "CLINIC", "OTHER"]),
      phone: z.string().trim().regex(/^[+0-9 ()-]{7,24}$/),
      telegramUsername: z.string().trim().regex(/^@?[A-Za-z0-9_]{5,32}$/).optional().or(z.literal("")),
      email: z.string().trim().email().max(254).optional().or(z.literal("")),
      province: z.string().trim().max(100).optional(),
      preferredPlan: z.enum(["FREE", "PRO", "PRO_PLUS", "UNSURE"]).default("UNSURE"),
      source: z.enum(["FACEBOOK", "TELEGRAM", "REFERRAL", "EVENT", "OTHER"]).default("OTHER"),
      contactConsent: z.literal(true),
      message: z.string().trim().max(800).optional(),
      website: z.string().max(200).optional(),
    }).strict(), input);
    if (!body) return sendError(reply, 400, "invalid_pilot_submission");
    // Rate-limit by a one-way hash of the submitted phone number; proxy IPs can be shared by many merchants.
    const now = Date.now();
    const key = createHash("sha256").update(body.phone.replace(/\D/g, "")).digest("hex");
    const attempts = (pilotSubmissionAttempts.get(key) || []).filter((timestamp) => now - timestamp < 60 * 60 * 1000);
    if (attempts.length >= 5) return sendError(reply, 429, "too_many_requests");
    if (pilotSubmissionAttempts.size > 10000) {
      for (const [staleKey, timestamps] of pilotSubmissionAttempts) {
        if (!timestamps.some((timestamp) => now - timestamp < 60 * 60 * 1000)) pilotSubmissionAttempts.delete(staleKey);
        if (pilotSubmissionAttempts.size <= 8000) break;
      }
    }
    pilotSubmissionAttempts.set(key, [...attempts, now]);
    const lead = await prisma.$transaction(async (tx) => {
      const created = await tx.merchantPilotLead.create({
        data: {
          leadName: body.leadName,
          businessName: body.businessName,
          businessType: body.businessType,
          phone: body.phone,
          telegramUsername: body.telegramUsername || null,
          email: body.email || null,
          province: body.province || null,
          preferredPlan: body.preferredPlan,
          source: body.source,
          contactConsent: true,
          message: body.message || null,
        },
        select: { id: true, status: true, createdAt: true },
      });
      await tx.merchantPilotActivity.create({
        data: { leadId: created.id, newStatus: "NEW", note: "Merchant submitted a pilot request.", actor: "public-pilot-form" },
      });
      return created;
    });
    return reply.code(201).send({
      accepted: true,
      reference: lead.id,
      message: "Thank you. The SmartBiz team has received your pilot request.",
    });
  });

  async function authorizePilotAdmin(request, reply) {
    if (!pilotAdminToken) {
      sendError(reply, 503, "pilot_admin_not_configured");
      return false;
    }
    const supplied = request.headers["x-smartbiz-pilot-admin-key"];
    if (!sameSecret(typeof supplied === "string" ? supplied : "", pilotAdminToken)) {
      sendError(reply, 401, "unauthorized");
      return false;
    }
    return true;
  }

  app.get("/api/v1/platform/pilot/dashboard", async (request, reply) => {
    if (!await authorizePilotAdmin(request, reply)) return;
    const [total, byStatus, byPlan, recentLeads, converted, pilotActive, activationComplete, activationInProgress] = await Promise.all([
      prisma.merchantPilotLead.count(),
      prisma.merchantPilotLead.groupBy({ by: ["status"], _count: { _all: true } }),
      prisma.merchantPilotLead.groupBy({ by: ["preferredPlan"], _count: { _all: true } }),
      prisma.merchantPilotLead.findMany({
        take: 100,
        orderBy: { createdAt: "desc" },
        include: { activities: { take: 5, orderBy: { createdAt: "desc" } } },
      }),
      prisma.merchantPilotLead.count({ where: { status: "CONVERTED" } }),
      prisma.merchantPilotLead.count({ where: { status: "PILOT_ACTIVE" } }),
      prisma.merchantPilotLead.count({ where: { pilotActivatedAt: { not: null } } }),
      prisma.merchantPilotLead.count({ where: { status: "PILOT_ACTIVE", pilotActivatedAt: null } }),
    ]);
    return {
      metrics: {
        total,
        new: byStatus.find((row) => row.status === "NEW")?._count?._all ?? 0,
        contacted: byStatus.find((row) => row.status === "CONTACTED")?._count?._all ?? 0,
        demos: byStatus.find((row) => row.status === "DEMO_SCHEDULED")?._count?._all ?? 0,
        pilotActive,
        activationComplete,
        activationInProgress,
        activationTarget: 10,
        activationRate: pilotActive ? (activationComplete / pilotActive) * 100 : 0,
        converted,
        lost: byStatus.find((row) => row.status === "LOST")?._count?._all ?? 0,
        conversionRate: total ? (converted / total) * 100 : 0,
      },
      byStatus: byStatus.map((row) => ({ status: row.status, count: row._count?._all ?? 0 })),
      byPlan: byPlan.map((row) => ({ plan: row.preferredPlan, count: row._count?._all ?? 0 })),
      leads: recentLeads,
    };
  });

  app.patch("/api/v1/platform/pilot/leads/:leadId", async (request, reply) => {
    if (!await authorizePilotAdmin(request, reply)) return;
    const leadId = parse(idSchema, request.params.leadId);
    const body = parse(z.object({
      status: z.enum(["NEW", "CONTACTED", "DEMO_SCHEDULED", "PILOT_ACTIVE", "CONVERTED", "LOST"]).optional(),
      preferredPlan: z.enum(["FREE", "PRO", "PRO_PLUS", "UNSURE"]).optional(),
      adminNotes: z.string().trim().max(1500).nullable().optional(),
      lostReason: z.string().trim().max(500).nullable().optional(),
      assignedTo: z.string().trim().max(120).nullable().optional(),
      nextAction: z.string().trim().max(500).nullable().optional(),
      nextActionAt: z.string().trim().max(40).nullable().optional().refine(
        (value) => value === undefined || value === null || (!Number.isNaN(Date.parse(value)) && value.includes("T")),
        "nextActionAt must be an ISO datetime",
      ),
      workspaceCreated: z.boolean().optional(),
      catalogReady: z.boolean().optional(),
      customerRecordsReady: z.boolean().optional(),
      firstTransactionRecorded: z.boolean().optional(),
      secondSessionCompleted: z.boolean().optional(),
      merchantBusinessId: idSchema.nullable().optional(),
    }).strict().refine((value) => Object.keys(value).length > 0), request.body);
    if (!leadId || !body) return sendError(reply, 400, "invalid_pilot_update");
    const current = await prisma.merchantPilotLead.findUnique({ where: { id: leadId } });
    if (!current) return sendError(reply, 404, "pilot_lead_not_found");
    const nextStatus = body.status || current.status;
    const assignedTo = body.assignedTo === undefined ? current.assignedTo : body.assignedTo;
    const nextAction = body.nextAction === undefined ? current.nextAction : body.nextAction;
    if (["CONTACTED", "DEMO_SCHEDULED", "PILOT_ACTIVE"].includes(nextStatus)
      && (!assignedTo?.trim() || !nextAction?.trim())) {
      return sendError(reply, 400, "pilot_follow_up_required");
    }
    const transitions = {
      NEW: ["CONTACTED", "DEMO_SCHEDULED", "LOST"],
      CONTACTED: ["DEMO_SCHEDULED", "PILOT_ACTIVE", "LOST"],
      DEMO_SCHEDULED: ["CONTACTED", "PILOT_ACTIVE", "LOST"],
      PILOT_ACTIVE: ["CONVERTED", "LOST"],
      CONVERTED: [],
      LOST: ["CONTACTED"],
    };
    if (body.status && body.status !== current.status && !transitions[current.status].includes(body.status)) {
      return sendError(reply, 409, "invalid_pilot_stage_transition", { from: current.status, to: body.status });
    }
    if (nextStatus === "LOST" && !(body.lostReason || current.lostReason)) {
      return sendError(reply, 400, "lost_reason_required");
    }
    const merchantBusinessId = body.merchantBusinessId === undefined ? current.merchantBusinessId : body.merchantBusinessId;
    if (nextStatus === "CONVERTED") {
      if (!merchantBusinessId) return sendError(reply, 400, "merchant_business_required_for_conversion");
      const business = await prisma.business.findUnique({
        where: { id: merchantBusinessId },
        select: {
          id: true,
          subscription: { select: { status: true, currentPeriodEnd: true, plan: { select: { code: true } } } },
        },
      });
      if (!business) return sendError(reply, 400, "merchant_business_not_found");
      const subscription = business.subscription;
      const paidPlan = ["PRO", "PRO_PLUS"].includes(subscription?.plan?.code);
      const paidAndActive = subscription?.status === "ACTIVE"
        && paidPlan
        && (!subscription.currentPeriodEnd || subscription.currentPeriodEnd > new Date());
      if (!paidAndActive) return sendError(reply, 409, "merchant_business_not_paid");
    }
    const now = new Date();
    const activationKeys = [
      "workspaceCreated", "catalogReady", "customerRecordsReady",
      "firstTransactionRecorded", "secondSessionCompleted",
    ];
    const activationState = Object.fromEntries(activationKeys.map((key) => [
      key, body[key] === undefined ? current[key] : body[key],
    ]));
    const activationComplete = activationKeys.every((key) => activationState[key] === true);
    const data = {
      ...(body.status ? { status: body.status } : {}),
      ...(body.preferredPlan ? { preferredPlan: body.preferredPlan } : {}),
      ...(body.adminNotes !== undefined ? { adminNotes: body.adminNotes } : {}),
      ...(body.lostReason !== undefined ? { lostReason: body.lostReason } : {}),
      ...(body.assignedTo !== undefined ? { assignedTo: body.assignedTo } : {}),
      ...(body.nextAction !== undefined ? { nextAction: body.nextAction } : {}),
      ...(body.nextActionAt !== undefined ? { nextActionAt: body.nextActionAt ? new Date(body.nextActionAt) : null } : {}),
      ...Object.fromEntries(activationKeys.filter((key) => body[key] !== undefined).map((key) => [key, body[key]])),
      pilotActivatedAt: activationComplete ? (current.pilotActivatedAt || now) : null,
      ...(body.merchantBusinessId !== undefined ? { merchantBusinessId: body.merchantBusinessId } : {}),
      ...(body.status === "CONTACTED" && !current.contactedAt ? { contactedAt: now } : {}),
      ...(body.status === "DEMO_SCHEDULED" ? { demoScheduledAt: now } : {}),
      ...(body.status === "PILOT_ACTIVE" ? { pilotStartedAt: now } : {}),
      ...(body.status === "CONVERTED" ? { convertedAt: now, merchantBusinessId } : {}),
      ...(body.status === "LOST" ? { lostAt: now } : {}),
      ...(body.status === "CONTACTED" ? { lostAt: null, lostReason: null } : {}),
    };
    const followUpNotes = [
      body.assignedTo !== undefined ? "Owner: " + (body.assignedTo || "unassigned") : null,
      body.nextAction !== undefined ? "Next action: " + (body.nextAction || "cleared") : null,
      body.nextActionAt !== undefined ? "Follow-up due: " + (body.nextActionAt || "cleared") : null,
    ].filter(Boolean);
    const activationLabels = {
      workspaceCreated: "Workspace created",
      catalogReady: "5+ products/services",
      customerRecordsReady: "Customer records ready or not applicable",
      firstTransactionRecorded: "First transaction recorded",
      secondSessionCompleted: "Second active session completed",
    };
    const activationNotes = activationKeys
      .filter((key) => body[key] !== undefined && body[key] !== current[key])
      .map((key) => activationLabels[key] + ": " + (body[key] ? "verified" : "not verified"));
    const updated = await prisma.$transaction(async (tx) => {
      const lead = await tx.merchantPilotLead.update({ where: { id: leadId }, data });
      if ((body.status && body.status !== current.status) || followUpNotes.length || activationNotes.length) {
        const activityNotes = [body.lostReason || body.adminNotes || null, ...followUpNotes, ...activationNotes].filter(Boolean);
        await tx.merchantPilotActivity.create({
          data: {
            leadId,
            previousStatus: current.status,
            newStatus: body.status || current.status,
            note: activityNotes.join(" · ") || null,
            actor: "pilot-admin",
          },
        });
      }
      return lead;
    }, { isolationLevel: "Serializable" });
    return updated;
  });


  app.get("/api/v1/businesses/:businessId/dashboard/intelligence", tenantRoute(roles.read, async ({ context, request, reply }) => {
    const query = parse(z.object({
      days: z.coerce.number().int().refine((value) => [7, 30, 90].includes(value)).default(30),
    }).strict(), request.query);
    if (!query) return sendError(reply, 400, "invalid_query");
    const now = new Date();
    const start = new Date(now.getTime() - query.days * 86400000);
    const previousStart = new Date(start.getTime() - query.days * 86400000);
    const businessId = context.businessId;
    const completed = { businessId, status: "COMPLETED" };
    const [currentRevenue, previousRevenue, customersInPeriod, firstPurchaseGroups, sampledOrders] = await Promise.all([
      prisma.order.groupBy({ by: ["currency"], where: { ...completed, createdAt: { gte: start, lte: now } }, _sum: { total: true }, _count: { _all: true } }),
      prisma.order.groupBy({ by: ["currency"], where: { ...completed, createdAt: { gte: previousStart, lt: start } }, _sum: { total: true }, _count: { _all: true } }),
      prisma.order.groupBy({
        by: ["customerId"],
        where: { ...completed, customerId: { not: null }, createdAt: { gte: start, lte: now } },
        _count: { _all: true },
      }),
      prisma.order.groupBy({ by: ["customerId"], where: { ...completed, customerId: { not: null } }, _min: { createdAt: true } }),
      prisma.order.findMany({
        where: { ...completed, createdAt: { gte: previousStart, lte: now } },
        orderBy: { createdAt: "desc" }, take: 501,
        select: { id: true, createdAt: true, items: { select: {
          productId: true, productName: true, quantity: true,
          product: { select: { category: { select: { name: true } } } },
        } } },
      }),
    ]);
    const previousByCurrency = new Map(previousRevenue.map((group) => [group.currency || "USD", Number(group._sum?.total ?? 0)]));
    const currencies = new Set([
      ...currentRevenue.map((group) => group.currency || "USD"),
      ...previousRevenue.map((group) => group.currency || "USD"),
    ]);
    const revenueByCurrency = [...currencies].sort().map((currency) => {
      const current = currentRevenue.find((group) => (group.currency || "USD") === currency);
      const revenue = Number(current?._sum?.total ?? 0);
      const orderCount = current?._count?._all ?? 0;
      const previous = previousByCurrency.get(currency) || 0;
      return {
        currency, revenue, orderCount,
        averageOrderValue: orderCount ? revenue / orderCount : 0,
        previousRevenue: previous,
        revenueChangePercent: previous > 0 ? ((revenue - previous) / previous) * 100 : null,
      };
    });
    const purchasingCustomers = customersInPeriod.length;
    const repeatPurchasers = customersInPeriod.filter((group) => (group._count?._all ?? 0) >= 2).length;
    const firstPurchases = new Map(firstPurchaseGroups.map((group) => [
      group.customerId, group._min?.createdAt ? new Date(group._min.createdAt).getTime() : null,
    ]));
    const firstTimeBuyers = customersInPeriod.filter((group) => {
      const first = firstPurchases.get(group.customerId);
      return first !== null && first !== undefined && first >= start.getTime() && first <= now.getTime();
    }).length;
    const sampleLimit = 500;
    const limitReached = sampledOrders.length > sampleLimit;
    const orders = sampledOrders.slice(0, sampleLimit);
    const itemStats = new Map();
    const pairStats = new Map();
    let analysedCurrentOrders = 0;
    for (const order of orders) {
      const current = new Date(order.createdAt) >= start;
      if (current) analysedCurrentOrders += 1;
      const distinct = new Map();
      for (const line of order.items || []) {
        const name = String(line.productName || "Catalog item").trim();
        const key = line.productId || "name:" + name.toLowerCase();
        const item = itemStats.get(key) || {
          productId: line.productId || null, name, category: line.product?.category?.name || null,
          currentUnits: 0, previousUnits: 0, currentOrders: new Set(),
        };
        if (current) { item.currentUnits += Number(line.quantity || 0); item.currentOrders.add(order.id); }
        else item.previousUnits += Number(line.quantity || 0);
        if (!item.category && line.product?.category?.name) item.category = line.product.category.name;
        itemStats.set(key, item);
        if (current) distinct.set(key, name);
      }
      if (current) {
        const keys = [...distinct.keys()].sort().slice(0, 20);
        for (let left = 0; left < keys.length; left += 1) {
          for (let right = left + 1; right < keys.length; right += 1) {
            const pairKey = keys[left] + "\\u001f" + keys[right];
            const pair = pairStats.get(pairKey) || { items: [distinct.get(keys[left]), distinct.get(keys[right])], ordersTogether: 0 };
            pair.ordersTogether += 1;
            pairStats.set(pairKey, pair);
          }
        }
      }
    }
    const topItems = [...itemStats.values()].filter((item) => item.currentUnits > 0).map((item) => ({
      productId: item.productId, name: item.name, category: item.category,
      unitsSold: Number(item.currentUnits.toFixed(3)), orders: item.currentOrders.size,
      previousUnitsSold: Number(item.previousUnits.toFixed(3)),
      trendPercent: item.previousUnits > 0 ? ((item.currentUnits - item.previousUnits) / item.previousUnits) * 100 : null,
      newlyPopular: item.previousUnits === 0 && item.currentUnits >= 3,
    })).sort((a, b) => b.unitsSold - a.unitsSold).slice(0, 5);
    const trendingItems = topItems.filter((item) =>
      item.newlyPopular || (item.trendPercent !== null && item.unitsSold >= 2 && item.trendPercent >= 25))
      .sort((a, b) => Number(b.newlyPopular) - Number(a.newlyPopular) || (b.trendPercent || 0) - (a.trendPercent || 0))
      .slice(0, 5);
    const combos = [...pairStats.values()].filter((pair) => pair.ordersTogether >= 2)
      .map((pair) => ({
        ...pair,
        sampleOrderSharePercent: analysedCurrentOrders ? pair.ordersTogether / analysedCurrentOrders * 100 : 0,
      })).sort((a, b) => b.ordersTogether - a.ordersTogether).slice(0, 3);
    const recommendations = [];
    if (combos.length) recommendations.push({
      type: "COMBO", title: "Test a " + combos[0].items.join(" + ") + " combo",
      reason: "These items appeared together in " + combos[0].ordersTogether + " completed orders in the analysed sample.",
      action: "Create a bundle and measure take-up and average order value.", view: "products",
    });
    if (trendingItems.length) recommendations.push({
      type: "TREND", title: "Give " + trendingItems[0].name + " more visibility",
      reason: trendingItems[0].newlyPopular
        ? "It sold " + trendingItems[0].unitsSold + " units and had no sampled sales in the comparison period."
        : "Its sampled unit sales increased " + trendingItems[0].trendPercent.toFixed(0) + "% compared with the previous period.",
      action: "Feature it in your storefront and compare subsequent sales.", view: "products",
    });
    const categoryLeader = topItems.find((item) => item.category);
    if (categoryLeader) recommendations.push({
      type: "NEW_ITEM", title: "Test a new item in " + categoryLeader.category,
      reason: categoryLeader.name + " is the strongest sampled seller in this category (" + categoryLeader.unitsSold + " units).",
      action: "Try a complementary item or variation, then compare sales before expanding.", view: "products",
    });
    const repeatPurchaseRate = purchasingCustomers ? repeatPurchasers / purchasingCustomers * 100 : 0;
    if (purchasingCustomers >= 5 && repeatPurchaseRate < 25) recommendations.push({
      type: "RETENTION", title: "Create a reason for customers to return",
      reason: "Only " + repeatPurchaseRate.toFixed(0) + "% of customers who purchased in this period ordered more than once in the period.",
      action: "Review repeat and at-risk segments; contact customers only with marketing consent.", view: "crm",
    });
    const completedOrderCount = revenueByCurrency.reduce((sum, row) => sum + row.orderCount, 0);
    if (!completedOrderCount) recommendations.push({
      type: "DATA", title: "Record completed sales to unlock insights",
      reason: "Smart AI needs completed orders and item details to identify buying patterns.",
      action: "Record sales with item details and mark orders completed accurately.", view: "orders",
    });
    else if (analysedCurrentOrders < 5) recommendations.push({
      type: "DATA", title: "Build a stronger sales sample",
      reason: "Only " + analysedCurrentOrders + " recent completed orders are available for item analysis.",
      action: "Continue recording sales with item details to improve insights.", view: "orders",
    });
    return {
      periodDays: query.days, periodStart: start, periodEnd: now, previousPeriodStart: previousStart,
      completedOrderCount, revenueByCurrency,
      customers: { purchasingCustomers, repeatPurchasers, repeatPurchaseRate, firstTimeBuyers },
      topItems, trendingItems, combos, recommendations: recommendations.slice(0, 4),
      sample: { analysedCompletedOrders: orders.length, analysedCurrentOrders, limit: sampleLimit, limitReached },
    };
  }));

  app.get("/api/v1/businesses/:businessId/dashboard/summary", tenantRoute(roles.read, async ({ context }) => {
    const businessId = context.businessId;
    const [productCount, customerCount, orderCount, completedOrders, inventory] = await Promise.all([
      prisma.product.count({ where: { businessId, status: "ACTIVE" } }),
      prisma.customer.count({ where: { businessId } }),
      prisma.order.count({ where: { businessId } }),
      prisma.order.aggregate({ where: { businessId, status: "COMPLETED" }, _sum: { total: true }, _count: { _all: true } }),
      prisma.inventoryItem.findMany({ where: { businessId }, select: { quantity: true, lowStockAt: true } }),
    ]);
    const lowStockItems = inventory.filter((item) => item.lowStockAt !== null && Number(item.quantity) <= Number(item.lowStockAt)).length;
    return {
      productCount, customerCount, orderCount, inventoryCount: inventory.length, lowStockItems,
      completedOrderCount: completedOrders._count._all,
      completedSalesTotal: Number(completedOrders._sum.total ?? 0),
    };
  }));

  // Revenue and retention metrics are derived from completed orders only.
  // Currency buckets remain separate; campaign conversion revenue is not inferred
  // because this release has delivery tracking but no click/order attribution.
  app.get("/api/v1/businesses/:businessId/analytics/overview",
    tenantRoute(roles.read, async ({ context, request, reply }) => {
      const query = parse(z.object({
        days: z.coerce.number().int().refine((value) => [7, 30, 90].includes(value)).default(30),
      }).strict(), request.query);
      if (!query) return sendError(reply, 400, "invalid_query");

      const now = new Date();
      const periodStart = new Date(now.getTime() - query.days * 86400000);
      const previousPeriodStart = new Date(periodStart.getTime() - query.days * 86400000);
      const businessId = context.businessId;
      const completedBase = { businessId, status: "COMPLETED" };
      const periodWhere = { ...completedBase, createdAt: { gte: periodStart, lte: now } };
      const previousWhere = { ...completedBase, createdAt: { gte: previousPeriodStart, lt: periodStart } };

      const [
        currentRevenueGroups,
        previousRevenueGroups,
        periodCustomerGroups,
        firstPurchaseGroups,
        lifetimeCustomerGroups,
        totalCustomers,
        campaignStats,
        campaignClickStats,
        campaignConversionGroups,
        campaignConvertedCustomers,
        campaignRedemptionStats,
        campaignDiscountGroups,
        loyaltyAccounts,
        loyaltyTransactionGroups,
        activeLoyaltyAccounts,
      ] = await Promise.all([
        prisma.order.groupBy({
          by: ["currency"], where: periodWhere,
          _sum: { total: true }, _count: { _all: true },
        }),
        prisma.order.groupBy({
          by: ["currency"], where: previousWhere,
          _sum: { total: true }, _count: { _all: true },
        }),
        prisma.order.groupBy({
          by: ["customerId"],
          where: { ...periodWhere, customerId: { not: null } },
          _count: { _all: true },
        }),
        prisma.order.groupBy({
          by: ["customerId"],
          where: { ...completedBase, customerId: { not: null } },
          _min: { createdAt: true },
        }),
        prisma.order.groupBy({
          by: ["customerId", "currency"],
          where: { ...completedBase, customerId: { not: null } },
          _sum: { total: true }, _count: { _all: true },
        }),
        prisma.customer.count({ where: { businessId } }),
        prisma.marketingCampaignDelivery.aggregate({
          where: { businessId, startedAt: { gte: periodStart, lte: now } },
          _count: { _all: true },
          _sum: { audienceCount: true, sentCount: true, failedCount: true, skippedCount: true },
        }),
        prisma.campaignAttribution.aggregate({
          where: { businessId, sentAt: { not: null }, clickedAt: { gte: periodStart, lte: now } },
          _count: { _all: true },
          _sum: { clickCount: true },
        }),
        prisma.order.groupBy({
          by: ["currency"],
          where: {
            businessId, status: "COMPLETED",
            campaignAttribution: { is: { businessId, sentAt: { not: null }, clickedAt: { gte: periodStart, lte: now } } },
          },
          _sum: { total: true },
          _count: { _all: true },
        }),
        prisma.campaignAttribution.count({
          where: {
            businessId, sentAt: { not: null }, clickedAt: { gte: periodStart, lte: now },
            orders: { some: { status: "COMPLETED" } },
          },
        }),
        prisma.campaignOfferRedemption.groupBy({
          by: ["status"],
          where: { businessId, reservedAt: { gte: periodStart, lte: now } },
          _count: { _all: true },
        }),
        prisma.campaignOfferRedemption.groupBy({
          by: ["currency"],
          where: { businessId, status: "REDEEMED", redeemedAt: { gte: periodStart, lte: now } },
          _sum: { discountAmount: true },
          _count: { _all: true },
        }),
        prisma.loyaltyAccount.aggregate({
          where: { businessId },
          _count: { _all: true },
          _sum: { balance: true },
        }),
        prisma.loyaltyTransaction.groupBy({
          by: ["type"],
          where: { businessId, createdAt: { gte: periodStart, lte: now } },
          _sum: { pointsChange: true },
          _count: { _all: true },
        }),
        prisma.loyaltyTransaction.groupBy({
          by: ["accountId"],
          where: { businessId, createdAt: { gte: periodStart, lte: now } },
          _count: { _all: true },
        }),
      ]);

      const previousByCurrency = new Map(previousRevenueGroups.map((group) => [
        group.currency, Number(group._sum?.total ?? 0),
      ]));
      const lifetimeRevenueByCurrency = {};
      const customerCountsByCurrency = {};
      for (const group of lifetimeCustomerGroups) {
        if (!group.customerId) continue;
        const currency = group.currency || "USD";
        lifetimeRevenueByCurrency[currency] =
          (lifetimeRevenueByCurrency[currency] || 0) + Number(group._sum?.total ?? 0);
        customerCountsByCurrency[currency] = (customerCountsByCurrency[currency] || 0) + 1;
      }
      const currencyKeys = new Set([
        ...currentRevenueGroups.map((group) => group.currency),
        ...previousRevenueGroups.map((group) => group.currency),
        ...Object.keys(lifetimeRevenueByCurrency),
      ]);
      const revenueByCurrency = [...currencyKeys].sort().map((currency) => {
        const current = currentRevenueGroups.find((group) => group.currency === currency);
        const revenue = Number(current?._sum?.total ?? 0);
        const previousRevenue = previousByCurrency.get(currency) || 0;
        const orderCount = current?._count?._all ?? 0;
        const lifetimeRevenue = lifetimeRevenueByCurrency[currency] || 0;
        const lifetimeCustomerCount = customerCountsByCurrency[currency] || 0;
        return {
          currency,
          revenue,
          orderCount,
          averageOrderValue: orderCount ? revenue / orderCount : 0,
          previousRevenue,
          revenueChangePercent: previousRevenue > 0
            ? ((revenue - previousRevenue) / previousRevenue) * 100
            : null,
          lifetimeRevenue,
          averageLifetimeCustomerValue: lifetimeCustomerCount
            ? lifetimeRevenue / lifetimeCustomerCount
            : 0,
          lifetimeCustomerCount,
        };
      });

      const periodPurchasers = periodCustomerGroups.length;
      const repeatPurchasers = periodCustomerGroups.filter((group) => (group._count?._all ?? 0) >= 2).length;
      const firstTimeBuyers = firstPurchaseGroups.filter((group) => {
        const firstPurchaseAt = group._min?.createdAt;
        return firstPurchaseAt && firstPurchaseAt >= periodStart && firstPurchaseAt <= now;
      }).length;
      const campaignAudience = campaignStats._sum?.audienceCount ?? 0;
      const campaignSent = campaignStats._sum?.sentCount ?? 0;
      const campaignUniqueClicks = campaignClickStats._count?._all ?? 0;
      const campaignClickCount = campaignClickStats._sum?.clickCount ?? 0;
      const campaignConvertedOrders = campaignConversionGroups.reduce(
        (total, group) => total + (group._count?._all ?? 0), 0,
      );
      const campaignAttributedRevenueByCurrency = campaignConversionGroups.map((group) => ({
        currency: group.currency,
        revenue: Number(group._sum?.total ?? 0),
        orderCount: group._count?._all ?? 0,
      }));
      const redemptionsByStatus = new Map(campaignRedemptionStats.map((group) => [group.status, group._count?._all ?? 0]));
      const campaignDiscountsAppliedByCurrency = campaignDiscountGroups.map((group) => ({
        currency: group.currency,
        discountAmount: Number(group._sum?.discountAmount ?? 0),
        redemptionCount: group._count?._all ?? 0,
      }));
      const loyaltyByType = new Map(loyaltyTransactionGroups.map((group) => [
        group.type,
        { points: Number(group._sum?.pointsChange ?? 0), count: group._count?._all ?? 0 },
      ]));
      const activeLoyaltyCount = activeLoyaltyAccounts.length;
      const outstandingPoints = Number(loyaltyAccounts._sum?.balance ?? 0);

      return {
        periodDays: query.days,
        periodStart,
        periodEnd: now,
        previousPeriodStart,
        revenueByCurrency,
        customers: {
          totalCustomers,
          purchasingCustomers: periodPurchasers,
          repeatPurchasers,
          repeatPurchaseRate: periodPurchasers ? (repeatPurchasers / periodPurchasers) * 100 : 0,
          firstTimeBuyers,
          firstTimeBuyerRate: periodPurchasers ? (firstTimeBuyers / periodPurchasers) * 100 : 0,
        },
        campaigns: {
          campaignCount: campaignStats._count?._all ?? 0,
          audienceCount: campaignAudience,
          sentCount: campaignSent,
          failedCount: campaignStats._sum?.failedCount ?? 0,
          skippedCount: campaignStats._sum?.skippedCount ?? 0,
          deliveryRate: campaignAudience ? (campaignSent / campaignAudience) * 100 : 0,
          uniqueClicks: campaignUniqueClicks,
          clickCount: campaignClickCount,
          convertedCustomers: campaignConvertedCustomers,
          convertedOrders: campaignConvertedOrders,
          conversionRate: campaignUniqueClicks ? (campaignConvertedCustomers / campaignUniqueClicks) * 100 : 0,
          attributedRevenueByCurrency: campaignAttributedRevenueByCurrency,
          reservedOffers: redemptionsByStatus.get("RESERVED") ?? 0,
          redeemedOffers: redemptionsByStatus.get("REDEEMED") ?? 0,
          releasedOffers: redemptionsByStatus.get("RELEASED") ?? 0,
          discountsAppliedByCurrency: campaignDiscountsAppliedByCurrency,
          revenueAttributionAvailable: true,
          attributionWindowDays: 7,
          attributionModel: "LAST_CLICK",
        },
        loyalty: {
          memberCount: loyaltyAccounts._count?._all ?? 0,
          activeMembers: activeLoyaltyCount,
          outstandingPoints,
          pointsEarned: Math.max(0, loyaltyByType.get("EARN")?.points ?? 0),
          pointsRedeemed: Math.abs(Math.min(0, loyaltyByType.get("REDEEM")?.points ?? 0)),
          pointsAdjustedNet: loyaltyByType.get("ADJUST")?.points ?? 0,
          transactions: [...loyaltyByType.entries()].reduce((total, [, stats]) => total + stats.count, 0),
        },
      };
    })
  );

  app.get("/api/v1/businesses/:businessId/profile", tenantRoute(roles.read, async ({ context }) => {
    return prisma.business.findFirst({
      where: { id: context.businessId },
      select: { id: true, name: true, slug: true, type: true, phone: true, email: true, address: true, logoUrl: true, currency: true, timezone: true },
    });
  }));

  app.patch("/api/v1/businesses/:businessId/profile", tenantRoute(roles.admin, async ({ request, context, reply }) => {
    const schema = z.object({
      name: nameSchema.optional(),
      phone: z.string().trim().max(40).nullable().optional(),
      email: z.string().email().max(254).nullable().optional(),
      address: z.string().trim().max(300).nullable().optional(),
      logoUrl: z.string().url().max(2048).refine((value) => {
        try {
          const parsed = new URL(value);
          return parsed.protocol === "https:" && parsed.hostname === "res.cloudinary.com";
        } catch {
          return false;
        }
      }).nullable().optional(),
      currency: z.enum(["USD", "KHR"]).optional(),
      timezone: z.string().min(1).max(80).optional(),
    }).strict();
    const body = parse(schema, request.body);
    if (!body || Object.keys(body).length === 0) return sendError(reply, 400, "invalid_request");
    return prisma.business.update({ where: { id: context.businessId }, data: body,
      select: { id: true, name: true, type: true, phone: true, email: true, address: true, logoUrl: true, currency: true, timezone: true } });
  }));

  app.get("/api/v1/businesses/:businessId/media/config", tenantRoute(roles.read, async () => ({
    enabled: imageStorageConfigured(),
    maxFileBytes: IMAGE_UPLOAD_MAX_BYTES,
    acceptedTypes: IMAGE_CONTENT_TYPES,
    provider: "cloudinary",
  })));

  app.post("/api/v1/businesses/:businessId/media/upload", {
    bodyLimit: IMAGE_UPLOAD_MAX_BYTES,
  }, tenantRoute(roles.write, async ({ request, context, reply }) => {
    if (!imageStorageConfigured()) {
      return sendError(reply, 503, "image_storage_not_configured");
    }
    const purpose = String(request.headers["x-smartbiz-media-purpose"] || "catalog").toLowerCase();
    if (!["catalog", "logo"].includes(purpose)) return sendError(reply, 400, "invalid_image_purpose");
    if (purpose === "logo" && !roles.admin.includes(context.role)) {
      return sendError(reply, 403, "business_admin_required");
    }
    const contentType = String(request.headers["content-type"] || "").split(";")[0].toLowerCase();
    const file = request.body;
    if (!IMAGE_CONTENT_TYPES.includes(contentType) || !Buffer.isBuffer(file)
      || file.length < 1 || file.length > IMAGE_UPLOAD_MAX_BYTES) {
      return sendError(reply, 400, "invalid_image_upload");
    }
    const extension = ({ "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" })[contentType];
    const folder = "smartbiz/" + context.businessId + (purpose === "logo" ? "/branding" : "/catalog");
    const publicId = randomUUID();
    const timestamp = Math.floor(Date.now() / 1000);
    const params = {
      folder,
      overwrite: "false",
      public_id: publicId,
      timestamp: String(timestamp),
    };
    const signatureBase = Object.keys(params).sort().map((key) => String(key) + "=" + String(params[key])).join("&");
    const signature = createHash("sha1")
      .update(signatureBase + imageStorageConfig.apiSecret)
      .digest("hex");
    const uploadBody = new FormData();
    uploadBody.append("file", new Blob([file], { type: contentType }), (purpose === "logo" ? "store-logo." : "catalog-image.") + extension);
    uploadBody.append("api_key", imageStorageConfig.apiKey);
    uploadBody.append("timestamp", String(timestamp));
    uploadBody.append("signature", signature);
    uploadBody.append("folder", folder);
    uploadBody.append("public_id", publicId);
    uploadBody.append("overwrite", "false");
    let cloudinaryResponse;
    try {
      cloudinaryResponse = await fetch(
        "https://api.cloudinary.com/v1_1/" + imageStorageConfig.cloudName + "/image/upload",
        { method: "POST", body: uploadBody },
      );
    } catch {
      return sendError(reply, 502, "image_storage_unavailable");
    }
    if (!cloudinaryResponse.ok) return sendError(reply, 502, "image_upload_failed");
    let uploaded;
    try { uploaded = await cloudinaryResponse.json(); }
    catch { return sendError(reply, 502, "image_upload_failed"); }
    let imageUrl;
    try {
      const parsed = new URL(uploaded.secure_url);
      if (parsed.protocol !== "https:" || parsed.hostname !== "res.cloudinary.com"
        || !parsed.pathname.startsWith("/" + imageStorageConfig.cloudName + "/image/upload/")) {
        return sendError(reply, 502, "invalid_image_storage_response");
      }
      imageUrl = parsed.toString();
    } catch {
      return sendError(reply, 502, "invalid_image_storage_response");
    }
    return reply.code(201).send({ imageUrl, provider: "cloudinary", purpose });
  }));

  app.get("/api/v1/businesses/:businessId/categories", tenantRoute(roles.read, async ({ context }) =>
    prisma.category.findMany({ where: { businessId: context.businessId, isActive: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] })
  ));
  app.post("/api/v1/businesses/:businessId/categories", tenantRoute(roles.write, async ({ request, context, reply }) => {
    const body = parse(z.object({ name: nameSchema, sortOrder: z.number().int().min(0).max(100000).default(0) }).strict(), request.body);
    if (!body) return sendError(reply, 400, "invalid_request");
    const duplicate = await prisma.category.findFirst({
      where: { businessId: context.businessId, name: body.name },
      select: { id: true },
    });
    if (duplicate) return sendError(reply, 409, "category_name_exists");
    return reply.code(201).send(await prisma.category.create({ data: { ...body, businessId: context.businessId } }));
  }));

  app.patch("/api/v1/businesses/:businessId/categories/:categoryId", tenantRoute(roles.write, async ({ request, context, reply }) => {
    const params = parse(z.object({ businessId: idSchema, categoryId: idSchema }).strict(), request.params);
    const body = parse(z.object({
      name: nameSchema.optional(),
      sortOrder: z.number().int().min(0).max(100000).optional(),
    }).strict().refine((value) => Object.keys(value).length > 0), request.body);
    if (!params || !body) return sendError(reply, 400, "invalid_request");
    const current = await prisma.category.findFirst({
      where: { id: params.categoryId, businessId: context.businessId, isActive: true },
      select: { id: true, name: true, sortOrder: true },
    });
    if (!current) return sendError(reply, 404, "category_not_found");
    if (body.name && body.name !== current.name) {
      const duplicate = await prisma.category.findFirst({
        where: { businessId: context.businessId, name: body.name },
        select: { id: true },
      });
      if (duplicate) return sendError(reply, 409, "category_name_exists");
    }
    const updated = await prisma.category.updateMany({
      where: { id: params.categoryId, businessId: context.businessId, isActive: true },
      data: body,
    });
    if (!updated.count) return sendError(reply, 404, "category_not_found");
    return prisma.category.findFirst({
      where: { id: params.categoryId, businessId: context.businessId },
    });
  }));

  app.delete("/api/v1/businesses/:businessId/categories/:categoryId", tenantRoute(roles.write, async ({ request, context, reply }) => {
    const params = parse(z.object({ businessId: idSchema, categoryId: idSchema }).strict(), request.params);
    if (!params) return sendError(reply, 400, "invalid_request");
    const category = await prisma.category.findFirst({
      where: { id: params.categoryId, businessId: context.businessId, isActive: true },
      select: { id: true },
    });
    if (!category) return sendError(reply, 404, "category_not_found");
    const assignedProducts = await prisma.product.count({
      where: { businessId: context.businessId, categoryId: params.categoryId },
    });
    if (assignedProducts > 0) {
      return sendError(reply, 409, "category_has_products", { assignedProducts });
    }
    const archived = await prisma.category.updateMany({
      where: { id: params.categoryId, businessId: context.businessId, isActive: true },
      data: { isActive: false },
    });
    if (!archived.count) return sendError(reply, 404, "category_not_found");
    return reply.code(204).send();
  }));

  app.get("/api/v1/businesses/:businessId/products", tenantRoute(roles.read, async ({ context, request, reply }) => {
    const query = parse(z.object({
      status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
      search: z.string().trim().max(100).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      offset: z.coerce.number().int().min(0).max(1000000).default(0),
    }), request.query);
    if (!query) return sendError(reply, 400, "invalid_query");
    const where = {
      businessId: context.businessId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.search ? { OR: [
        { name: { contains: query.search, mode: "insensitive" } },
        { sku: { contains: query.search, mode: "insensitive" } },
      ] } : {}),
    };
    const [total, records] = await prisma.$transaction([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where, skip: query.offset, take: query.limit,
        orderBy: { createdAt: "desc" },
        include: { category: { select: { id: true, name: true } } },
      }),
    ]);
    reply.header("X-Total-Count", String(total));
    return records;
  }));
  app.post("/api/v1/businesses/:businessId/products", tenantRoute(roles.write, async ({ request, context, reply }) => {
    const body = parse(z.object({
      name: nameSchema, description: z.string().max(2000).optional(), categoryId: idSchema.nullable().optional(),
      sku: z.string().trim().max(80).nullable().optional(), price: moneySchema,
      imageUrl: z.string().url().max(2048).nullable().optional(),
      durationMinutes: z.coerce.number().int().min(5).max(480).nullable().optional(),
      status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).default("DRAFT"),
      trackInventory: z.boolean().default(false),
    }).strict(), request.body);
    if (!body) return sendError(reply, 400, "invalid_request");
    if (body.categoryId) {
      const category = await prisma.category.findFirst({
        where: { id: body.categoryId, businessId: context.businessId, isActive: true },
        select: { id: true },
      });
      if (!category) return sendError(reply, 400, "invalid_category");
    }
    const productLimit = context.entitlements.limits.products;
    if (typeof productLimit === "number" && typeof prisma.product.count === "function" && await prisma.product.count({ where: { businessId: context.businessId } }) >= productLimit) {
      return sendError(reply, 402, "plan_limit_reached", { limit: "products", value: productLimit, action: "upgrade_plan" });
    }
    const business = typeof prisma.business?.findFirst === "function"
      ? await prisma.business.findFirst({ where: { id: context.businessId }, select: { type: true } })
      : null;
    const durationMinutes = body.durationMinutes ?? (["SERVICE", "CLINIC"].includes(business?.type) ? 30 : null);
    return reply.code(201).send(await prisma.product.create({
      data: { ...body, durationMinutes, businessId: context.businessId, price: body.price.toFixed(2) },
    }));
  }));

  app.patch("/api/v1/businesses/:businessId/products/:productId", tenantRoute(roles.write, async ({ request, context, reply }) => {
    const params = parse(z.object({ businessId: idSchema, productId: idSchema }).strict(), request.params);
    const body = parse(z.object({
      name: nameSchema.optional(),
      description: z.string().max(2000).nullable().optional(),
      categoryId: idSchema.nullable().optional(),
      sku: z.string().trim().max(80).nullable().optional(),
      price: moneySchema.optional(),
      imageUrl: z.string().url().max(2048).nullable().optional(),
      durationMinutes: z.coerce.number().int().min(5).max(480).nullable().optional(),
      status: z.enum(["DRAFT", "ACTIVE", "ARCHIVED"]).optional(),
      trackInventory: z.boolean().optional(),
    }).strict().refine((value) => Object.keys(value).length > 0), request.body);
    if (!params || !body) return sendError(reply, 400, "invalid_request");
    const current = await prisma.product.findFirst({
      where: { id: params.productId, businessId: context.businessId },
      select: { id: true },
    });
    if (!current) return sendError(reply, 404, "product_not_found");
    if (body.categoryId) {
      const category = await prisma.category.findFirst({
        where: { id: body.categoryId, businessId: context.businessId, isActive: true },
        select: { id: true },
      });
      if (!category) return sendError(reply, 400, "invalid_category");
    }
    const data = { ...body };
    if (Object.hasOwn(data, "price")) data.price = data.price.toFixed(2);
    const updated = await prisma.product.updateMany({
      where: { id: params.productId, businessId: context.businessId },
      data,
    });
    if (!updated.count) return sendError(reply, 404, "product_not_found");
    return prisma.product.findFirst({
      where: { id: params.productId, businessId: context.businessId },
      include: { category: { select: { id: true, name: true } } },
    });
  }));

  // CRM uses completed orders as purchases; pending and canceled orders do not
  // inflate customer value or repeat-purchase segments.
  app.get("/api/v1/businesses/:businessId/retention-automation",
    tenantRoute(roles.read, async ({ context }) => {
      const config = await prisma.customerRetentionAutomation.findUnique({
        where: { businessId: context.businessId },
      });
      const runs = config ? await prisma.customerRetentionRun.findMany({
        where: { businessId: context.businessId, automationId: config.id },
        take: 10,
        orderBy: { startedAt: "desc" },
        select: {
          id: true, status: true, startedAt: true, finishedAt: true,
          eligibleCount: true, sentCount: true, failedCount: true, skippedCount: true,
          lastError: true, campaign: { select: { id: true, name: true } },
        },
      }) : [];
      return { config, runs };
    })
  );

  app.get("/api/v1/businesses/:businessId/retention-automation/preview",
    tenantRoute(roles.read, async ({ context }) => {
      const config = await prisma.customerRetentionAutomation.findUnique({
        where: { businessId: context.businessId },
        select: { id: true, inactivityDays: true, cooldownDays: true, maxRecipientsPerRun: true },
      });
      const inactivityDays = config?.inactivityDays ?? 30;
      const cooldownDays = config?.cooldownDays ?? 30;
      const now = new Date();
      const inactiveCutoff = new Date(now.getTime() - inactivityDays * 86400000);
      const purchaseGroups = await prisma.order.groupBy({
        by: ["customerId"],
        where: { businessId: context.businessId, status: "COMPLETED", customerId: { not: null } },
        _max: { createdAt: true },
      });
      const lapsedIds = purchaseGroups
        .filter((group) => group.customerId && group._max?.createdAt && group._max.createdAt <= inactiveCutoff)
        .map((group) => group.customerId);
      if (!lapsedIds.length) {
        return {
          inactivityDays, cooldownDays, maxRecipientsPerRun: config?.maxRecipientsPerRun ?? 25,
          lapsedCustomers: 0, optedInCustomers: 0, telegramLinkedCustomers: 0,
          cooldownEligibleCustomers: 0, estimatedRecipients: 0,
        };
      }
      const lapsedWhere = { businessId: context.businessId, id: { in: lapsedIds } };
      const [lapsedCustomers, optedInCustomers, telegramLinkedCustomers, cooldownEligibleCustomers] = await Promise.all([
        prisma.customer.count({ where: lapsedWhere }),
        prisma.customer.count({ where: { ...lapsedWhere, marketingOptIn: true } }),
        prisma.customer.count({ where: { ...lapsedWhere, marketingOptIn: true, telegramId: { not: null } } }),
        config ? prisma.customer.count({
          where: {
            ...lapsedWhere,
            marketingOptIn: true,
            telegramId: { not: null },
            retentionContacts: {
              none: {
                businessId: context.businessId,
                automationId: config.id,
                lastSentAt: { gte: new Date(now.getTime() - cooldownDays * 86400000) },
              },
            },
          },
        }) : prisma.customer.count({
          where: { ...lapsedWhere, marketingOptIn: true, telegramId: { not: null } },
        }),
      ]);
      const dailyLimit = config?.maxRecipientsPerRun ?? 25;
      return {
        inactivityDays, cooldownDays, maxRecipientsPerRun: dailyLimit,
        lapsedCustomers, optedInCustomers, telegramLinkedCustomers,
        cooldownEligibleCustomers,
        estimatedRecipients: Math.min(cooldownEligibleCustomers, dailyLimit),
      };
    })
  );

  app.put("/api/v1/businesses/:businessId/retention-automation",
    tenantRoute(roles.write, async ({ request, context, identity, reply }) => {
      const body = parse(z.object({
        enabled: z.boolean(),
        inactivityDays: z.coerce.number().int().min(14).max(365),
        cooldownDays: z.coerce.number().int().min(7).max(180),
        maxRecipientsPerRun: z.coerce.number().int().min(1).max(100),
        messageTemplate: z.string().trim().min(10).max(1000),
        offerType: z.enum(["PERCENT", "FIXED"]).nullable().default(null),
        discountValue: z.coerce.number().positive().max(100000000).nullable().default(null),
        maxDiscount: z.coerce.number().positive().max(100000000).nullable().default(null),
        offerValidDays: z.coerce.number().int().min(1).max(30).default(7),
      }).strict().refine((value) => {
        if (!value.offerType) return value.discountValue === null && value.maxDiscount === null;
        if (value.discountValue === null || value.discountValue <= 0) return false;
        if (value.offerType === "PERCENT" && value.discountValue > 100) return false;
        if (value.offerType === "FIXED" && value.maxDiscount !== null) return false;
        return true;
      }), request.body);
      if (!body) return sendError(reply, 400, "invalid_request");
      if (body.enabled && (typeof sendTelegramMessage !== "function" || getTelegramStatus() !== "running")) {
        return sendError(reply, 503, "telegram_delivery_unavailable");
      }
      if (body.enabled && !publicTrackingOrigin) {
        return sendError(reply, 503, "campaign_tracking_not_configured");
      }
      const actor = await prisma.user.findUnique({
        where: { telegramId: BigInt(identity.telegramId) }, select: { id: true },
      });
      if (!actor) return sendError(reply, 401, "unauthorized");
      const existing = await prisma.customerRetentionAutomation.findUnique({
        where: { businessId: context.businessId },
        select: { id: true, enabled: true, nextRunAt: true, createdByUserId: true },
      });
      const nextRunAt = !body.enabled ? null
        : !existing?.enabled || !existing.nextRunAt
          ? new Date(Date.now() + 60000)
          : existing.nextRunAt;
      const data = {
        ...body,
        discountValue: body.discountValue === null ? null : body.discountValue.toFixed(2),
        maxDiscount: body.maxDiscount === null ? null : body.maxDiscount.toFixed(2),
        nextRunAt,
        updatedByUserId: actor.id,
      };
      return reply.code(existing ? 200 : 201).send(await prisma.customerRetentionAutomation.upsert({
        where: { businessId: context.businessId },
        create: { ...data, businessId: context.businessId, createdByUserId: actor.id },
        update: data,
      }));
    })
  );

  app.post("/api/v1/businesses/:businessId/retention-automation/run-now",
    tenantRoute(roles.write, async ({ context, reply }) => {
      if (typeof runRetentionAutomation !== "function") return sendError(reply, 503, "retention_runner_unavailable");
      const config = await prisma.customerRetentionAutomation.findUnique({
        where: { businessId: context.businessId },
        select: { id: true, enabled: true },
      });
      if (!config?.enabled) return sendError(reply, 409, "retention_automation_disabled");
      const result = await runRetentionAutomation(config.id, { force: true });
      if (["UNAVAILABLE", "ALREADY_RUNNING"].includes(result.status)) return sendError(reply, 503, "retention_runner_unavailable");
      if (["NOT_DUE", "NOT_CLAIMED"].includes(result.status)) return sendError(reply, 409, "retention_run_not_claimed");
      return reply.code(200).send(result);
    })
  );

  app.get("/api/v1/businesses/:businessId/crm/summary", tenantRoute(roles.read, async ({ context }) => {
    const [totalCustomers, purchaseGroups] = await Promise.all([
      prisma.customer.count({ where: { businessId: context.businessId } }),
      prisma.order.groupBy({
        by: ["customerId", "currency"],
        where: { businessId: context.businessId, status: "COMPLETED", customerId: { not: null } },
        _sum: { total: true },
        _count: { _all: true },
        _max: { createdAt: true },
      }),
    ]);
    const purchaseStats = crmPurchaseStats(purchaseGroups);
    return {
      totalCustomers,
      neverPurchased: Math.max(0, totalCustomers - purchaseStats.purchasingCustomers),
      repeatCustomers: purchaseStats.repeatCustomers,
      newCustomers: purchaseStats.newCustomers,
      atRiskCustomers: purchaseStats.atRiskCustomers,
      purchasingCustomers: purchaseStats.purchasingCustomers,
      attributedSalesByCurrency: purchaseStats.attributedSalesByCurrency,
      recencyWindowDays: CRM_RECENCY_DAYS,
    };
  }));

  app.get("/api/v1/businesses/:businessId/crm/customers", tenantRoute(roles.read, async ({ context, request, reply }) => {
    const query = parse(z.object({
      search: z.string().trim().max(100).optional(),
      segment: z.enum(crmSegments).default("ALL"),
      limit: z.coerce.number().int().min(1).max(100).default(100),
    }).strict(), request.query);
    if (!query) return sendError(reply, 400, "invalid_query");

    const purchaseGroups = await prisma.order.groupBy({
      by: ["customerId", "currency"],
      where: { businessId: context.businessId, status: "COMPLETED", customerId: { not: null } },
      _sum: { total: true },
      _count: { _all: true },
      _max: { createdAt: true },
    });
    const purchasesByCustomer = groupCustomerPurchases(purchaseGroups);
    const purchasedCustomerIds = [...purchasesByCustomer.keys()];
    const segmentCustomerIds = query.segment === "ALL" ? null
      : query.segment === "NO_PURCHASE"
        ? { notIn: purchasedCustomerIds }
        : { in: [...purchasesByCustomer]
          .filter(([, stats]) => crmSegment(stats.completedOrderCount, stats.lastPurchaseAt) === query.segment)
          .map(([customerId]) => customerId) };
    const customerWhere = {
      businessId: context.businessId,
      ...(segmentCustomerIds ? { id: segmentCustomerIds } : {}),
      ...(query.search ? { OR: [
        { displayName: { contains: query.search, mode: "insensitive" } },
        { firstName: { contains: query.search, mode: "insensitive" } },
        { lastName: { contains: query.search, mode: "insensitive" } },
        { phone: { contains: query.search } },
        { email: { contains: query.search, mode: "insensitive" } },
      ] } : {}),
    };
    const customers = await prisma.customer.findMany({
      where: customerWhere,
      take: query.limit,
      orderBy: { createdAt: "desc" },
      include: {
        orders: {
          where: { businessId: context.businessId, status: "COMPLETED" },
          take: 5,
          orderBy: { createdAt: "desc" },
          select: {
            id: true, orderNumber: true, total: true, currency: true, createdAt: true,
            items: { select: { productName: true, quantity: true } },
          },
        },
      },
    });

    const now = Date.now();
    const records = customers.map((customer) => {
      const purchases = purchasesByCustomer.get(customer.id);
      const completedOrderCount = purchases?.completedOrderCount ?? 0;
      const lastPurchaseAt = purchases?.lastPurchaseAt ?? null;
      const segment = crmSegment(completedOrderCount, lastPurchaseAt, now);
      const daysSinceLastPurchase = lastPurchaseAt
        ? Math.max(0, Math.floor((now - new Date(lastPurchaseAt).getTime()) / 86400000))
        : null;
      return {
        id: customer.id,
        displayName: customer.displayName,
        firstName: customer.firstName,
        lastName: customer.lastName,
        phone: customer.phone,
        email: customer.email,
        notes: customer.notes,
        createdAt: customer.createdAt,
        completedOrderCount,
        lifetimeValueByCurrency: purchases?.lifetimeValueByCurrency ?? {},
        lastPurchaseAt,
        daysSinceLastPurchase,
        segment,
        recentPurchases: customer.orders,
      };
    });
    return records;
  }));

  app.get("/api/v1/businesses/:businessId/customers", tenantRoute(roles.read, async ({ context, request, reply }) => {
    const q = parse(z.object({
      search: z.string().trim().max(100).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      offset: z.coerce.number().int().min(0).max(1000000).default(0),
    }), request.query);
    if (!q) return sendError(reply, 400, "invalid_query");
    const where = { businessId: context.businessId, ...(q.search ? { OR: [
      { displayName: { contains: q.search, mode: "insensitive" } },
      { phone: { contains: q.search } },
      { email: { contains: q.search, mode: "insensitive" } },
    ] } : {}) };
    const [total, customers] = await prisma.$transaction([
      prisma.customer.count({ where }),
      prisma.customer.findMany({
        where, skip: q.offset, take: q.limit, orderBy: { createdAt: "desc" },
        include: { membershipCard: { select: { memberNumber: true, status: true } } },
      }),
    ]);
    reply.header("X-Total-Count", String(total));
    return customers.map(({ telegramId, ...customer }) => ({
      ...customer, telegramLinked: telegramId !== null,
    }));
  }));
  app.post("/api/v1/businesses/:businessId/customers", tenantRoute(roles.write, async ({ request, context, reply }) => {
    const body = parse(z.object({
      firstName: z.string().trim().max(100).optional(), lastName: z.string().trim().max(100).optional(),
      displayName: z.string().trim().max(160).optional(), phone: z.string().trim().max(40).optional(),
      email: z.string().email().max(254).optional(), notes: z.string().max(2000).optional(),
      marketingOptIn: z.boolean().optional(),
    }).strict(), request.body);
    if (!body || !Object.keys(body).length) return sendError(reply, 400, "invalid_request");
    const customerLimit = context.entitlements.limits.customers;
    if (typeof customerLimit === "number" && typeof prisma.customer.count === "function" && await prisma.customer.count({ where: { businessId: context.businessId } }) >= customerLimit) {
      return sendError(reply, 402, "plan_limit_reached", { limit: "customers", value: customerLimit, action: "upgrade_plan" });
    }
    const marketingOptIn = body.marketingOptIn === true;
    const customerData = {
      ...body, businessId: context.businessId, marketingOptIn,
      marketingConsentUpdatedAt: marketingOptIn ? new Date() : null,
    };
    const customer = typeof prisma.$transaction === "function"
      ? await prisma.$transaction(async (tx) => {
          const created = await tx.customer.create({ data: customerData });
          await createSmartEventOutbox(tx, { businessId: context.businessId, eventKey: "customer:" + created.id + ":created", eventType: "CUSTOMER_CREATED", title: "New customer added", body: created.displayName || created.firstName || "A new customer record was created", metadata: { customerId: created.id } });
          return created;
        })
      : await prisma.customer.create({ data: customerData });
    return reply.code(201).send(customer);
  }));

  app.patch("/api/v1/businesses/:businessId/customers/:customerId/marketing-consent",
    tenantRoute(roles.write, async ({ request, context, reply }) => {
      const customerId = parse(idSchema, request.params.customerId);
      const body = parse(z.object({ marketingOptIn: z.boolean() }).strict(), request.body);
      if (!customerId || !body) return sendError(reply, 400, "invalid_request");
      const customer = await prisma.customer.findFirst({
        where: { id: customerId, businessId: context.businessId },
        select: { id: true },
      });
      if (!customer) return sendError(reply, 404, "customer_not_found");
      return prisma.customer.update({
        where: { businessId_id: { businessId: context.businessId, id: customerId } },
        data: {
          marketingOptIn: body.marketingOptIn,
          marketingConsentUpdatedAt: body.marketingOptIn ? new Date() : null,
        },
      });
    })
  );
  app.post("/api/v1/businesses/:businessId/customers/:customerId/telegram-link",
    tenantRoute(roles.write, async ({ request, context, identity, reply }) => {
      const customerId = parse(idSchema, request.params.customerId);
      if (!customerId) return sendError(reply, 400, "invalid_request");
      const username = String(getTelegramBotUsername() || "").replace(/^@/, "");
      if (!username) return sendError(reply, 503, "telegram_bot_not_ready");
      const customer = await prisma.customer.findFirst({
        where: { id: customerId, businessId: context.businessId },
        select: { id: true, marketingOptIn: true, telegramId: true },
      });
      if (!customer) return sendError(reply, 404, "customer_not_found");
      if (!customer.marketingOptIn) return sendError(reply, 409, "marketing_consent_required");
      if (customer.telegramId !== null) return sendError(reply, 409, "telegram_already_linked");

      const actor = await prisma.user.findUnique({
        where: { telegramId: BigInt(identity.telegramId) }, select: { id: true },
      });
      if (!actor) return sendError(reply, 401, "unauthorized");
      const token = randomBytes(24).toString("base64url");
      const tokenHash = createHash("sha256").update(token).digest("hex");
      const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
      await prisma.customerTelegramLink.create({
        data: {
          businessId: context.businessId,
          customerId,
          tokenHash,
          expiresAt,
          createdByUserId: actor.id,
        },
      });
      return reply.code(201).send({
        startUrl: `https://t.me/${username}?start=link_${token}`,
        expiresAt,
        singleUse: true,
      });
    })
  );

  app.get("/api/v1/businesses/:businessId/orders", tenantRoute(roles.read, async ({ context, request, reply }) => {
    const q = parse(z.object({
      search: z.string().trim().max(100).optional(),
      status: z.enum(["PENDING", "CONFIRMED", "PREPARING", "READY", "COMPLETED", "CANCELED"]).optional(),
      from: z.string().datetime({ offset: true }).optional(),
      to: z.string().datetime({ offset: true }).optional(),
      limit: z.coerce.number().int().min(1).max(100).default(20),
      offset: z.coerce.number().int().min(0).max(1000000).default(0),
    }).refine((v) => !v.from || !v.to || new Date(v.from) <= new Date(v.to)), request.query);
    if (!q) return sendError(reply, 400, "invalid_query");
    const where = {
      businessId: context.businessId,
      ...(q.status ? { status: q.status } : {}),
      ...(q.search ? { OR: [
        { orderNumber: { contains: q.search, mode: "insensitive" } },
        { customer: { displayName: { contains: q.search, mode: "insensitive" } } },
        { customer: { phone: { contains: q.search } } },
      ] } : {}),
      ...(q.from || q.to ? { createdAt: {
        ...(q.from ? { gte: new Date(q.from) } : {}),
        ...(q.to ? { lte: new Date(q.to) } : {}),
      } } : {}),
    };
    const [total, orders] = await prisma.$transaction([
      prisma.order.count({ where }),
      prisma.order.findMany({
      where, skip: q.offset, take: q.limit,
      include: {
        items: true,
        offerRedemption: {
          select: {
            status: true, discountAmount: true, currency: true,
            campaign: { select: { name: true } },
          },
        },
        statusHistory: {
          take: 10,
          orderBy: { createdAt: "desc" },
          select: {
            previousStatus: true, newStatus: true, createdAt: true,
            changedBy: { select: { firstName: true, lastName: true, username: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
      })
    ]);
    reply.header("X-Total-Count", String(total));
    return orders;
  }));

  app.post("/api/v1/businesses/:businessId/orders", tenantRoute(roles.write, async ({ request, context, reply }) => {
    const body = parse(z.object({
      customerId: idSchema.nullable().optional(),
      campaignId: idSchema.optional(),
      customerNote: z.string().max(1000).optional(),
      items: z.array(z.object({ productId: idSchema, quantity: z.coerce.number().finite().positive().max(100000) }).strict()).min(1).max(100),
    }).strict(), request.body);
    if (!body) return sendError(reply, 400, "invalid_request");
    const created = await prisma.$transaction(async (tx) => {
      const business = await tx.business.findUnique({
        where: { id: context.businessId },
        select: { currency: true },
      });
      if (!business) throw Object.assign(new Error("Business not found."), { code: "P2003" });
      if (body.customerId) {
        const customer = await tx.customer.findFirst({ where: { id: body.customerId, businessId: context.businessId }, select: { id: true } });
        if (!customer) throw Object.assign(new Error("Invalid customer"), { code: "P2003" });
      }
      const ids = [...new Set(body.items.map((item) => item.productId))];
      const products = await tx.product.findMany({ where: { businessId: context.businessId, id: { in: ids }, status: "ACTIVE" } });
      if (products.length !== ids.length) throw Object.assign(new Error("Invalid product"), { code: "P2003" });
      const byId = new Map(products.map((product) => [product.id, product]));
      const items = body.items.map((item) => {
        const product = byId.get(item.productId);
        const unitPrice = Number(product.price);
        return { businessId: context.businessId, productId: product.id, productName: product.name,
          quantity: item.quantity.toFixed(3), unitPrice: unitPrice.toFixed(2),
          lineTotal: (unitPrice * item.quantity).toFixed(2) };
      });
      const subtotal = Math.round((items.reduce((sum, item) => sum + Number(item.lineTotal), 0) + Number.EPSILON) * 100) / 100;
      let discount = 0;
      let campaignAttributionId = null;
      let offerCampaign = null;
      if (body.campaignId) {
        if (!body.customerId) {
          throw Object.assign(new Error("A linked customer is required to redeem this offer."), { code: "OFFER_NOT_ELIGIBLE" });
        }
        const now = new Date();
        const touch = await tx.campaignAttribution.findFirst({
          where: {
            businessId: context.businessId,
            campaignId: body.campaignId,
            customerId: body.customerId,
            sentAt: { not: null },
            clickedAt: { not: null },
            attributionExpiresAt: { gte: now },
          },
          include: { campaign: true },
          orderBy: { clickedAt: "desc" },
        });
        offerCampaign = touch?.campaign ?? null;
        if (!touch || !offerCampaign?.offerType || !offerCampaign.discountValue
          || (offerCampaign.offerValidUntil && offerCampaign.offerValidUntil <= now)) {
          throw Object.assign(new Error("This customer does not have a valid offer for this order."), { code: "OFFER_NOT_ELIGIBLE" });
        }
        const existingRedemption = await tx.campaignOfferRedemption.findUnique({
          where: { businessId_campaignId_customerId: {
            businessId: context.businessId, campaignId: body.campaignId, customerId: body.customerId,
          } },
          select: { id: true, status: true },
        });
        if (existingRedemption && existingRedemption.status !== "RELEASED") {
          throw Object.assign(new Error("This customer has already reserved or redeemed this offer."), { code: "OFFER_ALREADY_USED" });
        }
        if (offerCampaign.maxRedemptions !== null) {
          const used = await tx.campaignOfferRedemption.count({
            where: { businessId: context.businessId, campaignId: body.campaignId, status: { in: ["RESERVED", "REDEEMED"] } },
          });
          if (used >= offerCampaign.maxRedemptions) {
            throw Object.assign(new Error("This campaign has reached its redemption limit."), { code: "OFFER_REDEMPTION_LIMIT" });
          }
        }
        const value = Number(offerCampaign.discountValue);
        if (!Number.isFinite(value) || value <= 0
          || (offerCampaign.offerType === "PERCENT" && value > 100)) {
          throw Object.assign(new Error("Campaign discount configuration is invalid."), { code: "OFFER_INVALID_VALUE" });
        }
        if (offerCampaign.offerType === "PERCENT") {
          discount = subtotal * value / 100;
          if (offerCampaign.maxDiscount !== null && offerCampaign.maxDiscount !== undefined) {
            discount = Math.min(discount, Number(offerCampaign.maxDiscount));
          }
        } else if (offerCampaign.offerType === "FIXED") {
          discount = value;
        } else {
          throw Object.assign(new Error("Campaign discount type is invalid."), { code: "OFFER_INVALID_VALUE" });
        }
        discount = Math.min(subtotal, Math.round((discount + Number.EPSILON) * 100) / 100);
        if (!Number.isFinite(discount) || discount <= 0) {
          throw Object.assign(new Error("Campaign discount must be greater than zero."), { code: "OFFER_INVALID_VALUE" });
        }
        campaignAttributionId = touch.id;
      }
      const total = Math.max(0, Math.round((subtotal - discount + Number.EPSILON) * 100) / 100);
      const orderNumber = `SB-${Date.now().toString(36).toUpperCase()}-${randomUUID().slice(0, 5).toUpperCase()}`;
      const createdOrder = await tx.order.create({
        data: {
          // Use Prisma's checked relation inputs consistently. The composite
          // tenant keys ensure every connected record belongs to this business.
          business: { connect: { id: context.businessId } },
          customer: body.customerId
            ? { connect: { businessId_id: { businessId: context.businessId, id: body.customerId } } }
            : undefined,
          customerNote: body.customerNote,
          orderNumber, currency: business.currency, subtotal: subtotal.toFixed(2), discount: discount.toFixed(2), total: total.toFixed(2),
          ...(campaignAttributionId ? {
            campaignAttribution: { connect: { businessId_id: { businessId: context.businessId, id: campaignAttributionId } } },
          } : {}),
          statusHistory: {
            create: {
              previousStatus: null,
              newStatus: "PENDING",
              changedByUserId: context.userId,
            },
          },
          items: {
            create: items.map(({ productId, productName, quantity, unitPrice, lineTotal }) => ({
              productName, quantity, unitPrice, lineTotal,
              product: {
                connect: {
                  businessId_id: { businessId: context.businessId, id: productId },
                },
              },
            })),
          },
        }, include: {
          items: true,
          statusHistory: {
            orderBy: { createdAt: "desc" },
            select: { previousStatus: true, newStatus: true, createdAt: true },
          },
        },
      });
      await createSmartEventOutbox(tx, { businessId: context.businessId, eventKey: "order:" + createdOrder.id + ":created", eventType: "ORDER_CREATED", title: "New order received", body: (createdOrder.orderNumber || createdOrder.id) + " · " + createdOrder.currency + " " + Number(createdOrder.total).toFixed(2), metadata: { orderId: createdOrder.id } });
      if (campaignAttributionId && offerCampaign) {
        const redemptionData = {
          businessId: context.businessId,
          campaignId: body.campaignId,
          attributionId: campaignAttributionId,
          customerId: body.customerId,
          orderId: createdOrder.id,
          currency: business.currency,
          discountAmount: discount.toFixed(2),
          status: "RESERVED",
          reservedAt: new Date(),
          redeemedAt: null,
          releasedAt: null,
        };
        await tx.campaignOfferRedemption.upsert({
          where: { businessId_campaignId_customerId: {
            businessId: context.businessId, campaignId: body.campaignId, customerId: body.customerId,
          } },
          create: redemptionData,
          update: {
            attributionId: campaignAttributionId,
            orderId: createdOrder.id,
            currency: business.currency,
            discountAmount: discount.toFixed(2),
            status: "RESERVED",
            reservedAt: new Date(),
            redeemedAt: null,
            releasedAt: null,
          },
        });
        return tx.order.findFirst({
          where: { id: createdOrder.id, businessId: context.businessId },
          include: {
            items: true,
            statusHistory: {
              orderBy: { createdAt: "desc" },
              select: { previousStatus: true, newStatus: true, createdAt: true },
            },
            offerRedemption: { select: { status: true, discountAmount: true } },
          },
        });
      }
      return createdOrder;
    });
    return reply.code(201).send(created);
  }));

  // Only OWNER, ADMIN and MANAGER can advance or cancel an order.
  // Tenant scoping and the transition matrix are enforced on the server.
  app.patch("/api/v1/businesses/:businessId/orders/:orderId/status",
    tenantRoute(roles.write, async ({ request, context, reply }) => {
      const orderId = parse(idSchema, request.params.orderId);
      const body = parse(z.object({
        status: z.enum(["PENDING", "CONFIRMED", "PREPARING", "READY", "COMPLETED", "CANCELED"]),
      }).strict(), request.body);
      if (!orderId || !body) return sendError(reply, 400, "invalid_request");

      const current = await prisma.order.findFirst({
        where: { id: orderId, businessId: context.businessId },
        select: {
          id: true, status: true, customerId: true, createdAt: true, campaignAttributionId: true,
          offerRedemption: { select: { id: true, status: true } },
        },
      });
      if (!current) return sendError(reply, 404, "order_not_found");
      const allowedNextStatuses = orderStatusTransitions[current.status] ?? [];
      if (body.status === current.status) {
        return sendError(reply, 409, "status_unchanged", { currentStatus: current.status, allowedNextStatuses });
      }
      if (!allowedNextStatuses.includes(body.status)) {
        return sendError(reply, 409, "invalid_status_transition", {
          currentStatus: current.status, requestedStatus: body.status, allowedNextStatuses,
        });
      }

      const updated = await prisma.$transaction(async (tx) => {
        let campaignAttributionId = current.campaignAttributionId ?? null;
        if (body.status === "COMPLETED" && !campaignAttributionId && current.customerId) {
          const eligibleTouch = await tx.campaignAttribution.findFirst({
            where: {
              businessId: context.businessId,
              customerId: current.customerId,
              sentAt: { not: null },
              clickedAt: { lte: current.createdAt },
              attributionExpiresAt: { gte: current.createdAt },
            },
            orderBy: { clickedAt: "desc" },
            select: { id: true },
          });
          campaignAttributionId = eligibleTouch?.id ?? null;
        }
        const changed = await tx.order.updateMany({
          where: { id: orderId, businessId: context.businessId, status: current.status },
          data: {
            status: body.status,
            ...(campaignAttributionId ? { campaignAttributionId } : {}),
          },
        });
        if (changed.count !== 1) {
          throw Object.assign(new Error("Order changed concurrently."), { code: "P2034" });
        }

        // Deduct tracked products only when an order first reaches COMPLETED.
        // The conditional stock update and order transition share this transaction,
        // so concurrent completion attempts cannot double-deduct inventory.
        if (body.status === "COMPLETED") {
          const orderItems = await tx.orderItem.findMany({
            where: { businessId: context.businessId, orderId },
            select: {
              productId: true,
              productName: true,
              quantity: true,
              product: { select: { trackInventory: true } },
            },
          });
          for (const item of orderItems) {
            if (!item.productId || !item.product?.trackInventory) continue;
            const quantity = Number(item.quantity);
            const beforeStock = typeof tx.inventoryItem.findUnique === "function"
              ? await tx.inventoryItem.findUnique({
                  where: { businessId_productId: { businessId: context.businessId, productId: item.productId } },
                  select: { quantity: true, lowStockAt: true },
                })
              : null;
            const wasLowStock = Boolean(beforeStock && beforeStock.lowStockAt !== null
              && Number(beforeStock.quantity) <= Number(beforeStock.lowStockAt));
            const stockChange = await tx.inventoryItem.updateMany({
              where: {
                businessId: context.businessId,
                productId: item.productId,
                quantity: { gte: quantity.toFixed(3) },
              },
              data: { quantity: { decrement: quantity.toFixed(3) } },
            });
            if (stockChange.count !== 1) {
              throw Object.assign(
                new Error(`Insufficient stock for ${item.productName}.`),
                { code: "STOCK_NEGATIVE" },
              );
            }
            await tx.inventoryMovement.create({
              data: {
                businessId: context.businessId,
                productId: item.productId,
                type: "SALE",
                quantity: (-quantity).toFixed(3),
                reason: `Order ${orderId} completed`,
                referenceId: orderId,
              },
            });
            const stockAfter = typeof tx.inventoryItem.findUnique === "function"
              ? await tx.inventoryItem.findUnique({
                  where: { businessId_productId: { businessId: context.businessId, productId: item.productId } },
                  select: { quantity: true, lowStockAt: true, updatedAt: true },
                })
              : null;
            const becameLowStock = stockAfter?.lowStockAt !== null && stockAfter?.lowStockAt !== undefined
              && Number(stockAfter.quantity) <= Number(stockAfter.lowStockAt) && !wasLowStock;
            if (becameLowStock) await createSmartEventOutbox(tx, {
              businessId: context.businessId,
              eventKey: "inventory:" + item.productId + ":low:" + stockAfter.updatedAt.toISOString(),
              eventType: "INVENTORY_LOW",
              title: "Low stock alert",
              body: item.productName + " has " + Number(stockAfter.quantity).toFixed(3) + " remaining after order completion.",
              metadata: { productId: item.productId, orderId },
            });
          }
        }

        if (current.offerRedemption?.status === "RESERVED") {
          if (body.status === "COMPLETED") {
            await tx.campaignOfferRedemption.updateMany({
              where: {
                id: current.offerRedemption.id,
                businessId: context.businessId,
                orderId,
                status: "RESERVED",
              },
              data: { status: "REDEEMED", redeemedAt: new Date() },
            });
          } else if (body.status === "CANCELED") {
            await tx.campaignOfferRedemption.updateMany({
              where: {
                id: current.offerRedemption.id,
                businessId: context.businessId,
                orderId,
                status: "RESERVED",
              },
              data: { status: "RELEASED", orderId: null, releasedAt: new Date() },
            });
          }
        }

        await tx.orderStatusHistory.create({
          data: {
            businessId: context.businessId,
            orderId,
            previousStatus: current.status,
            newStatus: body.status,
            changedByUserId: context.userId,
          },
        });
        await createSmartEventOutbox(tx, { businessId: context.businessId, eventKey: "order:" + orderId + ":status:" + body.status, eventType: body.status === "CANCELED" ? "ORDER_CANCELED" : "ORDER_STATUS_CHANGED", title: body.status === "CANCELED" ? "Order cancelled" : "Order status updated", body: "Order " + orderId + " · " + body.status, metadata: { orderId, status: body.status } });
        return tx.order.findFirst({
          where: { id: orderId, businessId: context.businessId },
          include: {
            items: true,
            offerRedemption: { select: { status: true, discountAmount: true, currency: true } },
            statusHistory: {
              take: 10,
              orderBy: { createdAt: "desc" },
              select: {
                previousStatus: true, newStatus: true, createdAt: true,
                changedBy: { select: { firstName: true, lastName: true, username: true } },
              },
            },
          },
        });
      }, { isolationLevel: "Serializable" });
      return reply.code(200).send(updated);
    })
  );

  // Payments are recorded against an order. New entries reserve part of the
  // outstanding balance until they are verified, failed, or refunded.
  // Marketing campaigns support consent-filtered delivery, tracked clicks, and
  // structured discounts that are reserved and redeemed through order creation.
  app.get("/api/v1/businesses/:businessId/marketing/campaigns",
    tenantRoute(roles.read, async ({ context, request, reply }) => {
      const query = parse(z.object({
        status: z.enum(["DRAFT", "ARCHIVED"]).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(50),
      }).strict(), request.query);
      if (!query) return sendError(reply, 400, "invalid_query");
      return prisma.marketingCampaign.findMany({
        where: { businessId: context.businessId, ...(query.status ? { status: query.status } : {}) },
        include: {
          createdBy: { select: { firstName: true, lastName: true, username: true } },
          delivery: { select: {
            id: true, status: true, audienceCount: true, sentCount: true,
            failedCount: true, skippedCount: true, startedAt: true, finishedAt: true,
          } },
        },
        orderBy: { createdAt: "desc" },
        take: query.limit,
      });
    })
  );

  app.post("/api/v1/businesses/:businessId/marketing/campaigns",
    tenantRoute(roles.write, async ({ request, context, identity, reply }) => {
      const body = parse(z.object({
        name: z.string().trim().min(1).max(120),
        message: z.string().trim().min(1).max(2000),
        audienceSegment: z.enum(["ALL", "NEW", "REPEAT", "AT_RISK", "NO_PURCHASE"]).default("ALL"),
        promotionText: z.string().trim().max(240).optional(),
        offerType: z.enum(["PERCENT", "FIXED"]).optional(),
        discountValue: z.coerce.number().finite().positive().max(100000000).optional(),
        maxDiscount: z.coerce.number().finite().positive().max(100000000).optional(),
        maxRedemptions: z.coerce.number().int().min(1).max(1000000).optional(),
        offerValidUntil: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }).strict().refine((value) => {
        const hasOfferConfig = value.discountValue !== undefined
          || value.maxDiscount !== undefined || value.maxRedemptions !== undefined
          || value.offerValidUntil !== undefined;
        if (!value.offerType) return !hasOfferConfig;
        if (value.discountValue === undefined) return false;
        if (value.offerType === "PERCENT" && value.discountValue > 100) return false;
        if (value.offerType === "FIXED" && value.maxDiscount !== undefined) return false;
        if (value.offerValidUntil && !Number.isFinite(new Date(`${value.offerValidUntil}T23:59:59.999Z`).getTime())) return false;
        return true;
      }), request.body);
      if (!body) return sendError(reply, 400, "invalid_request");
      const campaignLimit = context.entitlements.limits.campaignsPerMonth;
      if (typeof campaignLimit === "number" && typeof prisma.marketingCampaign.count === "function") {
        const monthStart = new Date();
        monthStart.setUTCDate(1);
        monthStart.setUTCHours(0, 0, 0, 0);
        const createdThisMonth = await prisma.marketingCampaign.count({
          where: { businessId: context.businessId, createdAt: { gte: monthStart } },
        });
        if (createdThisMonth >= campaignLimit) {
          return sendError(reply, 402, "plan_limit_reached", { limit: "campaignsPerMonth", value: campaignLimit, action: "upgrade_plan" });
        }
      }
      if (body.offerValidUntil) {
        const expiry = new Date(`${body.offerValidUntil}T23:59:59.999Z`);
        if (expiry.getTime() <= Date.now()) return sendError(reply, 400, "offer_expiry_must_be_future");
      }
      const actor = await prisma.user.findUnique({
        where: { telegramId: BigInt(identity.telegramId) }, select: { id: true },
      });
      if (!actor) return sendError(reply, 401, "unauthorized");
      return reply.code(201).send(await prisma.marketingCampaign.create({
        data: {
          ...body,
          promotionText: body.promotionText || null,
          discountValue: body.discountValue === undefined ? null : body.discountValue.toFixed(2),
          maxDiscount: body.maxDiscount === undefined ? null : body.maxDiscount.toFixed(2),
          offerValidUntil: body.offerValidUntil ? new Date(`${body.offerValidUntil}T23:59:59.999Z`) : null,
          businessId: context.businessId,
          createdByUserId: actor.id,
        },
      }));
    })
  );

  app.patch("/api/v1/businesses/:businessId/marketing/campaigns/:campaignId",
    tenantRoute(roles.write, async ({ request, context, reply }) => {
      const campaignId = parse(idSchema, request.params.campaignId);
      const body = parse(z.object({
        name: z.string().trim().min(1).max(120).optional(),
        message: z.string().trim().min(1).max(2000).optional(),
        audienceSegment: z.enum(["ALL", "NEW", "REPEAT", "AT_RISK", "NO_PURCHASE"]).optional(),
        promotionText: z.string().trim().max(240).nullable().optional(),
        status: z.enum(["DRAFT", "ARCHIVED"]).optional(),
      }).strict().refine((value) => Object.keys(value).length > 0), request.body);
      if (!campaignId || !body) return sendError(reply, 400, "invalid_request");
      const existing = await prisma.marketingCampaign.findFirst({
        where: { id: campaignId, businessId: context.businessId },
        select: { id: true, status: true, delivery: { select: { id: true } } },
      });
      if (!existing) return sendError(reply, 404, "campaign_not_found");
      if (existing.delivery) return sendError(reply, 409, "campaign_already_delivered");
      if (existing.status === "ARCHIVED" && Object.keys(body).some((key) => key !== "status")) {
        return sendError(reply, 409, "campaign_archived");
      }
      return prisma.marketingCampaign.update({
        where: { businessId_id: { businessId: context.businessId, id: campaignId } },
        data: body,
      });
    })
  );

  app.get("/api/v1/businesses/:businessId/marketing/offers/eligible",
    tenantRoute(roles.read, async ({ request, context, reply }) => {
      const query = parse(z.object({ customerId: idSchema }).strict(), request.query);
      if (!query) return sendError(reply, 400, "invalid_query");
      const customer = await prisma.customer.findFirst({
        where: { id: query.customerId, businessId: context.businessId },
        select: { id: true },
      });
      if (!customer) return sendError(reply, 404, "customer_not_found");
      const now = new Date();
      const [touches, activeRedemptions, campaignTotals] = await Promise.all([
        prisma.campaignAttribution.findMany({
          where: {
            businessId: context.businessId,
            customerId: customer.id,
            sentAt: { not: null },
            clickedAt: { not: null },
            attributionExpiresAt: { gte: now },
            campaign: { is: { offerType: { not: null } } },
          },
          include: {
            campaign: {
              select: {
                id: true, name: true, promotionText: true, offerType: true,
                discountValue: true, maxDiscount: true, maxRedemptions: true, offerValidUntil: true,
              },
            },
          },
          orderBy: { clickedAt: "desc" },
        }),
        prisma.campaignOfferRedemption.findMany({
          where: {
            businessId: context.businessId, customerId: customer.id,
            status: { in: ["RESERVED", "REDEEMED"] },
          },
          select: { campaignId: true, status: true },
        }),
        prisma.campaignOfferRedemption.groupBy({
          by: ["campaignId"],
          where: { businessId: context.businessId, status: { in: ["RESERVED", "REDEEMED"] } },
          _count: { _all: true },
        }),
      ]);
      const alreadyUsed = new Set(activeRedemptions.map((row) => row.campaignId));
      const redemptionCounts = new Map(campaignTotals.map((row) => [row.campaignId, row._count?._all ?? 0]));
      return touches.flatMap((touch) => {
        const campaign = touch.campaign;
        if (!campaign?.offerType || !campaign.discountValue) return [];
        if (alreadyUsed.has(campaign.id)) return [];
        if (campaign.offerValidUntil && campaign.offerValidUntil < now) return [];
        const redemptionCount = redemptionCounts.get(campaign.id) || 0;
        if (campaign.maxRedemptions !== null && redemptionCount >= campaign.maxRedemptions) return [];
        return [{
          campaignId: campaign.id,
          campaignName: campaign.name,
          promotionText: campaign.promotionText,
          offerType: campaign.offerType,
          discountValue: Number(campaign.discountValue),
          maxDiscount: campaign.maxDiscount === null ? null : Number(campaign.maxDiscount),
          maxRedemptions: campaign.maxRedemptions,
          redemptionsRemaining: campaign.maxRedemptions === null ? null : campaign.maxRedemptions - redemptionCount,
          offerValidUntil: campaign.offerValidUntil,
          clickedAt: touch.clickedAt,
          attributionExpiresAt: touch.attributionExpiresAt,
        }];
      });
    })
  );

  app.get("/api/v1/businesses/:businessId/marketing/campaigns/:campaignId/audience",
    tenantRoute(roles.read, async ({ request, context, reply }) => {
      const campaignId = parse(idSchema, request.params.campaignId);
      const query = parse(z.object({
        limit: z.coerce.number().int().min(1).max(100).default(100),
      }).strict(), request.query);
      if (!campaignId || !query) return sendError(reply, 400, "invalid_request");
      const campaign = await prisma.marketingCampaign.findFirst({
        where: { id: campaignId, businessId: context.businessId },
        select: { id: true, audienceSegment: true, status: true },
      });
      if (!campaign) return sendError(reply, 404, "campaign_not_found");
      const purchaseGroups = await prisma.order.groupBy({
        by: ["customerId", "currency"],
        where: { businessId: context.businessId, status: "COMPLETED", customerId: { not: null } },
        _count: { _all: true },
        _max: { createdAt: true },
        _sum: { total: true },
      });
      const purchases = groupCustomerPurchases(purchaseGroups);
      const customerIds = [...purchases]
        .filter(([, stats]) => crmSegment(stats.completedOrderCount, stats.lastPurchaseAt) === campaign.audienceSegment)
        .map(([customerId]) => customerId);
      const segmentFilter = campaign.audienceSegment === "ALL" ? {}
        : campaign.audienceSegment === "NO_PURCHASE"
          ? { id: { notIn: [...purchases.keys()] } }
          : { id: { in: customerIds } };
      const where = { businessId: context.businessId, marketingOptIn: true, ...segmentFilter };
      const linkedWhere = { ...where, telegramId: { not: null } };
      const [audienceCount, telegramLinkedCount, recipientRows] = await Promise.all([
        prisma.customer.count({ where }),
        prisma.customer.count({ where: linkedWhere }),
        prisma.customer.findMany({
          where,
          take: query.limit,
          orderBy: { displayName: "asc" },
          select: {
            id: true, displayName: true, firstName: true, lastName: true,
            phone: true, email: true, marketingConsentUpdatedAt: true, telegramId: true,
          },
        }),
      ]);
      const recipients = recipientRows.map(({ telegramId, ...customer }) => ({
        ...customer, telegramLinked: telegramId !== null,
      }));
      return {
        campaignId: campaign.id,
        status: campaign.status,
        audienceSegment: campaign.audienceSegment,
        optedInOnly: true,
        audienceCount,
        telegramLinkedCount,
        recipients,
        truncated: audienceCount > recipients.length,
      };
    })
  );


  app.get("/api/v1/businesses/:businessId/marketing/campaigns/:campaignId/delivery",
    tenantRoute(roles.read, async ({ request, context, reply }) => {
      const campaignId = parse(idSchema, request.params.campaignId);
      if (!campaignId) return sendError(reply, 400, "invalid_request");
      const delivery = await prisma.marketingCampaignDelivery.findFirst({
        where: { businessId: context.businessId, campaignId },
        include: {
          startedBy: { select: { firstName: true, lastName: true, username: true } },
          recipients: {
            select: {
              id: true, customerId: true, status: true, attempts: true,
              telegramMessageId: true, lastError: true, sentAt: true,
              customer: { select: { displayName: true, firstName: true, lastName: true } },
            },
            orderBy: { createdAt: "asc" },
            take: 100,
          },
        },
      });
      if (!delivery) return sendError(reply, 404, "delivery_not_found");
      return delivery;
    })
  );

  app.get("/api/v1/businesses/:businessId/marketing/campaigns/:campaignId/performance",
    tenantRoute(roles.read, async ({ request, context, reply }) => {
      const campaignId = parse(idSchema, request.params.campaignId);
      if (!campaignId) return sendError(reply, 400, "invalid_request");
      const campaign = await prisma.marketingCampaign.findFirst({
        where: { id: campaignId, businessId: context.businessId },
        select: { id: true, name: true },
      });
      if (!campaign) return sendError(reply, 404, "campaign_not_found");
      const [delivery, clickStats, convertedCustomers, revenueGroups, redemptionStats, discountGroups] = await Promise.all([
        prisma.marketingCampaignDelivery.findFirst({
          where: { businessId: context.businessId, campaignId },
          select: { status: true, audienceCount: true, sentCount: true, failedCount: true, skippedCount: true, startedAt: true, finishedAt: true },
        }),
        prisma.campaignAttribution.aggregate({
          where: { businessId: context.businessId, campaignId, sentAt: { not: null }, clickedAt: { not: null } },
          _count: { _all: true },
          _sum: { clickCount: true },
        }),
        prisma.campaignAttribution.count({
          where: {
            businessId: context.businessId, campaignId, clickedAt: { not: null },
            orders: { some: { status: "COMPLETED" } },
          },
        }),
        prisma.order.groupBy({
          by: ["currency"],
          where: {
            businessId: context.businessId,
            status: "COMPLETED",
            campaignAttribution: { is: { businessId: context.businessId, campaignId } },
          },
          _sum: { total: true },
          _count: { _all: true },
        }),
        prisma.campaignOfferRedemption.groupBy({
          by: ["status"],
          where: { businessId: context.businessId, campaignId },
          _count: { _all: true },
        }),
        prisma.campaignOfferRedemption.groupBy({
          by: ["currency"],
          where: { businessId: context.businessId, campaignId, status: "REDEEMED" },
          _sum: { discountAmount: true },
          _count: { _all: true },
        }),
      ]);
      const convertedOrders = revenueGroups.reduce((total, group) => total + (group._count?._all ?? 0), 0);
      const uniqueClicks = clickStats._count?._all ?? 0;
      const redemptionsByStatus = new Map(redemptionStats.map((group) => [group.status, group._count?._all ?? 0]));
      return {
        campaignId: campaign.id,
        campaignName: campaign.name,
        delivery,
        uniqueClicks,
        clickCount: clickStats._sum?.clickCount ?? 0,
        convertedCustomers,
        convertedOrders,
        conversionRate: uniqueClicks ? (convertedCustomers / uniqueClicks) * 100 : 0,
        reservedRedemptions: redemptionsByStatus.get("RESERVED") ?? 0,
        redeemedOffers: redemptionsByStatus.get("REDEEMED") ?? 0,
        releasedRedemptions: redemptionsByStatus.get("RELEASED") ?? 0,
        discountsAppliedByCurrency: discountGroups.map((group) => ({
          currency: group.currency,
          discountAmount: Number(group._sum?.discountAmount ?? 0),
          redemptionCount: group._count?._all ?? 0,
        })),
        attributionWindowDays: 7,
        attributionModel: "LAST_CLICK",
        attributedRevenueByCurrency: revenueGroups.map((group) => ({
          currency: group.currency,
          revenue: Number(group._sum?.total ?? 0),
          orderCount: group._count?._all ?? 0,
        })),
      };
    })
  );

  app.post("/api/v1/businesses/:businessId/marketing/campaigns/:campaignId/send",
    tenantRoute(roles.write, async ({ request, context, identity, reply }) => {
      if (typeof sendTelegramMessage !== "function" || getTelegramStatus() !== "running") {
        return sendError(reply, 503, "telegram_bot_not_ready");
      }
      if (!publicTrackingOrigin) {
        return sendError(reply, 503, "campaign_tracking_not_configured");
      }
      const campaignId = parse(idSchema, request.params.campaignId);
      if (!campaignId) return sendError(reply, 400, "invalid_request");
      const campaign = await prisma.marketingCampaign.findFirst({
        where: { id: campaignId, businessId: context.businessId },
        include: { business: { select: { name: true, currency: true } }, delivery: { select: { id: true } } },
      });
      if (!campaign) return sendError(reply, 404, "campaign_not_found");
      if (campaign.status !== "DRAFT") return sendError(reply, 409, "campaign_archived");
      if (campaign.delivery) return sendError(reply, 409, "campaign_already_delivered");

      const actor = await prisma.user.findUnique({
        where: { telegramId: BigInt(identity.telegramId) }, select: { id: true },
      });
      if (!actor) return sendError(reply, 401, "unauthorized");

      const purchaseGroups = await prisma.order.groupBy({
        by: ["customerId", "currency"],
        where: { businessId: context.businessId, status: "COMPLETED", customerId: { not: null } },
        _count: { _all: true }, _max: { createdAt: true }, _sum: { total: true },
      });
      const purchases = groupCustomerPurchases(purchaseGroups);
      const segmentIds = [...purchases]
        .filter(([, stats]) => crmSegment(stats.completedOrderCount, stats.lastPurchaseAt) === campaign.audienceSegment)
        .map(([customerId]) => customerId);
      const segmentFilter = campaign.audienceSegment === "ALL" ? {}
        : campaign.audienceSegment === "NO_PURCHASE"
          ? { id: { notIn: [...purchases.keys()] } }
          : { id: { in: segmentIds } };
      const recipients = await prisma.customer.findMany({
        where: {
          businessId: context.businessId,
          marketingOptIn: true,
          telegramId: { not: null },
          ...segmentFilter,
        },
        select: { id: true, telegramId: true },
        orderBy: { createdAt: "asc" },
        take: 101,
      });
      if (!recipients.length) return sendError(reply, 409, "no_telegram_recipients");
      if (recipients.length > 100) {
        return sendError(reply, 409, "campaign_audience_too_large", {
          limit: 100, message: "Narrow the customer segment to 100 or fewer Telegram-linked, opted-in customers.",
        });
      }

      const tokenExpiry = new Date(Date.now() + 30 * 86400000);
      const trackedRecipients = recipients.map((customer) => {
        const token = randomBytes(24).toString("base64url");
        return {
          ...customer,
          token,
          tokenHash: createHash("sha256").update(token).digest("hex"),
          trackingUrl: new URL(`/c/${token}`, publicTrackingOrigin).toString(),
        };
      });
      const trackingByCustomer = new Map(trackedRecipients.map((recipient) => [recipient.id, recipient]));

      const delivery = await prisma.$transaction(async (tx) => {
        const created = await tx.marketingCampaignDelivery.create({
          data: {
            businessId: context.businessId,
            campaignId,
            status: "SENDING",
            audienceCount: recipients.length,
            startedByUserId: actor.id,
          },
        });
        await tx.campaignDeliveryRecipient.createMany({
          data: trackedRecipients.map((customer) => ({
            businessId: context.businessId,
            deliveryId: created.id,
            customerId: customer.id,
            telegramChatId: customer.telegramId,
          })),
        });
        await tx.campaignAttribution.createMany({
          data: trackedRecipients.map((customer) => ({
            businessId: context.businessId,
            campaignId,
            deliveryId: created.id,
            customerId: customer.id,
            tokenHash: customer.tokenHash,
            tokenExpiresAt: tokenExpiry,
          })),
        });
        return created;
      }, { isolationLevel: "Serializable" });

      const checkoutOfferText = campaign.offerType === "PERCENT"
        ? `${Number(campaign.discountValue)}% off${campaign.maxDiscount ? ` (maximum ${campaign.business.currency} ${Number(campaign.maxDiscount).toFixed(2)})` : ""}`
        : campaign.offerType === "FIXED"
          ? `${campaign.business.currency} ${Number(campaign.discountValue).toFixed(2)} off`
          : null;
      const offerLimits = [
        campaign.maxRedemptions ? `Limited to ${campaign.maxRedemptions} redemptions` : null,
        campaign.offerValidUntil ? `Valid until ${new Date(campaign.offerValidUntil).toLocaleDateString()}` : null,
      ].filter(Boolean).join(" · ");
      const messageText = [
        campaign.name,
        campaign.message,
        campaign.promotionText,
        checkoutOfferText,
        offerLimits,
        `— ${campaign.business.name}`,
      ].filter(Boolean).join("\n\n");
      const pending = await prisma.campaignDeliveryRecipient.findMany({
        where: { businessId: context.businessId, deliveryId: delivery.id, status: "PENDING" },
        orderBy: { createdAt: "asc" },
      });
      for (const [index, recipient] of pending.entries()) {
        if (index > 0) await new Promise((resolve) => setTimeout(resolve, 45));
        const currentCustomer = await prisma.customer.findFirst({
          where: {
            id: recipient.customerId,
            businessId: context.businessId,
            marketingOptIn: true,
            telegramId: recipient.telegramChatId,
          },
          select: { id: true },
        });
        if (!currentCustomer) {
          await prisma.campaignDeliveryRecipient.updateMany({
            where: { id: recipient.id, businessId: context.businessId, status: "PENDING" },
            data: { status: "SKIPPED", lastError: "consent_revoked_or_telegram_link_changed" },
          });
          continue;
        }
        const claimed = await prisma.campaignDeliveryRecipient.updateMany({
          where: { id: recipient.id, businessId: context.businessId, status: "PENDING" },
          data: { status: "SENDING", attempts: { increment: 1 } },
        });
        if (claimed.count !== 1) continue;
        try {
          const trackedRecipient = trackingByCustomer.get(recipient.customerId);
          if (!trackedRecipient) throw new Error("campaign_tracking_token_missing");
          const telegramResult = await sendTelegramMessage(Number(recipient.telegramChatId), messageText, {
            reply_markup: {
              inline_keyboard: [[{ text: "View this offer", url: trackedRecipient.trackingUrl }]],
            },
          });
          const sentAt = new Date();
          await prisma.campaignDeliveryRecipient.updateMany({
            where: { id: recipient.id, businessId: context.businessId, status: "SENDING" },
            data: {
              status: "SENT",
              telegramMessageId: Number.isInteger(telegramResult?.message_id) ? telegramResult.message_id : null,
              sentAt,
              lastError: null,
            },
          });
          await prisma.campaignAttribution.updateMany({
            where: {
              businessId: context.businessId, campaignId,
              deliveryId: delivery.id, customerId: recipient.customerId, sentAt: null,
            },
            data: { sentAt },
          });
        } catch (error) {
          const errorCode = error?.response?.error_code;
          const description = String(error?.response?.description || error?.message || "telegram_send_failed")
            .replace(/[\\r\\n]+/g, " ").slice(0, 240);
          await prisma.campaignDeliveryRecipient.updateMany({
            where: { id: recipient.id, businessId: context.businessId, status: "SENDING" },
            data: { status: "FAILED", lastError: errorCode ? `telegram_${errorCode}: ${description}` : description },
          });
        }
      }
      const [sentCount, failedCount, skippedCount] = await Promise.all([
        prisma.campaignDeliveryRecipient.count({ where: { businessId: context.businessId, deliveryId: delivery.id, status: "SENT" } }),
        prisma.campaignDeliveryRecipient.count({ where: { businessId: context.businessId, deliveryId: delivery.id, status: "FAILED" } }),
        prisma.campaignDeliveryRecipient.count({ where: { businessId: context.businessId, deliveryId: delivery.id, status: "SKIPPED" } }),
      ]);
      const deliveryStatus = sentCount === recipients.length ? "SENT"
        : sentCount > 0 ? "PARTIAL"
          : "FAILED";
      return prisma.marketingCampaignDelivery.update({
        where: { businessId_id: { businessId: context.businessId, id: delivery.id } },
        data: {
          status: deliveryStatus,
          sentCount,
          failedCount,
          skippedCount,
          finishedAt: new Date(),
        },
        include: {
          recipients: {
            select: {
              id: true, customerId: true, status: true, attempts: true,
              telegramMessageId: true, lastError: true, sentAt: true,
            },
            orderBy: { createdAt: "asc" },
          },
        },
      });
    })
  );
  app.get("/api/v1/businesses/:businessId/loyalty/accounts",
    tenantRoute(roles.read, async ({ context, request, reply }) => {
      const query = parse(z.object({
        search: z.string().trim().max(100).optional(),
        limit: z.coerce.number().int().min(1).max(100).default(100),
      }).strict(), request.query);
      if (!query) return sendError(reply, 400, "invalid_query");
      return prisma.loyaltyAccount.findMany({
        where: {
          businessId: context.businessId,
          ...(query.search ? { customer: { OR: [
            { displayName: { contains: query.search, mode: "insensitive" } },
            { phone: { contains: query.search } },
            { email: { contains: query.search, mode: "insensitive" } },
          ] } } : {}),
        },
        include: {
          customer: { select: { id: true, displayName: true, phone: true, email: true, membershipCard: { select: { id: true, memberNumber: true, status: true, createdAt: true } } } },
          transactions: {
            take: 10, orderBy: { createdAt: "desc" },
            include: { createdBy: { select: { firstName: true, lastName: true, username: true } } },
          },
        },
        orderBy: { updatedAt: "desc" },
        take: query.limit,
      });
    })
  );

  app.get("/api/v1/businesses/:businessId/membership-cards/:memberNumber",
    tenantRoute(roles.read, async ({ context, request, reply }) => {
      const memberNumber = parse(z.string().trim().min(3).max(80), request.params.memberNumber);
      if (!memberNumber) return sendError(reply, 400, "invalid_member_number");
      const card = await prisma.membershipCard.findFirst({
        where: { businessId: context.businessId, memberNumber },
        include: {
          customer: {
            select: { id: true, displayName: true, firstName: true, lastName: true, phone: true, email: true,
              loyaltyAccount: { select: { balance: true } } },
          },
        },
      });
      if (!card) return sendError(reply, 404, "member_not_found");
      return card;
    })
  );

  app.patch("/api/v1/businesses/:businessId/membership-cards/:cardId/status",
    tenantRoute(roles.write, async ({ request, context, reply }) => {
      if (!roles.admin.includes(context.role)) return sendError(reply, 403, "membership_admin_only");
      const cardId = parse(idSchema, request.params.cardId);
      const body = parse(z.object({ status: z.enum(["ACTIVE", "SUSPENDED"]) }).strict(), request.body);
      if (!cardId || !body) return sendError(reply, 400, "invalid_request");
      const existing = await prisma.membershipCard.findFirst({
        where: { id: cardId, businessId: context.businessId },
        select: { id: true, status: true },
      });
      if (!existing) return sendError(reply, 404, "membership_card_not_found");
      return prisma.membershipCard.update({
        where: { businessId_id: { businessId: context.businessId, id: cardId } },
        data: { status: body.status },
        select: { id: true, memberNumber: true, status: true, updatedAt: true },
      });
    })
  );

  app.post("/api/v1/businesses/:businessId/loyalty/transactions",
    tenantRoute(roles.write, async ({ request, context, identity, reply }) => {
      const body = parse(z.object({
        customerId: idSchema,
        type: z.enum(["EARN", "REDEEM", "ADJUST"]),
        pointsChange: z.coerce.number().int().min(-1000000).max(1000000).refine((value) => value !== 0),
        reason: z.string().trim().min(1).max(240),
      }).strict(), request.body);
      if (!body) return sendError(reply, 400, "invalid_request");
      if (body.type === "EARN" && body.pointsChange < 0) return sendError(reply, 400, "invalid_points_direction");
      if (body.type === "REDEEM" && body.pointsChange > 0) return sendError(reply, 400, "invalid_points_direction");
      const actor = await prisma.user.findUnique({
        where: { telegramId: BigInt(identity.telegramId) }, select: { id: true },
      });
      if (!actor) return sendError(reply, 401, "unauthorized");

      const result = await prisma.$transaction(async (tx) => {
        const customer = await tx.customer.findFirst({
          where: { id: body.customerId, businessId: context.businessId },
          select: { id: true },
        });
        if (!customer) throw Object.assign(new Error("Customer not found."), { code: "P2003" });
        const account = await tx.loyaltyAccount.upsert({
          where: { businessId_customerId: { businessId: context.businessId, customerId: body.customerId } },
          create: { businessId: context.businessId, customerId: body.customerId },
          update: {},
          select: { id: true },
        });
        const changed = await tx.loyaltyAccount.updateMany({
          where: {
            id: account.id,
            businessId: context.businessId,
            ...(body.pointsChange < 0 ? { balance: { gte: Math.abs(body.pointsChange) } } : {}),
          },
          data: { balance: { increment: body.pointsChange } },
        });
        if (changed.count !== 1) {
          if (body.pointsChange < 0) {
            throw Object.assign(new Error("Insufficient loyalty points."), { code: "LOYALTY_INSUFFICIENT" });
          }
          throw Object.assign(new Error("Loyalty balance changed concurrently."), { code: "P2034" });
        }
        const transaction = await tx.loyaltyTransaction.create({
          data: {
            businessId: context.businessId,
            accountId: account.id,
            type: body.type,
            pointsChange: body.pointsChange,
            reason: body.reason,
            createdByUserId: actor.id,
          },
        });
        const updatedAccount = await tx.loyaltyAccount.findUnique({
          where: { businessId_customerId: { businessId: context.businessId, customerId: body.customerId } },
          include: { customer: { select: { id: true, displayName: true, phone: true, email: true } } },
        });
        return { account: updatedAccount, transaction };
      }, { isolationLevel: "Serializable" });
      return reply.code(201).send(result);
    })
  );

  app.get("/api/v1/businesses/:businessId/payments", tenantRoute(roles.read, async ({ context }) => {
    return prisma.payment.findMany({
      where: { businessId: context.businessId },
      include: {
        order: { select: { id: true, orderNumber: true, total: true, currency: true, status: true } },
        booking: { select: { id: true, reference: true, serviceName: true, status: true, startsAt: true } },
        statusHistory: {
          take: 10, orderBy: { createdAt: "desc" },
          select: {
            previousStatus: true, newStatus: true, createdAt: true,
            changedBy: { select: { firstName: true, lastName: true, username: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" }, take: 100,
    });
  }));

  app.post("/api/v1/businesses/:businessId/payments", tenantRoute(roles.write, async ({ request, context, reply }) => {
    const body = parse(z.object({
      orderId: idSchema.optional(),
      bookingId: idSchema.optional(),
      method: z.enum(["KHQR", "CASH", "BANK_TRANSFER", "OTHER"]),
      amount: z.coerce.number().finite().positive().max(100000000)
        .refine((value) => Math.abs(value * 100 - Math.round(value * 100)) < 0.000001),
      providerReference: z.string().trim().max(160).optional(),
    }).strict().refine((value) => Boolean(value.orderId) !== Boolean(value.bookingId)), request.body);
    if (!body) return sendError(reply, 400, "invalid_request");

    const payment = await prisma.$transaction(async (tx) => {
      let order = null;
      let booking = null;
      let currency = "USD";
      if (body.orderId) {
        order = await tx.order.findFirst({
          where: { id: body.orderId, businessId: context.businessId },
          select: { id: true, total: true, currency: true, status: true },
        });
        if (!order) throw Object.assign(new Error("Order not found for this business."), { code: "P2003" });
        if (order.status === "CANCELED") {
          throw Object.assign(new Error("Canceled orders cannot receive payments."), { code: "PAYMENT_ORDER_CANCELED" });
        }
        const reserved = await tx.payment.aggregate({
          where: { businessId: context.businessId, orderId: body.orderId, status: { in: ["PENDING", "VERIFYING", "VERIFIED"] } },
          _sum: { amount: true },
        });
        const outstanding = Number(order.total) - Number(reserved._sum.amount ?? 0);
        if (body.amount > outstanding + 0.000001) {
          throw Object.assign(new Error("Payment exceeds the order's outstanding balance."), { code: "PAYMENT_EXCEEDS_BALANCE" });
        }
        currency = order.currency;
      } else {
        const business = await tx.business.findFirst({
          where: { id: context.businessId }, select: { type: true, currency: true },
        });
        if (!["SERVICE", "CLINIC"].includes(business?.type)) {
          throw Object.assign(new Error("Booking payments are only available for service businesses."), { code: "PAYMENT_BOOKING_TYPE" });
        }
        booking = await tx.booking.findFirst({
          where: { id: body.bookingId, businessId: context.businessId },
          select: { id: true, reference: true, serviceName: true, status: true, startsAt: true },
        });
        if (!booking) throw Object.assign(new Error("Booking not found for this business."), { code: "P2003" });
        if (["CANCELED", "NO_SHOW"].includes(booking.status)) {
          throw Object.assign(new Error("Canceled or no-show bookings cannot receive payments."), { code: "PAYMENT_BOOKING_CLOSED" });
        }
        currency = business.currency || "USD";
      }

      const created = await tx.payment.create({
        data: {
          businessId: context.businessId, orderId: order?.id ?? null, bookingId: booking?.id ?? null,
          method: body.method, amount: body.amount.toFixed(2), currency,
          providerReference: body.providerReference || null, status: "PENDING",
        },
      });
      await tx.paymentStatusHistory.create({
        data: { businessId: context.businessId, paymentId: created.id, previousStatus: null, newStatus: "PENDING", changedByUserId: context.userId },
      });
      return tx.payment.findFirst({
        where: { id: created.id, businessId: context.businessId },
        include: {
          order: { select: { id: true, orderNumber: true, total: true, currency: true, status: true } },
          booking: { select: { id: true, reference: true, serviceName: true, status: true, startsAt: true } },
          statusHistory: {
            take: 10, orderBy: { createdAt: "desc" },
            select: {
              previousStatus: true, newStatus: true, createdAt: true,
              changedBy: { select: { firstName: true, lastName: true, username: true } },
            },
          },
        },
      });
    }, { isolationLevel: "Serializable" });
    return reply.code(201).send(payment);
  }));

  // Verification records a staff action; it does not move money or call a provider.
  // Refund status remains restricted to owners/admins.
  app.patch("/api/v1/businesses/:businessId/payments/:paymentId/status",
    tenantRoute(roles.write, async ({ request, context, reply }) => {
      const paymentId = parse(idSchema, request.params.paymentId);
      const body = parse(z.object({
        status: z.enum(["PENDING", "VERIFYING", "VERIFIED", "FAILED", "REFUNDED"]),
      }).strict(), request.body);
      if (!paymentId || !body) return sendError(reply, 400, "invalid_request");
      if (body.status === "REFUNDED" && !roles.admin.includes(context.role)) return sendError(reply, 403, "refund_admin_only");

      const current = await prisma.payment.findFirst({
        where: { id: paymentId, businessId: context.businessId },
        select: { id: true, orderId: true, bookingId: true, amount: true, status: true },
      });
      if (!current) return sendError(reply, 404, "payment_not_found");
      const allowedNextStatuses = paymentStatusTransitions[current.status] ?? [];
      if (!allowedNextStatuses.includes(body.status)) {
        return sendError(reply, 409, "invalid_payment_status_transition", {
          currentStatus: current.status, requestedStatus: body.status, allowedNextStatuses,
        });
      }

      const updated = await prisma.$transaction(async (tx) => {
        if (body.status === "VERIFIED" && current.orderId) {
          const order = await tx.order.findFirst({
            where: { id: current.orderId, businessId: context.businessId }, select: { id: true, total: true },
          });
          if (!order) throw Object.assign(new Error("Order not found for this payment."), { code: "P2003" });
          const verified = await tx.payment.aggregate({
            where: { businessId: context.businessId, orderId: current.orderId, status: "VERIFIED", id: { not: paymentId } },
            _sum: { amount: true },
          });
          if (Number(verified._sum.amount ?? 0) + Number(current.amount) > Number(order.total) + 0.000001) {
            throw Object.assign(new Error("Payment exceeds the order's outstanding balance."), { code: "PAYMENT_EXCEEDS_BALANCE" });
          }
        }
        const timestamps = body.status === "VERIFIED"
          ? { verifiedAt: new Date(), settledAt: new Date() }
          : body.status === "PENDING" ? { verifiedAt: null, settledAt: null } : {};
        const changed = await tx.payment.updateMany({
          where: { id: paymentId, businessId: context.businessId, status: current.status },
          data: { status: body.status, ...timestamps },
        });
        if (changed.count !== 1) throw Object.assign(new Error("Payment changed concurrently."), { code: "P2034" });
        await tx.paymentStatusHistory.create({
          data: { businessId: context.businessId, paymentId, previousStatus: current.status, newStatus: body.status, changedByUserId: context.userId },
        });
        if (body.status === "VERIFIED") {
          await createSmartEventOutbox(tx, {
            businessId: context.businessId, eventKey: "payment:" + paymentId + ":verified",
            eventType: "PAYMENT_VERIFIED", title: "Payment confirmed",
            body: "Payment " + paymentId + " · " + Number(current.amount).toFixed(2),
            metadata: { paymentId, orderId: current.orderId, bookingId: current.bookingId },
          });
        }
        return tx.payment.findFirst({
          where: { id: paymentId, businessId: context.businessId },
          include: {
            order: { select: { id: true, orderNumber: true, total: true, currency: true, status: true } },
            booking: { select: { id: true, reference: true, serviceName: true, status: true, startsAt: true } },
            statusHistory: {
              take: 10, orderBy: { createdAt: "desc" },
              select: {
                previousStatus: true, newStatus: true, createdAt: true,
                changedBy: { select: { firstName: true, lastName: true, username: true } },
              },
            },
          },
        });
      }, { isolationLevel: "Serializable" });
      return reply.code(200).send(updated);
    })
  );

  app.get("/api/v1/businesses/:businessId/booking-availability", tenantRoute(roles.read, async ({ context, reply }) => {
    const business = await prisma.business.findFirst({ where: { id: context.businessId }, select: { type: true } });
    if (!["SERVICE", "CLINIC"].includes(business?.type)) return sendError(reply, 403, "booking_not_available_for_business_type");
    const saved = await prisma.businessAvailability.findMany({ where: { businessId: context.businessId }, orderBy: { weekday: "asc" } });
    const byDay = new Map(saved.map((day) => [day.weekday, day]));
    return defaultWeeklyAvailability.map((day) => ({ ...day, ...(byDay.get(day.weekday) || {}) }));
  }));
  app.put("/api/v1/businesses/:businessId/booking-availability", tenantRoute(roles.admin, async ({ context, request, reply }) => {
    const business = await prisma.business.findFirst({ where: { id: context.businessId }, select: { type: true } });
    if (!["SERVICE", "CLINIC"].includes(business?.type)) return sendError(reply, 403, "booking_not_available_for_business_type");
    const daySchema = z.object({
      weekday: z.number().int().min(0).max(6), openTime: bookingTimeSchema,
      closeTime: bookingTimeSchema, isClosed: z.boolean(),
    }).strict().refine((day) => day.isClosed || day.closeTime > day.openTime);
    const body = parse(z.object({
      days: z.array(daySchema).length(7).refine((days) => new Set(days.map((day) => day.weekday)).size === 7),
    }).strict(), request.body);
    if (!body) return sendError(reply, 400, "invalid_booking_schedule");
    return prisma.$transaction(async (tx) => {
      await tx.businessAvailability.deleteMany({ where: { businessId: context.businessId } });
      await tx.businessAvailability.createMany({ data: body.days.map((day) => ({ ...day, businessId: context.businessId })) });
      return tx.businessAvailability.findMany({ where: { businessId: context.businessId }, orderBy: { weekday: "asc" } });
    }, { isolationLevel: "Serializable" });
  }));


  app.get("/api/v1/businesses/:businessId/dashboard/booking-intelligence",
    tenantRoute(roles.read, async ({ context, request, reply }) => {
      const query = parse(z.object({
        days: z.coerce.number().int().refine((value) => [7, 30, 90].includes(value)).default(30),
      }).strict(), request.query);
      if (!query) return sendError(reply, 400, "invalid_query");

      const businessId = context.businessId;
      const business = await prisma.business.findFirst({
        where: { id: businessId },
        select: { type: true, timezone: true },
      });
      if (!["SERVICE", "CLINIC"].includes(business?.type)) {
        return sendError(reply, 403, "booking_not_available_for_business_type");
      }

      const now = new Date();
      const periodStart = new Date(now.getTime() - query.days * 86400000);
      const previousPeriodStart = new Date(periodStart.getTime() - query.days * 86400000);
      const nextWeek = new Date(now.getTime() + 7 * 86400000);
      const currentWhere = { businessId, startsAt: { gte: periodStart, lte: now } };
      const previousWhere = { businessId, startsAt: { gte: previousPeriodStart, lt: periodStart } };
      const sampleLimit = 500;

      const [
        currentStatusGroups,
        previousStatusGroups,
        serviceGroups,
        customerGroups,
        sampledBookings,
        upcomingNext7Days,
        savedAvailability,
      ] = await Promise.all([
        prisma.booking.groupBy({
          by: ["status"], where: currentWhere, _count: { _all: true },
        }),
        prisma.booking.groupBy({
          by: ["status"], where: previousWhere, _count: { _all: true },
        }),
        prisma.booking.groupBy({
          by: ["serviceId", "serviceName"], where: currentWhere, _count: { _all: true },
        }),
        prisma.booking.groupBy({
          by: ["customerId"],
          where: { ...currentWhere, customerId: { not: null } },
          _count: { _all: true },
        }),
        prisma.booking.findMany({
          where: currentWhere,
          orderBy: { startsAt: "desc" },
          take: sampleLimit + 1,
          select: { startsAt: true },
        }),
        prisma.booking.count({
          where: {
            businessId,
            startsAt: { gt: now, lte: nextWeek },
            status: { not: "CANCELED" },
          },
        }),
        prisma.businessAvailability.findMany({
          where: { businessId },
          select: { weekday: true, isClosed: true },
        }),
      ]);

      const verifiedBookingPayments = await prisma.payment.findMany({
        where: {
          businessId, bookingId: { not: null }, status: "VERIFIED",
          settledAt: { gte: periodStart, lte: now },
        },
        select: {
          amount: true, currency: true, settledAt: true,
          booking: { select: { serviceName: true } },
        },
        orderBy: { settledAt: "asc" },
        take: 5000,
      });
      const revenueByCurrency = new Map();
      const revenueDailyByCurrency = new Map();
      const revenueByServiceCurrency = new Map();
      for (const payment of verifiedBookingPayments) {
        if (!payment.settledAt) continue;
        const currency = payment.currency || "USD";
        const amount = Number(payment.amount || 0);
        const date = new Intl.DateTimeFormat("en-CA", {
          timeZone: business.timezone || "Asia/Phnom_Penh",
          year: "numeric", month: "2-digit", day: "2-digit",
        }).format(new Date(payment.settledAt));
        revenueByCurrency.set(currency, (revenueByCurrency.get(currency) || 0) + amount);
        const dailyKey = currency + "|" + date;
        revenueDailyByCurrency.set(dailyKey, (revenueDailyByCurrency.get(dailyKey) || 0) + amount);
        const serviceName = payment.booking?.serviceName || "Other services";
        const serviceKey = currency + "|" + serviceName;
        revenueByServiceCurrency.set(serviceKey, (revenueByServiceCurrency.get(serviceKey) || 0) + amount);
      }
      const revenue = {
        basis: "VERIFIED_BOOKING_PAYMENTS",
        currencies: [...revenueByCurrency.entries()].map(([currency, total]) => ({
          currency, total: Number(total.toFixed(2)),
          daily: [...revenueDailyByCurrency.entries()]
            .filter(([key]) => key.startsWith(currency + "|"))
            .map(([key, amount]) => ({ date: key.slice(currency.length + 1), amount: Number(amount.toFixed(2)) })),
          byService: [...revenueByServiceCurrency.entries()]
            .filter(([key]) => key.startsWith(currency + "|"))
            .map(([key, amount]) => ({ serviceName: key.slice(currency.length + 1), amount: Number(amount.toFixed(2)) }))
            .sort((a, b) => b.amount - a.amount).slice(0, 5),
        })),
        verifiedPayments: verifiedBookingPayments.length,
      };

      const countsByStatus = (groups) => new Map(groups.map((group) => [
        group.status, group._count?._all ?? 0,
      ]));
      const currentCounts = countsByStatus(currentStatusGroups);
      const previousCounts = countsByStatus(previousStatusGroups);
      const totalBookings = [...currentCounts.values()].reduce((sum, count) => sum + count, 0);
      const previousTotalBookings = [...previousCounts.values()].reduce((sum, count) => sum + count, 0);
      const requested = currentCounts.get("REQUESTED") || 0;
      const confirmed = currentCounts.get("CONFIRMED") || 0;
      const completed = currentCounts.get("COMPLETED") || 0;
      const canceled = currentCounts.get("CANCELED") || 0;
      const noShow = currentCounts.get("NO_SHOW") || 0;
      const repeatCustomers = customerGroups.filter((group) => (group._count?._all ?? 0) >= 2).length;
      const uniqueCustomers = customerGroups.length;
      const repeatBookingRate = uniqueCustomers ? repeatCustomers / uniqueCustomers * 100 : 0;
      const cancellationRate = totalBookings ? canceled / totalBookings * 100 : 0;
      const attendedOrMissed = completed + noShow;
      const noShowRate = attendedOrMissed ? noShow / attendedOrMissed * 100 : 0;
      const bookingChangePercent = previousTotalBookings
        ? ((totalBookings - previousTotalBookings) / previousTotalBookings) * 100
        : null;

      const topServices = serviceGroups.map((group) => ({
        serviceId: group.serviceId || null,
        serviceName: group.serviceName,
        bookings: group._count?._all ?? 0,
        sharePercent: totalBookings ? (group._count?._all ?? 0) / totalBookings * 100 : 0,
      })).sort((a, b) => b.bookings - a.bookings).slice(0, 5);

      const sampled = sampledBookings.slice(0, sampleLimit);
      const limitReached = sampledBookings.length > sampleLimit;
      const timeZone = business.timezone || "Asia/Phnom_Penh";
      const weekdayCounts = new Map();
      const hourCounts = new Map();
      const timeFormatter = new Intl.DateTimeFormat("en-US", {
        timeZone, weekday: "long", hour: "2-digit", hourCycle: "h23",
      });
      for (const booking of sampled) {
        const parts = timeFormatter.formatToParts(new Date(booking.startsAt));
        const weekday = parts.find((part) => part.type === "weekday")?.value;
        const hour = parts.find((part) => part.type === "hour")?.value;
        if (weekday) weekdayCounts.set(weekday, (weekdayCounts.get(weekday) || 0) + 1);
        if (hour) hourCounts.set(hour, (hourCounts.get(hour) || 0) + 1);
      }
      const peakDays = [...weekdayCounts.entries()]
        .map(([day, bookings]) => ({ day, bookings }))
        .sort((a, b) => b.bookings - a.bookings).slice(0, 3);
      const peakTimes = [...hourCounts.entries()]
        .map(([hour, bookings]) => ({ time: hour + ":00", bookings }))
        .sort((a, b) => b.bookings - a.bookings || a.time.localeCompare(b.time)).slice(0, 3);
      const availabilityByDay = new Map(savedAvailability.map((day) => [day.weekday, day]));
      const openDaysPerWeek = defaultWeeklyAvailability.filter((day) =>
        !(availabilityByDay.get(day.weekday) || day).isClosed).length;

      const recommendations = [];
      if (!totalBookings) {
        recommendations.push({
          type: "DEMAND", title: "Bring your booking page to more customers",
          reason: "No appointments were recorded in this reporting period.",
          action: "Share the customer booking page through your existing customer channels and track the first requests.",
        });
      } else if (totalBookings < 5) {
        recommendations.push({
          type: "DATA", title: "Build a stronger booking sample",
          reason: "Only " + totalBookings + " appointments were recorded in this period.",
          action: "Keep recording every request and completed appointment before making major schedule or pricing changes.",
        });
      }
      if (totalBookings >= 5 && cancellationRate >= 15) {
        recommendations.push({
          type: "CANCELLATION", title: "Reduce appointment cancellations",
          reason: cancellationRate.toFixed(0) + "% of recorded appointments were canceled.",
          action: "Test a clear confirmation policy and a reminder before the appointment; compare the next reporting period.",
        });
      }
      if (attendedOrMissed >= 5 && noShowRate >= 10) {
        recommendations.push({
          type: "NO_SHOW", title: "Improve appointment attendance",
          reason: noShowRate.toFixed(0) + "% of completed or no-show appointments were marked as no-shows.",
          action: "Test an opt-in reminder and a simple reconfirmation step before reserving staff time.",
        });
      }
      if (uniqueCustomers >= 5 && repeatBookingRate < 30) {
        recommendations.push({
          type: "RETENTION", title: "Create a reason for customers to book again",
          reason: "Only " + repeatBookingRate.toFixed(0) + "% of identifiable customers booked more than once in this period.",
          action: "Test a follow-up service package or a return-visit reminder, contacting customers only with appropriate consent.",
        });
      }
      if (topServices[0]?.bookings >= 3) {
        recommendations.push({
          type: "SERVICE", title: "Test an add-on for " + topServices[0].serviceName,
          reason: "This was the most requested service with " + topServices[0].bookings + " bookings in the period.",
          action: "Offer one relevant add-on or package and measure whether customers choose it.",
        });
      }
      if (peakTimes.length && sampled.length >= 5) {
        recommendations.push({
          type: "CAPACITY", title: "Match staff coverage to peak demand",
          reason: "The busiest observed booking hour was " + peakTimes[0].time + ".",
          action: "Review staff coverage and available appointment slots around this hour before extending opening times.",
        });
      }

      return {
        periodDays: query.days,
        periodStart,
        periodEnd: now,
        bookings: {
          total: totalBookings, requested, confirmed, completed, canceled, noShow,
          previousTotal: previousTotalBookings, changePercent: bookingChangePercent,
        },
        customers: { uniqueCustomers, repeatCustomers, repeatBookingRate },
        revenue,
        rates: { cancellationRate, noShowRate },
        topServices,
        peakDays,
        peakTimes,
        upcomingNext7Days,
        openDaysPerWeek,
        recommendations: recommendations.slice(0, 5),
        sample: { analysedBookings: sampled.length, limit: sampleLimit, limitReached },
      };
    }));

  app.get("/api/v1/businesses/:businessId/bookings", tenantRoute(roles.read, async ({ context, request, reply }) => {
    const business = await prisma.business.findFirst({ where: { id: context.businessId }, select: { type: true } });
    if (!["CLINIC", "SERVICE"].includes(business?.type)) return sendError(reply, 403, "booking_not_available_for_business_type");
    const q = parse(z.object({ from: z.string().datetime().optional(), to: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(100).default(50) }), request.query);
    if (!q || (q.from && q.to && new Date(q.from) > new Date(q.to))) return sendError(reply, 400, "invalid_query");
    return prisma.booking.findMany({
      where: { businessId: context.businessId, ...(q.from || q.to ? { startsAt: { ...(q.from ? { gte: new Date(q.from) } : {}), ...(q.to ? { lte: new Date(q.to) } : {}) } } : {}) },
      take: q.limit, orderBy: { startsAt: "asc" },
      include: { customer: { select: { id: true, displayName: true, phone: true } } },
    });
  }));
  app.post("/api/v1/businesses/:businessId/bookings", tenantRoute(roles.admin, async ({ request, context, reply }) => {
    const business = await prisma.business.findFirst({ where: { id: context.businessId }, select: { type: true } });
    if (!["CLINIC", "SERVICE"].includes(business?.type)) return sendError(reply, 403, "booking_not_available_for_business_type");
    const body = parse(z.object({
      customerId: idSchema.nullable().optional(), serviceId: idSchema.nullable().optional(), serviceName: nameSchema,
      startsAt: z.string().datetime(), endsAt: z.string().datetime().optional(),
      customerNote: z.string().max(1000).optional(),
    }).strict(), request.body);
    if (!body || (body.endsAt && new Date(body.endsAt) <= new Date(body.startsAt))) return sendError(reply, 400, "invalid_request");
    if (body.customerId && !await prisma.customer.findFirst({ where: { id: body.customerId, businessId: context.businessId }, select: { id: true } })) return sendError(reply, 400, "invalid_customer");
    const service = body.serviceId ? await prisma.product.findFirst({
      where: { id: body.serviceId, businessId: context.businessId, status: "ACTIVE" },
      select: { id: true, name: true, durationMinutes: true },
    }) : null;
    if (body.serviceId && !service) return sendError(reply, 400, "invalid_service");
    const startsAt = new Date(body.startsAt);
    const endsAt = body.endsAt ? new Date(body.endsAt) : service
      ? new Date(startsAt.getTime() + (service.durationMinutes || 30) * 60000) : null;
    if (endsAt && await prisma.booking.findFirst({ where: {
      businessId: context.businessId, status: { not: "CANCELED" },
      startsAt: { lt: endsAt }, endsAt: { gt: startsAt },
    }, select: { id: true } })) return sendError(reply, 409, "booking_slot_unavailable");
    const booking = await prisma.$transaction(async (tx) => {
      const created = await tx.booking.create({ data: {
        businessId: context.businessId, customerId: body.customerId ?? null, serviceId: service?.id ?? null,
        serviceName: service?.name || body.serviceName, startsAt, endsAt, customerNote: body.customerNote,
        reference: `BK-${randomUUID().slice(0, 10).toUpperCase()}`,
      } });
      await createSmartEventOutbox(tx, { businessId: context.businessId, eventKey: "booking:" + created.id + ":created", eventType: "BOOKING_CREATED", title: "New booking received", body: created.serviceName + " · " + new Date(created.startsAt).toLocaleString("en-GB", { timeZone: "Asia/Phnom_Penh" }), metadata: { bookingId: created.id } });
      return created;
    });
    return reply.code(201).send(booking);
  }));


  app.get("/api/v1/public/stores/:slug/availability", async (request, reply) => {
    const slug = parse(z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), request.params.slug);
    const query = parse(z.object({ serviceId: idSchema, date: bookingDateSchema }).strict(), request.query);
    if (!slug || !query || !bookingDateParts(query.date)) return sendError(reply, 400, "invalid_booking_query");
    const business = await prisma.business.findFirst({ where: { slug, isActive: true }, select: { id: true, type: true, timezone: true } });
    if (!business || !["SERVICE", "CLINIC"].includes(business.type)) return sendError(reply, 404, "store_not_found");
    const service = await prisma.product.findFirst({
      where: { id: query.serviceId, businessId: business.id, status: "ACTIVE" },
      select: { id: true, durationMinutes: true },
    });
    if (!service) return sendError(reply, 404, "service_not_found");
    const durationMinutes = service.durationMinutes || 30;
    return {
      date: query.date, durationMinutes,
      slots: await slotsForService({ prisma, businessId: business.id, date: query.date, timeZone: business.timezone, durationMinutes }),
    };
  });
  app.post("/api/v1/public/stores/:slug/bookings", async (request, reply) => {
    const slug = parse(z.string().min(1).max(80).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), request.params.slug);
    const body = parse(z.object({
      serviceId: idSchema, date: bookingDateSchema, time: bookingTimeSchema,
      customerName: z.string().trim().min(2).max(160),
      customerPhone: z.string().trim().regex(/^\+?[0-9 ()-]{7,24}$/),
      customerNote: z.string().trim().max(1000).optional(),
    }).strict(), request.body);
    if (!slug || !body || !bookingDateParts(body.date)) return sendError(reply, 400, "invalid_booking_request");
    const business = await prisma.business.findFirst({ where: { slug, isActive: true }, select: { id: true, type: true, timezone: true } });
    if (!business || !["SERVICE", "CLINIC"].includes(business.type)) return sendError(reply, 404, "store_not_found");
    const service = await prisma.product.findFirst({
      where: { id: body.serviceId, businessId: business.id, status: "ACTIVE" },
      select: { id: true, name: true, durationMinutes: true },
    });
    if (!service) return sendError(reply, 404, "service_not_found");
    const durationMinutes = service.durationMinutes || 30;
    const slots = await slotsForService({ prisma, businessId: business.id, date: body.date, timeZone: business.timezone, durationMinutes });
    if (!slots.includes(body.time)) return sendError(reply, 409, "booking_slot_unavailable");
    const startsAt = localBookingTimeToUtc(body.date, body.time, business.timezone);
    const endsAt = new Date(startsAt.getTime() + durationMinutes * 60000);
    try {
      const booking = await prisma.$transaction(async (tx) => {
        const conflict = await tx.booking.findFirst({ where: {
          businessId: business.id, status: { not: "CANCELED" },
          startsAt: { lt: endsAt }, endsAt: { gt: startsAt },
        }, select: { id: true } });
        if (conflict) throw Object.assign(new Error("slot taken"), { code: "BOOKING_SLOT_TAKEN" });
        const phone = body.customerPhone.replace(/[ ()-]/g, "");
        let customer = await tx.customer.findFirst({ where: { businessId: business.id, phone }, select: { id: true } });
        if (!customer) customer = await tx.customer.create({
          data: { businessId: business.id, displayName: body.customerName, phone },
          select: { id: true },
        });
        const created = await tx.booking.create({
          data: {
            businessId: business.id, customerId: customer.id, serviceId: service.id,
            serviceName: service.name, reference: `BK-${randomUUID().slice(0, 10).toUpperCase()}`,
            startsAt, endsAt, status: "REQUESTED", customerNote: body.customerNote || null,
          },
          select: { id: true, reference: true, serviceName: true, startsAt: true, endsAt: true, status: true },
        });
        await createSmartEventOutbox(tx, { businessId: business.id, eventKey: "booking:" + created.id + ":created", eventType: "BOOKING_CREATED", title: "New customer booking", body: created.serviceName + " · " + new Date(created.startsAt).toLocaleString("en-GB", { timeZone: business.timezone || "Asia/Phnom_Penh" }), metadata: { bookingId: created.id } });
        return created;
      }, { isolationLevel: "Serializable" });
      return reply.code(201).send({
        booking, message: "Your request was received. The business will confirm your appointment.",
      });
    } catch (error) {
      if (error?.code === "BOOKING_SLOT_TAKEN" || error?.code === "P2034") return sendError(reply, 409, "booking_slot_unavailable");
      throw error;
    }
  });
  app.patch("/api/v1/businesses/:businessId/bookings/:bookingId/status", tenantRoute(roles.write, async ({ context, request, reply }) => {
    const bookingId = parse(idSchema, request.params.bookingId);
    const body = parse(z.object({ status: z.enum(["CONFIRMED", "COMPLETED", "CANCELED", "NO_SHOW"]) }).strict(), request.body);
    if (!bookingId || !body) return sendError(reply, 400, "invalid_request");
    const updated = await prisma.$transaction(async (tx) => {
      const changed = await tx.booking.updateMany({
        where: { id: bookingId, businessId: context.businessId, status: { in: ["REQUESTED", "CONFIRMED"] } },
        data: { status: body.status },
      });
      if (changed.count !== 1) return null;
      const booking = await tx.booking.findFirst({
        where: { id: bookingId, businessId: context.businessId },
        include: { customer: { select: { id: true, displayName: true, phone: true } } },
      });
      await createSmartEventOutbox(tx, { businessId: context.businessId, eventKey: "booking:" + bookingId + ":status:" + body.status, eventType: body.status === "CANCELED" ? "BOOKING_CANCELED" : "BOOKING_STATUS_CHANGED", title: body.status === "CANCELED" ? "Booking cancelled" : "Booking updated", body: booking.serviceName + " · " + body.status, metadata: { bookingId, status: body.status } });
      return booking;
    }, { isolationLevel: "Serializable" });
    if (!updated) return sendError(reply, 404, "booking_not_found_or_closed");
    return updated;
  }));

  app.get("/api/v1/businesses/:businessId/inventory", tenantRoute(roles.read, async ({ context }) => {
    const items = await prisma.inventoryItem.findMany({
      where: { businessId: context.businessId },
      include: { product: { select: { id: true, name: true, sku: true, trackInventory: true, status: true } } },
      orderBy: { updatedAt: "desc" },
    });
    return items.map((item) => ({
      ...item,
      lowStock: item.lowStockAt !== null && Number(item.quantity) <= Number(item.lowStockAt),
    }));
  }));

  app.get("/api/v1/businesses/:businessId/inventory/movements", tenantRoute(roles.read, async ({ request, context, reply }) => {
    const query = parse(z.object({
      productId: idSchema.optional(),
      limit: z.coerce.number().int().min(1).max(100).default(50),
    }).strict(), request.query);
    if (!query) return sendError(reply, 400, "invalid_query");
    return prisma.inventoryMovement.findMany({
      where: {
        businessId: context.businessId,
        ...(query.productId ? { productId: query.productId } : {}),
      },
      include: { product: { select: { id: true, name: true, sku: true } } },
      orderBy: { createdAt: "desc" },
      take: query.limit,
    });
  }));

  app.patch("/api/v1/businesses/:businessId/inventory/:productId/threshold", tenantRoute(roles.write, async ({ request, context, reply }) => {
    const productId = parse(idSchema, request.params.productId);
    const body = parse(z.object({
      lowStockAt: z.number().finite().min(0).max(100000000).nullable(),
    }).strict(), request.body);
    if (!productId || !body) return sendError(reply, 400, "invalid_request");
    const product = await prisma.product.findFirst({
      where: { id: productId, businessId: context.businessId },
      select: { id: true, trackInventory: true },
    });
    if (!product) return sendError(reply, 404, "product_not_found");
    if (!product.trackInventory) return sendError(reply, 409, "inventory_not_enabled");
    return prisma.inventoryItem.upsert({
      where: { businessId_productId: { businessId: context.businessId, productId } },
      create: {
        businessId: context.businessId, productId, quantity: "0.000",
        unit: "unit", lowStockAt: body.lowStockAt,
      },
      update: { lowStockAt: body.lowStockAt },
      include: { product: { select: { id: true, name: true, sku: true, trackInventory: true, status: true } } },
    });
  }));

  app.post("/api/v1/businesses/:businessId/inventory/adjustments", tenantRoute(roles.write, async ({ request, context, reply }) => {
    const body = parse(z.object({
      productId: idSchema,
      quantityChange: z.coerce.number().finite().min(-100000000).max(100000000).refine((n) => n !== 0)
        .refine((n) => Number.isFinite(n * 1000) && Math.abs(n * 1000 - Math.round(n * 1000)) < 0.000001),
      type: z.enum(["OPENING", "PURCHASE", "ADJUSTMENT", "RETURN", "WASTE"]),
      unit: z.string().trim().min(1).max(30).default("unit"),
      reason: z.string().trim().max(500).optional(),
    }).strict(), request.body);
    if (!body) return sendError(reply, 400, "invalid_request");
    if (["OPENING", "PURCHASE", "RETURN"].includes(body.type) && body.quantityChange < 0) {
      return sendError(reply, 400, "invalid_adjustment_direction");
    }
    if (body.type === "WASTE" && body.quantityChange > 0) {
      return sendError(reply, 400, "invalid_adjustment_direction");
    }

    const result = await prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: body.productId, businessId: context.businessId },
        select: { id: true, trackInventory: true },
      });
      if (!product) throw Object.assign(new Error("Invalid product"), { code: "P2003" });
      if (!product.trackInventory) throw Object.assign(new Error("Inventory tracking is not enabled."), { code: "INVENTORY_NOT_ENABLED" });

      const where = { businessId: context.businessId, productId: body.productId };
      const previousItem = await tx.inventoryItem.findUnique({
        where: { businessId_productId: where },
        select: { quantity: true, lowStockAt: true },
      });
      const wasLowStock = Boolean(previousItem && previousItem.lowStockAt !== null
        && Number(previousItem.quantity) <= Number(previousItem.lowStockAt));
      await tx.inventoryItem.upsert({
        where: { businessId_productId: where },
        create: { ...where, quantity: "0.000", unit: body.unit },
        update: {},
      });

      const amount = Math.abs(body.quantityChange).toFixed(3);
      const changed = await tx.inventoryItem.updateMany({
        where: {
          ...where,
          ...(body.quantityChange < 0 ? { quantity: { gte: amount } } : {}),
        },
        data: {
          quantity: body.quantityChange < 0 ? { decrement: amount } : { increment: amount },
          unit: body.unit,
        },
      });
      if (changed.count !== 1) {
        if (body.quantityChange < 0) {
          throw Object.assign(new Error("Insufficient stock"), { code: "STOCK_NEGATIVE" });
        }
        throw Object.assign(new Error("Stock changed concurrently."), { code: "P2034" });
      }
      const item = await tx.inventoryItem.findUnique({
        where: { businessId_productId: where },
        include: { product: { select: { id: true, name: true, sku: true, trackInventory: true, status: true } } },
      });
      await tx.inventoryMovement.create({ data: {
        ...where,
        type: body.type,
        quantity: body.quantityChange.toFixed(3),
        reason: body.reason || null,
      } });
      const lowStock = item.lowStockAt !== null && Number(item.quantity) <= Number(item.lowStockAt);
      const becameLowStock = lowStock && !wasLowStock;
      if (becameLowStock) await createSmartEventOutbox(tx, {
        businessId: context.businessId,
        eventKey: "inventory:" + body.productId + ":low:" + item.updatedAt.toISOString(),
        eventType: "INVENTORY_LOW",
        title: "Low stock alert",
        body: (item.product?.name || "A tracked product") + " has " + Number(item.quantity).toFixed(3) + " " + (item.unit || "units") + " remaining (threshold " + Number(item.lowStockAt).toFixed(3) + ").",
        metadata: { productId: body.productId },
      });
      return { ...item, lowStock, becameLowStock };
    }, { isolationLevel: "Serializable" });
    return reply.code(200).send(result);
  }));


  // Smart Alerts: authenticated tenant-scoped preferences and notification inbox.
  app.get("/api/v1/businesses/:businessId/smart-alerts/preferences", tenantRoute(roles.read, async ({ context, identity }) => {
    const saved = await prisma.notificationPreference.findUnique({ where: { businessId_userId: { businessId: context.businessId, userId: context.userId } } });
    return {
      enabled: saved?.enabled ?? true, inAppEnabled: saved?.inAppEnabled ?? true,
      telegramEnabled: saved?.telegramEnabled ?? false, quietHoursStart: saved?.quietHoursStart ?? null,
      quietHoursEnd: saved?.quietHoursEnd ?? null, language: saved?.language ?? "en",
      eventSettings: saved?.eventSettings ?? {}, telegramLinked: Boolean(identity.telegramId),
      telegramDeliveryAvailable: Boolean(sendTelegramMessage) && context.entitlements.featureFlags.includes("telegram_notifications"),
      telegramEligible: context.entitlements.featureFlags.includes("telegram_notifications"),
    };
  }));
  app.put("/api/v1/businesses/:businessId/smart-alerts/preferences", tenantRoute(roles.write, async ({ context, request, reply }) => {
    const body = parse(z.object({
      enabled: z.boolean().optional(), inAppEnabled: z.boolean().optional(), telegramEnabled: z.boolean().optional(),
      quietHoursStart: z.string().regex(/^(?:[01]\\d|2[0-3]):[0-5]\\d$/).nullable().optional(),
      quietHoursEnd: z.string().regex(/^(?:[01]\\d|2[0-3]):[0-5]\\d$/).nullable().optional(),
      language: z.enum(["en", "km"]).optional(),
      eventSettings: z.record(z.string().min(1).max(64), z.boolean()).optional(),
    }).strict(), request.body);
    if (!body) return sendError(reply, 400, "invalid_notification_preferences");
    if (body.telegramEnabled === true && !context.entitlements.featureFlags.includes("telegram_notifications")) return sendError(reply, 402, "feature_not_in_plan", { feature: "telegram_notifications", planCode: context.subscription.plan.code, action: "upgrade_plan" });
    const saved = await prisma.notificationPreference.upsert({
      where: { businessId_userId: { businessId: context.businessId, userId: context.userId } },
      create: { businessId: context.businessId, userId: context.userId, ...body }, update: body,
    });
    return { enabled: saved.enabled, inAppEnabled: saved.inAppEnabled, telegramEnabled: saved.telegramEnabled,
      quietHoursStart: saved.quietHoursStart, quietHoursEnd: saved.quietHoursEnd, language: saved.language,
      eventSettings: saved.eventSettings, telegramLinked: true, telegramDeliveryAvailable: Boolean(sendTelegramMessage) };
  }));
  app.get("/api/v1/businesses/:businessId/smart-alerts/notifications", tenantRoute(roles.read, async ({ context, request, reply }) => {
    const query = parse(z.object({ limit: z.coerce.number().int().min(1).max(100).default(30), unreadOnly: z.enum(["true", "false"]).default("false") }).strict(), request.query);
    if (!query) return sendError(reply, 400, "invalid_notification_query");
    const where = { businessId: context.businessId, userId: context.userId, ...(query.unreadOnly === "true" ? { readAt: null } : {}) };
    const [items, unreadCount] = await Promise.all([
      prisma.businessNotification.findMany({ where, orderBy: { createdAt: "desc" }, take: query.limit }),
      prisma.businessNotification.count({ where: { businessId: context.businessId, userId: context.userId, readAt: null } }),
    ]);
    return { items, unreadCount };
  }));
  app.patch("/api/v1/businesses/:businessId/smart-alerts/notifications/:notificationId/read", tenantRoute(roles.read, async ({ context, request, reply }) => {
    const notificationId = parse(idSchema, request.params.notificationId);
    if (!notificationId) return sendError(reply, 400, "invalid_notification_id");
    const changed = await prisma.businessNotification.updateMany({
      where: { id: notificationId, businessId: context.businessId, userId: context.userId, readAt: null },
      data: { readAt: new Date() },
    });
    if (!changed.count) return sendError(reply, 404, "notification_not_found");
    return reply.code(204).send();
  }));
  app.post("/api/v1/businesses/:businessId/smart-alerts/test-telegram", tenantRoute(roles.write, async ({ context, identity, reply }) => {
    if (!context.entitlements.featureFlags.includes("telegram_notifications")) return sendError(reply, 402, "feature_not_in_plan", { feature: "telegram_notifications", planCode: context.subscription.plan.code, action: "upgrade_plan" });
    if (!sendTelegramMessage) return sendError(reply, 503, "telegram_delivery_unavailable");
    try {
      await sendTelegramMessage(String(identity.telegramId), "✅ SmartBiz test alert

Telegram notifications are reachable from this account.");
      return { sent: true };
    } catch {
      return sendError(reply, 502, "telegram_test_delivery_failed", { hint: "Open the SmartBiz bot in Telegram and press Start, then try again." });
    }
  }));
  app.get("/api/v1/businesses/:businessId/smart-reports/overview", tenantRoute(roles.read, async ({ context, request, reply }) => {
    const query = parse(z.object({ days: z.coerce.number().int().refine((value) => [7, 30, 90].includes(value)).default(30) }).strict(), request.query);
    if (!query) return sendError(reply, 400, "invalid_report_period");
    const business = await prisma.business.findFirst({ where: { id: context.businessId }, select: { type: true, currency: true, timezone: true } });
    const periodStart = new Date(Date.now() - query.days * 86400000);
    if (["SERVICE", "CLINIC"].includes(business?.type)) {
      const [total, requested, confirmed, completed, canceled, noShow, upcoming] = await Promise.all([
        prisma.booking.count({ where: { businessId: context.businessId, startsAt: { gte: periodStart } } }),
        prisma.booking.count({ where: { businessId: context.businessId, startsAt: { gte: periodStart }, status: "REQUESTED" } }),
        prisma.booking.count({ where: { businessId: context.businessId, startsAt: { gte: periodStart }, status: "CONFIRMED" } }),
        prisma.booking.count({ where: { businessId: context.businessId, startsAt: { gte: periodStart }, status: "COMPLETED" } }),
        prisma.booking.count({ where: { businessId: context.businessId, startsAt: { gte: periodStart }, status: "CANCELED" } }),
        prisma.booking.count({ where: { businessId: context.businessId, startsAt: { gte: periodStart }, status: "NO_SHOW" } }),
        prisma.booking.count({ where: { businessId: context.businessId, startsAt: { gt: new Date() }, status: { not: "CANCELED" } } }),
      ]);
      const recommendations = total < 5
        ? [{ title: "Build a reliable booking sample", reason: "Fewer than five bookings are recorded in this period.", action: "Share the booking page and record every appointment before changing capacity or pricing." }]
        : canceled / total >= 0.15
          ? [{ title: "Reduce booking cancellations", reason: Math.round(canceled / total * 100) + "% of bookings were canceled.", action: "Test a confirmation and reminder process, then compare the next period." }]
          : [{ title: "Maintain booking momentum", reason: "Booking activity is being recorded.", action: "Review peak demand and service mix in Booking Intelligence." }];
      return { category: business.type, periodDays: query.days, periodStart, periodEnd: new Date(), bookings: { total, requested, confirmed, completed, canceled, noShow, upcoming }, recommendations };
    }
    const [orders, newCustomers, topItems] = await Promise.all([
      prisma.order.groupBy({ by: ["currency"], where: { businessId: context.businessId, status: "COMPLETED", createdAt: { gte: periodStart } }, _sum: { total: true }, _count: { _all: true } }),
      prisma.customer.count({ where: { businessId: context.businessId, createdAt: { gte: periodStart } } }),
      prisma.orderItem.groupBy({ by: ["productName"], where: { businessId: context.businessId, order: { status: "COMPLETED", createdAt: { gte: periodStart } } }, _sum: { quantity: true, lineTotal: true }, _count: { _all: true }, orderBy: { _sum: { lineTotal: "desc" } }, take: 5 }),
    ]);
    const recommendations = !orders.length
      ? [{ title: "Start measuring completed sales", reason: "No completed orders are recorded in this period.", action: "Record orders through SmartBiz to unlock revenue and product insights." }]
      : topItems.length
        ? [{ title: "Test a bundle with your best seller", reason: topItems[0].productName + " leads recorded product sales in this period.", action: "Create a complementary product bundle and compare average order value." }]
        : [];
    return { category: business.type, periodDays: query.days, periodStart, periodEnd: new Date(),
      revenueByCurrency: orders.map((row) => ({ currency: row.currency, revenue: Number(row._sum.total || 0), completedOrders: row._count._all })),
      newCustomers, topItems: topItems.map((row) => ({ name: row.productName, quantity: Number(row._sum.quantity || 0), sales: Number(row._sum.lineTotal || 0) })), recommendations };
  }));


  return app;
}
