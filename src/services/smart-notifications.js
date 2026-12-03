const RETRY_LIMIT = 6;
const KHMER_TITLES = {
  ORDER_CREATED: "ទទួលបានការបញ្ជាទិញថ្មី",
  ORDER_STATUS_CHANGED: "ស្ថានភាពការបញ្ជាទិញបានផ្លាស់ប្តូរ",
  ORDER_CANCELED: "ការបញ្ជាទិញត្រូវបានបោះបង់",
  PAYMENT_VERIFIED: "បានបញ្ជាក់ការទូទាត់",
  BOOKING_CREATED: "ទទួលបានការកក់ថ្មី",
  BOOKING_STATUS_CHANGED: "ស្ថានភាពការកក់បានផ្លាស់ប្តូរ",
  BOOKING_CANCELED: "ការកក់ត្រូវបានបោះបង់",
  CUSTOMER_CREATED: "បានបន្ថែមអតិថិជនថ្មី",
  INVENTORY_LOW: "ការជូនដំណឹងអំពីស្តុកទាប",
};

function isQuietNow(start, end, now = new Date(), timeZone = "Asia/Phnom_Penh") {
  if (!start || !end) return false;
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  if (![sh, sm, eh, em].every(Number.isFinite)) return false;
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const hour = Number(parts.find((part) => part.type === "hour")?.value);
  const minutePart = Number(parts.find((part) => part.type === "minute")?.value);
  const minute = hour * 60 + minutePart;
  const from = sh * 60 + sm;
  const to = eh * 60 + em;
  return from === to ? true : from < to ? minute >= from && minute < to : minute >= from || minute < to;
}

function retryAt(attempt) {
  return new Date(Date.now() + Math.min(60, 2 ** Math.max(0, attempt)) * 60_000);
}

export function createSmartNotificationRunner({ prisma, sendTelegramMessage = null, logger = console }) {
  async function processOne(event) {
    const claimed = await prisma.notificationOutbox.updateMany({
      where: { id: event.id, businessId: event.businessId, status: "PENDING" },
      data: { status: "PROCESSING", attempts: { increment: 1 } },
    });
    if (claimed.count !== 1) return false;

    const payload = event.payload && typeof event.payload === "object" ? event.payload : {};
    const [business, members] = await Promise.all([
      prisma.business.findFirst({
        where: { id: event.businessId },
        select: { name: true, timezone: true, subscription: { select: { status: true, currentPeriodEnd: true, plan: { select: { entitlements: true } } } } },
      }),
      prisma.businessMember.findMany({
        where: { businessId: event.businessId, isActive: true },
        include: { user: { select: { id: true, telegramId: true } } },
      }),
    ]);
    if (!business) {
      await prisma.notificationOutbox.update({
        where: { id: event.id },
        data: { status: "FAILED", lastError: "business_not_found", processedAt: new Date() },
      });
      return false;
    }

    let deliveryFailed = false;
    for (const member of members) {
      const preference = await prisma.notificationPreference.findUnique({
        where: { businessId_userId: { businessId: event.businessId, userId: member.userId } },
      });
      const enabled = preference?.enabled !== false;
      const eventEnabled = preference?.eventSettings?.[event.eventType] !== false;
      if (!enabled || !eventEnabled) continue;

      if (preference?.inAppEnabled !== false) {
        await prisma.businessNotification.createMany({
          data: [{
            businessId: event.businessId,
            userId: member.userId,
            eventType: event.eventType,
            sourceEventKey: event.eventKey,
            title: String(preference?.language === "km" ? (KHMER_TITLES[event.eventType] || payload.title || "ការជូនដំណឹង SmartBiz") : (payload.title || "SmartBiz alert")).slice(0, 160),
            body: String(payload.body || "").slice(0, 4000),
            metadata: payload.metadata || undefined,
          }],
          skipDuplicates: true,
        });
      }

      if (preference?.telegramEnabled) {
        const subscription = business.subscription;
        const activeSubscription = subscription && ["ACTIVE", "TRIALING"].includes(subscription.status)
          && (!subscription.currentPeriodEnd || new Date(subscription.currentPeriodEnd).getTime() > Date.now());
        const features = subscription?.plan?.entitlements?.featureFlags || [];
        if (!activeSubscription || !features.includes("telegram_notifications")) continue;
        if (!sendTelegramMessage) { deliveryFailed = true; continue; }
        if (isQuietNow(preference.quietHoursStart, preference.quietHoursEnd, new Date(), business.timezone || "Asia/Phnom_Penh")) continue;
        try {
          const text = [
            "🔔 SmartBiz · " + business.name,
            "",
            String(preference?.language === "km" ? (KHMER_TITLES[event.eventType] || payload.title || "ការជូនដំណឹង") : (payload.title || "Business update")),
            String(payload.body || ""),
          ].filter(Boolean).join("\n");
          await sendTelegramMessage(String(member.user.telegramId), text, { disable_web_page_preview: true });
        } catch (error) {
          deliveryFailed = true;
          logger.warn("[SMARTBIZ] Telegram alert delivery failed:", error?.message || error);
        }
      }
    }

    const attempts = event.attempts + 1;
    await prisma.notificationOutbox.update({
      where: { id: event.id },
      data: deliveryFailed && attempts < RETRY_LIMIT
        ? { status: "PENDING", nextAttemptAt: retryAt(attempts), lastError: "telegram_delivery_failed" }
        : {
            status: deliveryFailed ? "FAILED" : "SENT",
            lastError: deliveryFailed ? "telegram_delivery_failed_retry_limit" : null,
            processedAt: new Date(),
          },
    });
    return true;
  }

  async function runBatch({ limit = 30 } = {}) {
    const now = new Date();
    await prisma.notificationOutbox.updateMany({
      where: { status: "PROCESSING", updatedAt: { lt: new Date(now.getTime() - 3 * 60_000) } },
      data: { status: "PENDING", nextAttemptAt: now, lastError: "recovered_stale_processing" },
    });
    const events = await prisma.notificationOutbox.findMany({
      where: { status: "PENDING", nextAttemptAt: { lte: now } },
      orderBy: { createdAt: "asc" },
      take: Math.min(Math.max(Number(limit) || 30, 1), 100),
    });
    let processed = 0;
    for (const event of events) {
      try {
        if (await processOne(event)) processed += 1;
      } catch (error) {
        logger.error("[SMARTBIZ] Smart notification processing failed:", error?.message || error);
        const attempts = event.attempts + 1;
        await prisma.notificationOutbox.updateMany({
          where: { id: event.id, status: "PROCESSING" },
          data: attempts >= RETRY_LIMIT
            ? { status: "FAILED", attempts, lastError: "processing_failed", processedAt: new Date() }
            : { status: "PENDING", attempts, nextAttemptAt: retryAt(attempts), lastError: "processing_failed" },
        }).catch(() => {});
      }
    }
    return { fetched: events.length, processed };
  }

  return { runBatch };
}
