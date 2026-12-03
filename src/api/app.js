import Fastify from "fastify";
import { z } from "zod";
import { verifyTelegramInitData, TelegramAuthError } from "../auth/telegram-init-data.js";
import { resolveTenantContext, TenantAccessError } from "../auth/tenant-context.js";

const businessIdSchema = z.string().min(1).max(128).regex(/^[a-zA-Z0-9_-]+$/);

export function createApiServer({ prisma, botToken, getTelegramStatus = () => "starting" }) {
  const app = Fastify({ logger: false, bodyLimit: 1024 * 1024 });

  app.get("/health", async () => ({
    status: "ok",
    service: "SmartBiz",
    telegram: getTelegramStatus(),
    api: "running",
  }));

  app.get("/api/v1/businesses/:businessId/context", async (request, reply) => {
    let identity;
    try {
      const authorization = request.headers.authorization || "";
      if (!authorization.startsWith("tma ")) throw new TelegramAuthError();
      identity = verifyTelegramInitData(authorization.slice(4), botToken);
    } catch (error) {
      const status = error instanceof TelegramAuthError ? 401 : 401;
      return reply.code(status).send({ error: "unauthorized", message: "Valid Telegram Mini App authentication is required." });
    }

    const parsed = businessIdSchema.safeParse(request.params.businessId);
    if (!parsed.success) {
      return reply.code(400).send({ error: "invalid_business_id" });
    }

    try {
      const context = await resolveTenantContext({
        prisma,
        telegramId: identity.telegramId,
        businessId: parsed.data,
      });
      return { businessId: context.businessId, role: context.role };
    } catch (error) {
      if (error instanceof TenantAccessError) {
        return reply.code(403).send({ error: "business_access_denied" });
      }
      request.log.error({ err: error }, "Tenant context resolution failed");
      return reply.code(503).send({ error: "service_unavailable" });
    }
  });

  return app;
}
