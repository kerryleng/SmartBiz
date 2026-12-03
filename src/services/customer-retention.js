import { createHash, randomBytes } from "node:crypto";

const DAY_MS = 24 * 60 * 60 * 1000;

function safeName(customer) {
  return String(customer.displayName
    || [customer.firstName, customer.lastName].filter(Boolean).join(" ")
    || "there")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 100) || "there";
}

function offerDescription(campaign, currency) {
  if (campaign.offerType === "PERCENT") {
    return `${Number(campaign.discountValue)}% off${campaign.maxDiscount
      ? ` (maximum ${currency} ${Number(campaign.maxDiscount).toFixed(2)})`
      : ""}`;
  }
  if (campaign.offerType === "FIXED") {
    return `${currency} ${Number(campaign.discountValue).toFixed(2)} off`;
  }
  return null;
}

export function createCustomerRetentionRunner({
  prisma,
  sendTelegramMessage,
  getTelegramStatus = () => "disabled",
  trackingBaseUrl,
  logger = console,
}) {
  let trackingOrigin = null;
  try {
    const parsed = new URL(trackingBaseUrl);
    if (parsed.protocol === "https:" && !parsed.username && !parsed.password) trackingOrigin = parsed.origin;
  } catch {
    trackingOrigin = null;
  }
  const inFlight = new Set();

  async function runAutomationById(automationId, { force = false } = {}) {
    if (typeof sendTelegramMessage !== "function" || getTelegramStatus() !== "running" || !trackingOrigin) {
      return { status: "UNAVAILABLE" };
    }
    if (inFlight.has(automationId)) return { status: "ALREADY_RUNNING" };
    inFlight.add(automationId);
    const now = new Date();
    let run = null;
    let businessId = null;
    try {
      const current = await prisma.customerRetentionAutomation.findUnique({
        where: { id: automationId },
        select: { id: true, businessId: true, enabled: true, nextRunAt: true, lastRunAt: true },
      });
      const ranWithin24Hours = current?.lastRunAt
        && now.getTime() - new Date(current.lastRunAt).getTime() < DAY_MS;
      if (!current?.enabled || ranWithin24Hours
        || (!force && (!current.nextRunAt || current.nextRunAt > now))) {
        return { status: "NOT_DUE" };
      }
      businessId = current.businessId;
      const nextRunAt = new Date(now.getTime() + DAY_MS);
      const claimed = await prisma.customerRetentionAutomation.updateMany({
        where: {
          id: automationId,
          businessId,
          enabled: true,
          nextRunAt: force
            ? current.nextRunAt
            : { equals: current.nextRunAt, lte: now },
          lastRunAt: current.lastRunAt,
        },
        data: { nextRunAt, lastRunAt: now },
      });
      if (claimed.count !== 1) return { status: "NOT_CLAIMED" };

      const automation = await prisma.customerRetentionAutomation.findFirst({
        where: { id: automationId, businessId, enabled: true },
        include: { business: {
          select: {
            id: true, name: true, currency: true, isActive: true,
            subscription: { select: { status: true, currentPeriodEnd: true, plan: { select: { entitlements: true } } } },
          },
        } },
      });
      if (!automation) return { status: "DISABLED" };

      const subscription = automation.business.subscription;
      const periodExpired = subscription?.currentPeriodEnd
        && new Date(subscription.currentPeriodEnd).getTime() <= now.getTime();
      const retentionEnabled = Array.isArray(subscription?.plan?.entitlements?.featureFlags)
        && subscription.plan.entitlements.featureFlags.includes("retention_automation");
      if (!automation.business.isActive || !subscription
        || !["ACTIVE", "TRIALING"].includes(subscription.status) || periodExpired || !retentionEnabled) {
        await prisma.customerRetentionAutomation.updateMany({
          where: { id: automationId, businessId },
          data: { lastRunStatus: "FAILED" },
        });
        return { status: "SUBSCRIPTION_INACTIVE" };
      }

      run = await prisma.customerRetentionRun.create({
        data: { businessId, automationId, status: "RUNNING", startedAt: now },
      });

      const purchaseGroups = await prisma.order.groupBy({
        by: ["customerId"],
        where: { businessId, status: "COMPLETED", customerId: { not: null } },
        _max: { createdAt: true },
        _count: { _all: true },
      });
      const inactiveCutoff = new Date(now.getTime() - automation.inactivityDays * DAY_MS);
      const lapsedIds = purchaseGroups
        .filter((group) => group.customerId && group._max?.createdAt && group._max.createdAt <= inactiveCutoff)
        .sort((a, b) => new Date(a._max.createdAt) - new Date(b._max.createdAt))
        .map((group) => group.customerId);

      let candidates = [];
      if (lapsedIds.length) {
        candidates = await prisma.customer.findMany({
          where: {
            businessId,
            id: { in: lapsedIds },
            marketingOptIn: true,
            telegramId: { not: null },
          },
          select: { id: true, telegramId: true, displayName: true, firstName: true, lastName: true },
        });
      }
      const contactRows = candidates.length
        ? await prisma.customerRetentionContact.findMany({
          where: {
            businessId,
            automationId,
            customerId: { in: candidates.map((customer) => customer.id) },
            lastSentAt: { gte: new Date(now.getTime() - automation.cooldownDays * DAY_MS) },
          },
          select: { customerId: true },
        })
        : [];
      const coolingDown = new Set(contactRows.map((row) => row.customerId));
      const eligible = candidates.filter((customer) => !coolingDown.has(customer.id))
        .slice(0, automation.maxRecipientsPerRun);

      await prisma.customerRetentionRun.update({
        where: { id: run.id },
        data: { eligibleCount: eligible.length },
      });

      if (!eligible.length) {
        await prisma.customerRetentionRun.update({
          where: { id: run.id },
          data: { status: "NO_AUDIENCE", finishedAt: new Date() },
        });
        await prisma.customerRetentionAutomation.updateMany({
          where: { id: automationId, businessId },
          data: { lastRunStatus: "NO_AUDIENCE" },
        });
        return { status: "NO_AUDIENCE", eligibleCount: 0, sentCount: 0 };
      }

      const offerType = automation.offerType || null;
      const offerValidUntil = offerType
        ? new Date(now.getTime() + automation.offerValidDays * DAY_MS)
        : null;
      const campaign = await prisma.marketingCampaign.create({
        data: {
          businessId,
          name: `Win-back · ${now.toISOString().slice(0, 10)} · ${run.id.slice(-6)}`,
          message: automation.messageTemplate,
          audienceSegment: "AT_RISK",
          promotionText: offerType ? "A personal offer for your next visit" : null,
          offerType,
          discountValue: offerType ? Number(automation.discountValue).toFixed(2) : null,
          maxDiscount: offerType && automation.maxDiscount !== null
            ? Number(automation.maxDiscount).toFixed(2)
            : null,
          maxRedemptions: offerType ? eligible.length : null,
          offerValidUntil,
          createdByUserId: automation.updatedByUserId,
        },
      });
      await prisma.customerRetentionRun.update({
        where: { id: run.id },
        data: { campaignId: campaign.id },
      });
      const delivery = await prisma.marketingCampaignDelivery.create({
        data: {
          businessId,
          campaignId: campaign.id,
          status: "SENDING",
          audienceCount: eligible.length,
          startedByUserId: automation.updatedByUserId,
        },
      });

      const tokenExpiry = new Date(now.getTime() + 30 * DAY_MS);
      const tracked = eligible.map((customer) => {
        const token = randomBytes(24).toString("base64url");
        return {
          ...customer,
          tokenHash: createHash("sha256").update(token).digest("hex"),
          trackingUrl: new URL(`/c/${token}`, trackingOrigin).toString(),
        };
      });
      await prisma.$transaction(async (tx) => {
        await tx.campaignDeliveryRecipient.createMany({
          data: tracked.map((customer) => ({
            businessId,
            deliveryId: delivery.id,
            customerId: customer.id,
            telegramChatId: customer.telegramId,
          })),
        });
        await tx.campaignAttribution.createMany({
          data: tracked.map((customer) => ({
            businessId,
            campaignId: campaign.id,
            deliveryId: delivery.id,
            customerId: customer.id,
            tokenHash: customer.tokenHash,
            tokenExpiresAt: tokenExpiry,
          })),
        });
      }, { isolationLevel: "Serializable" });

      const customerById = new Map(tracked.map((customer) => [customer.id, customer]));
      const pending = await prisma.campaignDeliveryRecipient.findMany({
        where: { businessId, deliveryId: delivery.id, status: "PENDING" },
        orderBy: { createdAt: "asc" },
      });
      for (const [index, recipient] of pending.entries()) {
        if (index > 0) await new Promise((resolve) => setTimeout(resolve, 45));
        const stillEnabled = await prisma.customerRetentionAutomation.findFirst({
          where: { id: automationId, businessId, enabled: true },
          select: { id: true },
        });
        if (!stillEnabled) {
          await prisma.campaignDeliveryRecipient.updateMany({
            where: { id: recipient.id, businessId, status: "PENDING" },
            data: { status: "SKIPPED", lastError: "retention_automation_disabled" },
          });
          continue;
        }
        const currentCustomer = await prisma.customer.findFirst({
          where: {
            id: recipient.customerId,
            businessId,
            marketingOptIn: true,
            telegramId: recipient.telegramChatId,
          },
          select: { id: true, displayName: true, firstName: true, lastName: true },
        });
        if (!currentCustomer) {
          await prisma.campaignDeliveryRecipient.updateMany({
            where: { id: recipient.id, businessId, status: "PENDING" },
            data: { status: "SKIPPED", lastError: "consent_revoked_or_telegram_link_changed" },
          });
          continue;
        }
        const claimedRecipient = await prisma.campaignDeliveryRecipient.updateMany({
          where: { id: recipient.id, businessId, status: "PENDING" },
          data: { status: "SENDING", attempts: { increment: 1 } },
        });
        if (claimedRecipient.count !== 1) continue;
        try {
          const customer = customerById.get(recipient.customerId);
          const personalised = automation.messageTemplate
            .replaceAll("{customerName}", safeName(currentCustomer))
            .replaceAll("{businessName}", automation.business.name)
            .trim();
          const offerText = offerDescription(campaign, automation.business.currency);
          const limits = offerType
            ? `Valid for ${automation.offerValidDays} days · One redemption per customer`
            : null;
          const message = [
            personalised,
            offerText,
            limits,
            `— ${automation.business.name}`,
          ].filter(Boolean).join("\n\n");
          const result = await sendTelegramMessage(Number(recipient.telegramChatId), message, {
            reply_markup: {
              inline_keyboard: [[{ text: offerType ? "View your offer" : "Visit us again", url: customer.trackingUrl }]],
            },
          });
          const sentAt = new Date();
          await prisma.campaignDeliveryRecipient.updateMany({
            where: { id: recipient.id, businessId, status: "SENDING" },
            data: {
              status: "SENT",
              telegramMessageId: Number.isInteger(result?.message_id) ? result.message_id : null,
              sentAt,
              lastError: null,
            },
          });
          await prisma.campaignAttribution.updateMany({
            where: { businessId, campaignId: campaign.id, deliveryId: delivery.id, customerId: recipient.customerId, sentAt: null },
            data: { sentAt },
          });
          await prisma.customerRetentionContact.upsert({
            where: { businessId_automationId_customerId: { businessId, automationId, customerId: recipient.customerId } },
            create: { businessId, automationId, customerId: recipient.customerId, lastSentAt: sentAt, lastCampaignId: campaign.id },
            update: { lastSentAt: sentAt, lastCampaignId: campaign.id },
          });
        } catch (error) {
          const code = error?.response?.error_code;
          const description = String(error?.response?.description || error?.message || "telegram_send_failed")
            .replace(/[\r\n]+/g, " ").slice(0, 240);
          await prisma.campaignDeliveryRecipient.updateMany({
            where: { id: recipient.id, businessId, status: "SENDING" },
            data: { status: "FAILED", lastError: code ? `telegram_${code}: ${description}` : description },
          });
        }
      }

      const [sentCount, failedCount, skippedCount] = await Promise.all([
        prisma.campaignDeliveryRecipient.count({ where: { businessId, deliveryId: delivery.id, status: "SENT" } }),
        prisma.campaignDeliveryRecipient.count({ where: { businessId, deliveryId: delivery.id, status: "FAILED" } }),
        prisma.campaignDeliveryRecipient.count({ where: { businessId, deliveryId: delivery.id, status: "SKIPPED" } }),
      ]);
      const deliveryStatus = sentCount === eligible.length ? "SENT" : sentCount > 0 ? "PARTIAL" : "FAILED";
      await prisma.marketingCampaignDelivery.update({
        where: { businessId_id: { businessId, id: delivery.id } },
        data: { status: deliveryStatus, sentCount, failedCount, skippedCount, finishedAt: new Date() },
      });
      const runStatus = sentCount === eligible.length ? "COMPLETED" : sentCount > 0 ? "PARTIAL" : "FAILED";
      await prisma.customerRetentionRun.update({
        where: { id: run.id },
        data: { status: runStatus, eligibleCount: eligible.length, sentCount, failedCount, skippedCount, finishedAt: new Date() },
      });
      await prisma.customerRetentionAutomation.updateMany({
        where: { id: automationId, businessId },
        data: { lastRunStatus: runStatus },
      });
      return { status: runStatus, eligibleCount: eligible.length, sentCount, failedCount, skippedCount, campaignId: campaign.id };
    } catch (error) {
      logger.error?.({ err: error, businessId, automationId }, "[SMARTBIZ] Retention automation run failed");
      if (run) {
        await prisma.customerRetentionRun.updateMany({
          where: { id: run.id, businessId: run.businessId, status: "RUNNING" },
          data: { status: "FAILED", finishedAt: new Date(), lastError: String(error?.message || "run_failed").slice(0, 500) },
        }).catch(() => {});
      }
      if (businessId) {
        await prisma.customerRetentionAutomation.updateMany({
          where: { id: automationId, businessId },
          data: { lastRunStatus: "FAILED" },
        }).catch(() => {});
      }
      return { status: "FAILED" };
    } finally {
      inFlight.delete(automationId);
    }
  }

  async function runDueAutomations() {
    if (typeof sendTelegramMessage !== "function" || getTelegramStatus() !== "running" || !trackingOrigin) {
      return { checked: 0, started: 0, reason: "telegram_or_tracking_unavailable" };
    }
    const due = await prisma.customerRetentionAutomation.findMany({
      where: { enabled: true, nextRunAt: { lte: new Date() } },
      select: { id: true },
      orderBy: { nextRunAt: "asc" },
      take: 20,
    });
    const results = [];
    for (const automation of due) results.push(await runAutomationById(automation.id));
    return { checked: due.length, started: results.filter((result) => !["NOT_DUE", "NOT_CLAIMED", "UNAVAILABLE"].includes(result.status)).length, results };
  }

  return { runDueAutomations, runAutomationById };
}
