export class TenantAccessError extends Error {
  constructor(message = "Business access denied.") {
    super(message);
    this.name = "TenantAccessError";
    this.statusCode = 403;
  }
}

/**
 * Resolve an authorized tenant context from a verified Telegram identity.
 * Never accept a businessId from a client without checking active membership.
 */
export async function resolveTenantContext({ prisma, telegramId, businessId }) {
  if (!prisma?.businessMember || telegramId === undefined || !businessId) {
    throw new TypeError("prisma, telegramId and businessId are required.");
  }

  const membership = await prisma.businessMember.findFirst({
    where: {
      businessId,
      isActive: true,
      user: { telegramId: BigInt(telegramId) },
    },
    select: {
      businessId: true,
      userId: true,
      role: true,
      business: {
        select: { id: true, isActive: true },
      },
    },
  });

  if (!membership || !membership.business?.isActive) {
    throw new TenantAccessError();
  }

  return Object.freeze({
    businessId: membership.businessId,
    userId: membership.userId,
    role: membership.role,
  });
}

export function requireTenantRole(context, allowedRoles) {
  if (!context?.businessId || !Array.isArray(allowedRoles) ||
      !allowedRoles.includes(context.role)) {
    throw new TenantAccessError("Insufficient role for this business action.");
  }
  return context;
}
