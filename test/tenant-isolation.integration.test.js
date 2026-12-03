import test from "node:test";
import assert from "node:assert/strict";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";
import { resolveTenantContext, TenantAccessError } from "../src/auth/tenant-context.js";

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

test("PostgreSQL enforces tenant-scoped relationships and membership boundaries", async () => {
  const suffix = `it-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  let userA, userB, businessA, businessB, customerB, productB, categoryB, orderA, orderB;

  try {
    userA = await prisma.user.create({ data: { telegramId: BigInt(Date.now()) } });
    userB = await prisma.user.create({ data: { telegramId: BigInt(Date.now() + 1) } });

    businessA = await prisma.business.create({
      data: { name: "Tenant A", slug: `tenant-a-${suffix}`, type: "RESTAURANT", createdByUserId: userA.id },
    });
    businessB = await prisma.business.create({
      data: { name: "Tenant B", slug: `tenant-b-${suffix}`, type: "ONLINE_SELLER", createdByUserId: userB.id },
    });

    await prisma.businessMember.createMany({
      data: [
        { businessId: businessA.id, userId: userA.id, role: "OWNER" },
        { businessId: businessB.id, userId: userB.id, role: "OWNER" },
      ],
    });

    customerB = await prisma.customer.create({
      data: { businessId: businessB.id, displayName: "Customer B" },
    });
    categoryB = await prisma.category.create({ data: { businessId: businessB.id, name: "Category B" } });
    productB = await prisma.product.create({
      data: { businessId: businessB.id, categoryId: categoryB.id, name: "Product B", price: "10.00", status: "ACTIVE" },
    });
    orderB = await prisma.order.create({
      data: { businessId: businessB.id, orderNumber: `ORDER-B-${suffix}`, subtotal: "10.00", total: "10.00" },
    });

    await assert.rejects(
      resolveTenantContext({
        prisma,
        telegramId: userA.telegramId.toString(),
        businessId: businessB.id,
      }),
      TenantAccessError,
      "User A must not resolve a tenant context for Business B",
    );

    orderA = await prisma.order.create({
      data: {
        businessId: businessA.id,
        orderNumber: `ORDER-A-${suffix}`,
        subtotal: "10.00",
        total: "10.00",
      },
    });

    await assert.rejects(
      prisma.order.create({
        data: {
          businessId: businessA.id,
          customerId: customerB.id,
          orderNumber: `CROSS-CUSTOMER-${suffix}`,
          subtotal: "10.00",
          total: "10.00",
        },
      }),
    );

    await assert.rejects(
      prisma.orderItem.create({
        data: {
          businessId: businessA.id,
          orderId: orderA.id,
          productId: productB.id,
          productName: "Product B",
          quantity: "1",
          unitPrice: "10.00",
          lineTotal: "10.00",
        },
      }),
    );

    await assert.rejects(prisma.product.create({
      data: { businessId: businessA.id, categoryId: categoryB.id, name: "Cross-tenant category", price: "1.00" },
    }), "A product must not reference another tenant's category");

    await assert.rejects(prisma.inventoryItem.create({
      data: { businessId: businessA.id, productId: productB.id },
    }), "Inventory item must not reference another tenant's product");

    await assert.rejects(prisma.inventoryMovement.create({
      data: { businessId: businessA.id, productId: productB.id, type: "PURCHASE", quantity: "1" },
    }), "Inventory movement must not reference another tenant's product");

    await assert.rejects(prisma.payment.create({
      data: { businessId: businessA.id, orderId: orderB.id, method: "KHQR", amount: "10.00" },
    }), "Payment must not reference another tenant's order");

    await assert.rejects(prisma.booking.create({
      data: {
        businessId: businessA.id, customerId: customerB.id, reference: `CROSS-BOOKING-${suffix}`,
        serviceName: "Consultation", startsAt: new Date(Date.now() + 86400000),
      },
    }), "Booking must not reference another tenant's customer");

    const scopedOrders = await prisma.order.findMany({
      where: { businessId: businessA.id },
    });
    assert.equal(scopedOrders.length, 1);
    assert.equal(scopedOrders[0].id, orderA.id);
  } finally {
    if (businessA) {
      await prisma.orderItem.deleteMany({ where: { businessId: businessA.id } });
      await prisma.order.deleteMany({ where: { businessId: businessA.id } });
      await prisma.businessMember.deleteMany({ where: { businessId: businessA.id } });
      await prisma.business.delete({ where: { id: businessA.id } });
    }
    if (businessB) {
      await prisma.inventoryMovement.deleteMany({ where: { businessId: businessB.id } });
      await prisma.inventoryItem.deleteMany({ where: { businessId: businessB.id } });
      await prisma.product.deleteMany({ where: { businessId: businessB.id } });
      await prisma.customer.deleteMany({ where: { businessId: businessB.id } });
      await prisma.businessMember.deleteMany({ where: { businessId: businessB.id } });
      await prisma.category.deleteMany({ where: { businessId: businessB.id } });
      await prisma.business.delete({ where: { id: businessB.id } });
    }
    if (userA) await prisma.user.delete({ where: { id: userA.id } });
    if (userB) await prisma.user.delete({ where: { id: userB.id } });
  }
});

test.after(async () => {
  await prisma.$disconnect();
});
