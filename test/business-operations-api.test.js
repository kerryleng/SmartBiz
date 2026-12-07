import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createApiServer } from "../src/api/app.js";

const token = "operations-test-token";
function signedInitData() {
  const params = new URLSearchParams({
    auth_date: String(Math.floor(Date.now() / 1000)),
    user: JSON.stringify({ id: 778899, first_name: "Merchant" }),
  });
  const data = [...params.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`).join("\n");
  const secret = createHmac("sha256", "WebAppData").update(token).digest();
  params.set("hash", createHmac("sha256", secret).update(data).digest("hex"));
  return params.toString();
}
const headers = { authorization: `tma ${signedInitData()}` };
function basePrisma(role = "OWNER") {
  const prisma = {
    $transaction: async (operation) => typeof operation === "function" ? operation(prisma) : Promise.all(operation),
    businessMember: { findFirst: async () => ({
      businessId: "tenant-one", userId: "user-one", role, business: { id: "tenant-one", isActive: true },
    }) },
    subscription: { findUnique: async () => ({
      status: "ACTIVE",
      plan: { id: "plan-test", code: "PRO_PLUS", name: "Pro+", entitlements: { tier: "PRO_PLUS", featureFlags: ["crm", "marketing_campaigns", "loyalty", "analytics", "retention_automation"], limits: { products: 100, customers: 100, campaignsPerMonth: 100 } } },
    }) },
  };
  return prisma;
}


test("order status transitions are tenant-scoped and audited", async () => {
  const prisma = basePrisma();
  let history;
  let updateArgs;
  prisma.order = {
    findFirst: async ({ where }) => {
      assert.deepEqual(where, { id: "order-a", businessId: "tenant-one" });
      return { id: "order-a", status: "PENDING" };
    },
  };
  prisma.$transaction = async (callback, options) => {
    assert.deepEqual(options, { isolationLevel: "Serializable" });
    return callback({
      order: {
        updateMany: async (args) => {
          updateArgs = args;
          return { count: 1 };
        },
        findFirst: async () => ({ id: "order-a", businessId: "tenant-one", status: "CONFIRMED" }),
      },
      orderStatusHistory: {
        create: async ({ data }) => { history = data; return { id: "history-a", ...data }; },
      },
    });
  };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/orders/order-a/status", headers,
    payload: { status: "CONFIRMED" },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().status, "CONFIRMED");
  assert.deepEqual(updateArgs, {
    where: { id: "order-a", businessId: "tenant-one", status: "PENDING" },
    data: { status: "CONFIRMED" },
  });
  assert.deepEqual(history, {
    businessId: "tenant-one", orderId: "order-a",
    previousStatus: "PENDING", newStatus: "CONFIRMED", changedByUserId: "user-one",
  });
  await app.close();
});

test("order status API rejects invalid transitions and prevents writes by staff", async () => {
  const prisma = basePrisma();
  let transactionCalled = false;
  prisma.order = { findFirst: async () => ({ id: "order-a", status: "PENDING" }) };
  prisma.$transaction = async () => { transactionCalled = true; throw new Error("must not run"); };
  const app = createApiServer({ prisma, botToken: token });
  const invalid = await app.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/orders/order-a/status", headers,
    payload: { status: "READY" },
  });
  assert.equal(invalid.statusCode, 409);
  assert.equal(invalid.json().error, "invalid_status_transition");
  assert.equal(transactionCalled, false);
  await app.close();

  const staffPrisma = basePrisma("STAFF");
  staffPrisma.order = { findFirst: async () => { throw new Error("staff must be denied before order lookup"); } };
  const staffApp = createApiServer({ prisma: staffPrisma, botToken: token });
  const denied = await staffApp.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/orders/order-a/status", headers,
    payload: { status: "CONFIRMED" },
  });
  assert.equal(denied.statusCode, 403);
  await staffApp.close();
});

test("product list is always scoped to the authenticated tenant", async () => {
  const prisma = basePrisma();
  prisma.product = { count: async ({ where }) => {
    assert.equal(where.businessId, "tenant-one");
    return 1;
  }, findMany: async (args) => {
    assert.equal(args.where.businessId, "tenant-one");
    assert.deepEqual(args.include, { category: { select: { id: true, name: true } } });
    return [{ id: "product-a", businessId: "tenant-one", category: { id: "category-a", name: "Drinks" } }];
  } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/products", headers,
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json()[0].businessId, "tenant-one");
  await app.close();
});

test("staff cannot create products", async () => {
  const prisma = basePrisma("STAFF");
  prisma.product = { create: async () => { throw new Error("must not be called"); } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/businesses/tenant-one/products",
    headers,
    payload: { name: "Test product", price: 5 },
  });
  assert.equal(response.statusCode, 403);
  await app.close();
});

test("clinic booking endpoints reject non-clinic businesses", async () => {
  const prisma = basePrisma("OWNER");
  prisma.business = { findFirst: async () => null };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/businesses/tenant-one/bookings",
    headers,
    payload: { serviceName: "Consultation", startsAt: "2026-12-03T09:00:00.000Z" },
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().error, "booking_not_available_for_business_type");
  await app.close();
});



test("weekly booking availability is tenant scoped and validates seven days", async () => {
  const prisma = basePrisma();
  prisma.business = { findFirst: async () => ({ id: "tenant-one", type: "SERVICE" }) };
  let saved;
  prisma.businessAvailability = {
    deleteMany: async ({ where }) => assert.deepEqual(where, { businessId: "tenant-one" }),
    createMany: async ({ data }) => { saved = data; return { count: data.length }; },
    findMany: async () => saved || [],
  };
  prisma.$transaction = async (callback) => callback({ businessAvailability: prisma.businessAvailability });
  const app = createApiServer({ prisma, botToken: token });
  const days = Array.from({ length: 7 }, (_, weekday) => ({
    weekday, openTime: "09:00", closeTime: "17:00", isClosed: weekday === 0,
  }));
  const response = await app.inject({
    method: "PUT", url: "/api/v1/businesses/tenant-one/booking-availability", headers,
    payload: { days },
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(saved.length, 7);
  const invalid = await app.inject({
    method: "PUT", url: "/api/v1/businesses/tenant-one/booking-availability", headers,
    payload: { days: [{ weekday: 1, openTime: "18:00", closeTime: "09:00", isClosed: false }] },
  });
  assert.equal(invalid.statusCode, 400);
  await app.close();
});

test("public service availability returns future slots for the selected service duration", async () => {
  const prisma = basePrisma();
  prisma.business = { findFirst: async () => ({ id: "tenant-one", type: "SERVICE", timezone: "Asia/Phnom_Penh" }) };
  prisma.product = { findFirst: async ({ where }) => where.status === "ACTIVE"
    ? { id: "service-one", durationMinutes: 60 } : null };
  prisma.businessAvailability = { findFirst: async () => ({
    weekday: 1, openTime: "09:00", closeTime: "12:00", isClosed: false,
  }) };
  prisma.booking = { findMany: async () => [] };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/public/stores/demo-service/availability?serviceId=service-one&date=2027-01-04",
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().durationMinutes, 60);
  assert.ok(response.json().slots.includes("09:00"));
  assert.ok(response.json().slots.includes("10:00"));
  assert.ok(!response.json().slots.includes("12:00"));
  await app.close();
});

test("public service booking lifecycle blocks occupied slots and cancellation reopens availability", async () => {
  const prisma = basePrisma();
  const bookings = [];
  const customers = [];
  prisma.business = { findFirst: async ({ where }) => {
    assert.deepEqual(where, { slug: "demo-service", isActive: true });
    return { id: "tenant-one", type: "SERVICE", timezone: "Asia/Phnom_Penh" };
  } };
  prisma.product = { findFirst: async ({ where }) => {
    assert.deepEqual(where, { id: "service-one", businessId: "tenant-one", status: "ACTIVE" });
    return { id: "service-one", name: "Consultation", durationMinutes: 60 };
  } };
  prisma.businessAvailability = { findFirst: async ({ where }) => {
    assert.deepEqual(where, { businessId: "tenant-one", weekday: 1 });
    return { weekday: 1, openTime: "09:00", closeTime: "12:00", isClosed: false };
  } };
  prisma.booking = {
    findMany: async ({ where }) => bookings
      .filter((booking) => booking.businessId === where.businessId
        && booking.status !== "CANCELED"
        && booking.startsAt < where.startsAt.lt
        && booking.endsAt > where.OR[0].endsAt.gt)
      .map(({ startsAt, endsAt }) => ({ startsAt, endsAt })),
    updateMany: async ({ where, data }) => {
      const booking = bookings.find((item) => item.id === where.id
        && item.businessId === where.businessId
        && where.status.in.includes(item.status));
      if (!booking) return { count: 0 };
      booking.status = data.status;
      return { count: 1 };
    },
    findFirst: async ({ where }) => {
      const booking = bookings.find((item) => item.id === where.id && item.businessId === where.businessId);
      return booking ? { ...booking, customer: customers.find((item) => item.id === booking.customerId) } : null;
    },
  };
  prisma.$transaction = async (callback, options) => {
    assert.deepEqual(options, { isolationLevel: "Serializable" });
    return callback({
      booking: {
        updateMany: async ({ where, data }) => {
          const booking = bookings.find((item) => item.id === where.id
            && item.businessId === where.businessId
            && where.status.in.includes(item.status));
          if (!booking) return { count: 0 };
          booking.status = data.status;
          return { count: 1 };
        },
        findFirst: async ({ where }) => where.id
          ? bookings.find((item) => item.id === where.id && item.businessId === where.businessId) || null
          : bookings.find((item) => item.businessId === where.businessId
            && item.status !== "CANCELED"
            && item.startsAt < where.startsAt.lt
            && item.endsAt > where.endsAt.gt) || null,
        create: async ({ data }) => {
          const booking = { id: `booking-${bookings.length + 1}`, ...data, status: "REQUESTED" };
          bookings.push(booking);
          return {
            id: booking.id, reference: booking.reference, serviceName: booking.serviceName,
            startsAt: booking.startsAt, endsAt: booking.endsAt, status: booking.status,
          };
        },
      },
      customer: {
        findFirst: async ({ where }) => customers.find((item) => item.businessId === where.businessId && item.phone === where.phone) || null,
        create: async ({ data }) => {
          const customer = { id: `customer-${customers.length + 1}`, ...data };
          customers.push(customer);
          return { id: customer.id };
        },
      },
    });
  };

  const app = createApiServer({ prisma, botToken: token });
  const availabilityUrl = "/api/v1/public/stores/demo-service/availability?serviceId=service-one&date=2027-01-04";
  const before = await app.inject({ method: "GET", url: availabilityUrl });
  assert.equal(before.statusCode, 200, before.body);
  assert.ok(before.json().slots.includes("09:00"));

  const requested = await app.inject({
    method: "POST",
    url: "/api/v1/public/stores/demo-service/bookings",
    payload: {
      serviceId: "service-one", date: "2027-01-04", time: "09:00",
      customerName: "Test Customer", customerPhone: "+855 12 345 678",
      customerNote: "Please call on arrival",
    },
  });
  assert.equal(requested.statusCode, 201, requested.body);
  assert.equal(requested.json().booking.status, "REQUESTED");
  assert.equal(customers.length, 1);
  assert.equal(customers[0].businessId, "tenant-one");
  assert.equal(customers[0].phone, "+85512345678");
  assert.equal(bookings.length, 1);

  const occupied = await app.inject({ method: "GET", url: availabilityUrl });
  assert.equal(occupied.statusCode, 200, occupied.body);
  assert.ok(!occupied.json().slots.includes("09:00"));

  const confirmed = await app.inject({
    method: "PATCH",
    url: `/api/v1/businesses/tenant-one/bookings/${requested.json().booking.id}/status`,
    headers,
    payload: { status: "CONFIRMED" },
  });
  assert.equal(confirmed.statusCode, 200, confirmed.body);
  assert.equal(confirmed.json().status, "CONFIRMED");

  const canceled = await app.inject({
    method: "PATCH",
    url: `/api/v1/businesses/tenant-one/bookings/${requested.json().booking.id}/status`,
    headers,
    payload: { status: "CANCELED" },
  });
  assert.equal(canceled.statusCode, 200, canceled.body);
  assert.equal(canceled.json().status, "CANCELED");

  const reopened = await app.inject({ method: "GET", url: availabilityUrl });
  assert.equal(reopened.statusCode, 200, reopened.body);
  assert.ok(reopened.json().slots.includes("09:00"));
  await app.close();
});

test("public booking rejects a slot taken between availability lookup and transaction", async () => {
  const prisma = basePrisma();
  prisma.business = { findFirst: async () => ({
    id: "tenant-one", type: "SERVICE", timezone: "Asia/Phnom_Penh",
  }) };
  prisma.product = { findFirst: async () => ({
    id: "service-one", name: "Consultation", durationMinutes: 60,
  }) };
  prisma.businessAvailability = { findFirst: async () => ({
    weekday: 1, openTime: "09:00", closeTime: "12:00", isClosed: false,
  }) };
  prisma.booking = { findMany: async () => [] };
  let customerLookupCalled = false;
  prisma.$transaction = async (callback, options) => {
    assert.deepEqual(options, { isolationLevel: "Serializable" });
    return callback({
      booking: {
        findFirst: async ({ where }) => {
          assert.equal(where.businessId, "tenant-one");
          assert.equal(where.status.not, "CANCELED");
          return { id: "concurrent-booking" };
        },
        create: async () => { throw new Error("conflicting slot must not be created"); },
      },
      customer: {
        findFirst: async () => { customerLookupCalled = true; return null; },
        create: async () => { throw new Error("customer must not be created for a conflict"); },
      },
    });
  };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/public/stores/demo-service/bookings",
    payload: {
      serviceId: "service-one", date: "2027-01-04", time: "09:00",
      customerName: "Test Customer", customerPhone: "+85512345678",
    },
  });
  assert.equal(response.statusCode, 409);
  assert.equal(response.json().error, "booking_slot_unavailable");
  assert.equal(customerLookupCalled, false);
  await app.close();
});



test("service booking intelligence returns tenant-scoped demand, repeat-visit and attendance insights", async () => {
  const prisma = basePrisma();
  const now = Date.now();
  const currentStarts = [1, 2, 3, 4, 5].map((daysAgo) => new Date(now - daysAgo * 86400000));
  const sampledBookings = currentStarts.map((startsAt) => ({ startsAt }));
  let currentQuerySeen = false;
  let previousQuerySeen = false;

  prisma.business = { findFirst: async ({ where }) => {
    assert.deepEqual(where, { id: "tenant-one" });
    return { type: "SERVICE", timezone: "Asia/Phnom_Penh", currency: "USD" };
  } };
  prisma.booking = {
    groupBy: async ({ by, where }) => {
      assert.equal(where.businessId, "tenant-one");
      if (by.includes("status")) {
        if (where.startsAt.gte.getTime() < now - 45 * 86400000) {
          previousQuerySeen = true;
          return [{ status: "CONFIRMED", _count: { _all: 2 } }];
        }
        currentQuerySeen = true;
        return [
          { status: "COMPLETED", _count: { _all: 2 } },
          { status: "CANCELED", _count: { _all: 1 } },
          { status: "NO_SHOW", _count: { _all: 1 } },
          { status: "REQUESTED", _count: { _all: 1 } },
        ];
      }
      if (by.includes("serviceName")) {
        return [
          { serviceId: "service-a", serviceName: "Consultation", _count: { _all: 3 } },
          { serviceId: "service-b", serviceName: "Follow-up", _count: { _all: 2 } },
        ];
      }
      if (by.includes("customerId")) {
        return [
          { customerId: "customer-a", _count: { _all: 2 } },
          { customerId: "customer-b", _count: { _all: 1 } },
          { customerId: "customer-c", _count: { _all: 1 } },
          { customerId: "customer-d", _count: { _all: 1 } },
        ];
      }
      throw new Error("Unexpected booking groupBy");
    },
    findMany: async ({ where, take }) => {
      assert.equal(where.businessId, "tenant-one");
      assert.equal(take, 501);
      return sampledBookings;
    },
    count: async ({ where }) => {
      assert.deepEqual(where, {
        businessId: "tenant-one",
        startsAt: { gt: where.startsAt.gt, lte: where.startsAt.lte },
        status: { not: "CANCELED" },
      });
      return 2;
    },
  };
  prisma.payment = { findMany: async ({ where }) => {
    assert.equal(where.businessId, "tenant-one");
    assert.equal(where.bookingId.not, null);
    assert.equal(where.status, "VERIFIED");
    return [];
  } };
  prisma.businessAvailability = {
    findMany: async ({ where }) => {
      assert.deepEqual(where, { businessId: "tenant-one" });
      return [{ weekday: 0, isClosed: true }, { weekday: 1, isClosed: false }];
    },
  };

  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/businesses/tenant-one/dashboard/booking-intelligence?days=30",
    headers,
  });
  assert.equal(response.statusCode, 200, response.body);
  const result = response.json();
  assert.equal(result.bookings.total, 5);
  assert.equal(result.bookings.completed, 2);
  assert.equal(result.bookings.requested, 1);
  assert.equal(result.bookings.canceled, 1);
  assert.equal(result.bookings.noShow, 1);
  assert.equal(result.bookings.changePercent, 150);
  assert.equal(result.customers.uniqueCustomers, 4);
  assert.equal(result.customers.repeatCustomers, 1);
  assert.equal(result.customers.repeatBookingRate, 25);
  assert.equal(result.topServices[0].serviceName, "Consultation");
  assert.equal(result.upcomingNext7Days, 2);
  assert.equal(result.sample.analysedBookings, 5);
  assert.equal(result.sample.limitReached, false);
  assert.ok(result.peakDays.length > 0);
  assert.ok(result.peakTimes.length > 0);
  assert.equal(currentQuerySeen, true);
  assert.equal(previousQuerySeen, true);
  await app.close();

  const nonService = basePrisma();
  nonService.business = { findFirst: async () => ({ type: "RESTAURANT", timezone: "Asia/Phnom_Penh" }) };
  const deniedApp = createApiServer({ prisma: nonService, botToken: token });
  const denied = await deniedApp.inject({
    method: "GET",
    url: "/api/v1/businesses/tenant-one/dashboard/booking-intelligence",
    headers,
  });
  assert.equal(denied.statusCode, 403);
  assert.equal(denied.json().error, "booking_not_available_for_business_type");
  await deniedApp.close();
});

test("Smart AI dashboard returns completed revenue and tenant-safe sales insights", async () => {
  const prisma = basePrisma();
  let firstGroupWhere;
  prisma.order = {
    groupBy: async ({ by, where }) => {
      if (by.includes("currency")) return [{
        currency: "USD", _sum: { total: "120.00" }, _count: { _all: 6 },
      }];
      if (by.includes("customerId") && where.createdAt) {
        firstGroupWhere = where;
        return [
          { customerId: "customer-a", _count: { _all: 2 } },
          { customerId: "customer-b", _count: { _all: 1 } },
        ];
      }
      return [{ customerId: "customer-a", _min: { createdAt: new Date(Date.now() - 2 * 86400000) } },
        { customerId: "customer-b", _min: { createdAt: new Date(Date.now() - 1 * 86400000) } }];
    },
    findMany: async ({ where, take }) => {
      assert.equal(where.businessId, "tenant-one");
      assert.equal(where.status, "COMPLETED");
      assert.equal(take, 501);
      return [];
    },
  };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/dashboard/intelligence?days=30", headers,
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().completedOrderCount, 6);
  assert.equal(response.json().revenueByCurrency[0].revenue, 120);
  assert.equal(response.json().customers.purchasingCustomers, 2);
  assert.equal(response.json().customers.repeatPurchasers, 1);
  assert.equal(response.json().recommendations[0].type, "DATA");
  assert.equal(firstGroupWhere.businessId, "tenant-one");
  await app.close();
});

test("inactive subscriptions cannot use tenant APIs", async () => {
  const prisma = basePrisma();
  prisma.subscription.findUnique = async () => ({
    status: "PAST_DUE",
    plan: { id: "plan-free", code: "FREE", name: "Free", entitlements: { tier: "FREE", featureFlags: [], limits: {} } },
  });
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/context", headers,
  });
  assert.equal(response.statusCode, 402);
  assert.equal(response.json().error, "subscription_inactive");
  assert.equal(response.json().details.status, "PAST_DUE");
  await app.close();
});

test("tenant subscription endpoint returns server-side plan entitlements", async () => {
  const prisma = basePrisma();
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/subscription", headers,
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().status, "ACTIVE");
  assert.equal(response.json().plan.code, "PRO_PLUS");
  assert.deepEqual(response.json().plan.entitlements.limits, { products: 100, customers: 100, campaignsPerMonth: 100 });
  await app.close();
});

test("malformed plan entitlements fail closed", async () => {
  const prisma = basePrisma();
  prisma.subscription.findUnique = async () => ({
    status: "ACTIVE",
    plan: { id: "plan-free", code: "FREE", name: "Free", entitlements: null },
  });
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/context", headers,
  });
  assert.equal(response.statusCode, 503);
  assert.equal(response.json().error, "plan_configuration_error");
  await app.close();
});

test("order list is scoped to the active tenant", async () => {
  const prisma = basePrisma();
  prisma.order = { count: async ({ where }) => {
    assert.deepEqual(where, { businessId: "tenant-one" });
    return 1;
  }, findMany: async (args) => {
    assert.deepEqual(args.where, { businessId: "tenant-one" });
    return [{ id: "order-a", businessId: "tenant-one", total: "12.00" }];
  } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/orders", headers,
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json()[0].businessId, "tenant-one");
  await app.close();
});

test("product creation assigns the authenticated tenant and validates input", async () => {
  const prisma = basePrisma();
  prisma.product = { create: async ({ data }) => {
    assert.equal(data.businessId, "tenant-one");
    assert.equal(data.name, "Coffee");
    assert.equal(data.price, "2.50");
    assert.equal(data.trackInventory, true);
    return { id: "product-new", ...data };
  } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/products", headers,
    payload: { name: "Coffee", price: 2.5, status: "ACTIVE", trackInventory: true },
  });
  assert.equal(response.statusCode, 201);
  assert.equal(response.json().businessId, "tenant-one");
  const invalid = await app.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/products", headers,
    payload: { name: "", price: -1, businessId: "tenant-two" },
  });
  assert.equal(invalid.statusCode, 400);
  await app.close();
});

test("customer creation assigns tenant on server and rejects staff role", async () => {
  const prisma = basePrisma();
  prisma.customer = { create: async ({ data }) => {
    assert.equal(data.businessId, "tenant-one");
    return { id: "customer-new", ...data };
  } };
  const app = createApiServer({ prisma, botToken: token });
  const created = await app.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/customers", headers,
    payload: { displayName: "Sokha", phone: "012345678" },
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.json().businessId, "tenant-one");
  await app.close();

  const staffApp = createApiServer({ prisma: basePrisma("STAFF"), botToken: token });
  const denied = await staffApp.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/customers", headers,
    payload: { displayName: "Not allowed" },
  });
  assert.equal(denied.statusCode, 403);
  await staffApp.close();
});

test("expired billing period blocks tenant API even if status says ACTIVE", async () => {
  const prisma = basePrisma();
  prisma.subscription.findUnique = async () => ({
    status: "ACTIVE",
    currentPeriodEnd: new Date("2020-01-01T00:00:00.000Z"),
    plan: { id: "plan-free", code: "FREE", name: "Free", entitlements: { tier: "FREE", featureFlags: [], limits: {} } },
  });
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/context", headers,
  });
  assert.equal(response.statusCode, 402);
  assert.equal(response.json().details.status, "EXPIRED");
  await app.close();
});

test("malformed entitlement shape and missing plan fail closed", async () => {
  const prisma = basePrisma();
  prisma.subscription.findUnique = async () => ({
    status: "ACTIVE",
    plan: { id: "plan-free", code: "FREE", name: "Free", entitlements: { tier: "FREE", featureFlags: "not-an-array", limits: {} } },
  });
  const app = createApiServer({ prisma, botToken: token });
  const malformed = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/context", headers,
  });
  assert.equal(malformed.statusCode, 503);
  assert.equal(malformed.json().error, "plan_configuration_error");
  prisma.subscription.findUnique = async () => ({ status: "ACTIVE", plan: null });
  const missing = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/context", headers,
  });
  assert.equal(missing.statusCode, 503);
  assert.equal(missing.json().error, "plan_configuration_error");
  await app.close();
});

test("dashboard summary aggregates only the authenticated tenant", async () => {
  const prisma = basePrisma();
  prisma.product = { count: async ({ where }) => { assert.deepEqual(where, { businessId: "tenant-one", status: "ACTIVE" }); return 4; } };
  prisma.customer = { count: async ({ where }) => { assert.deepEqual(where, { businessId: "tenant-one" }); return 12; } };
  prisma.order = {
    count: async ({ where }) => { assert.deepEqual(where, { businessId: "tenant-one" }); return 20; },
    aggregate: async ({ where }) => {
      assert.deepEqual(where, { businessId: "tenant-one", status: "COMPLETED" });
      return { _sum: { total: "125.50" }, _count: { _all: 7 } };
    },
  };
  prisma.inventoryItem = { findMany: async ({ where }) => {
    assert.deepEqual(where, { businessId: "tenant-one" });
    return [{ quantity: "2", lowStockAt: "5" }, { quantity: "10", lowStockAt: "5" }, { quantity: "1", lowStockAt: null }];
  } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/dashboard/summary", headers,
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), {
    productCount: 4, customerCount: 12, orderCount: 20, inventoryCount: 3,
    lowStockItems: 1, completedOrderCount: 7, completedSalesTotal: 125.5,
  });
  await app.close();
});

test("profile updates are owner/admin-only and server-scoped", async () => {
  const prisma = basePrisma();
  prisma.business = { update: async ({ where, data }) => {
    assert.deepEqual(where, { id: "tenant-one" });
    assert.equal(data.name, "Updated Cafe");
    assert.equal(data.logoUrl, "https://res.cloudinary.com/demo-cloud/image/upload/v1/smartbiz/tenant-one/branding/logo.png");
    return { id: "tenant-one", ...data };
  } };
  const app = createApiServer({ prisma, botToken: token });
  const updated = await app.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/profile", headers,
    payload: {
      name: "Updated Cafe",
      currency: "KHR",
      logoUrl: "https://res.cloudinary.com/demo-cloud/image/upload/v1/smartbiz/tenant-one/branding/logo.png",
    },
  });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.json().name, "Updated Cafe");
  assert.equal(updated.json().logoUrl, "https://res.cloudinary.com/demo-cloud/image/upload/v1/smartbiz/tenant-one/branding/logo.png");
  const invalidLogo = await app.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/profile", headers,
    payload: { logoUrl: "https://example.com/externally-hosted-logo.png" },
  });
  assert.equal(invalidLogo.statusCode, 400);
  await app.close();

  const staffApp = createApiServer({ prisma: basePrisma("STAFF"), botToken: token });
  const denied = await staffApp.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/profile", headers,
    payload: { name: "Unauthorized change" },
  });
  assert.equal(denied.statusCode, 403);
  await staffApp.close();
});

test("role matrix: staff reads but cannot write; manager writes but cannot administer", async () => {
  const staff = basePrisma("STAFF");
  staff.product = { count: async ({ where }) => {
    assert.deepEqual(where, { businessId: "tenant-one" });
    return 1;
  }, findMany: async ({ where }) => {
    assert.deepEqual(where, { businessId: "tenant-one" });
    return [{ id: "p1", businessId: "tenant-one" }];
  }, create: async () => { throw new Error("staff write must be denied"); } };
  const staffApp = createApiServer({ prisma: staff, botToken: token });
  const staffRead = await staffApp.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/products", headers,
  });
  assert.equal(staffRead.statusCode, 200);
  const staffWrite = await staffApp.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/products", headers,
    payload: { name: "Blocked", price: 1 },
  });
  assert.equal(staffWrite.statusCode, 403);
  await staffApp.close();

  const manager = basePrisma("MANAGER");
  manager.product = { create: async ({ data }) => ({ id: "manager-product", ...data }) };
  manager.business = { update: async () => { throw new Error("manager profile admin action must be denied"); } };
  const managerApp = createApiServer({ prisma: manager, botToken: token });
  const managerWrite = await managerApp.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/products", headers,
    payload: { name: "Allowed manager product", price: 1 },
  });
  assert.equal(managerWrite.statusCode, 201);
  const managerAdmin = await managerApp.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/profile", headers,
    payload: { name: "Blocked profile change" },
  });
  assert.equal(managerAdmin.statusCode, 403);
  await managerApp.close();
});


test("payment list is scoped to the active tenant and includes minimal order details", async () => {
  const prisma = basePrisma();
  prisma.payment = { findMany: async (args) => {
    assert.deepEqual(args.where, { businessId: "tenant-one" });
    assert.equal(args.take, 100);
    assert.deepEqual(args.include.order.select, {
      id: true, orderNumber: true, total: true, currency: true, status: true,
    });
    assert.equal(args.include.statusHistory.take, 10);
    assert.equal(args.include.statusHistory.orderBy.createdAt, "desc");
    assert.deepEqual(args.include.statusHistory.select.changedBy.select, {
      firstName: true, lastName: true, username: true,
    });
    return [{ id: "payment-a", businessId: "tenant-one", orderId: "order-a", status: "PENDING", statusHistory: [] }];
  } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/payments", headers,
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json()[0].businessId, "tenant-one");
  await app.close();
});

test("payment creation reserves only the requested amount against an order balance", async () => {
  const prisma = basePrisma();
  let createArgs;
  let auditCreateArgs;
  prisma.$transaction = async (callback, options) => {
    assert.deepEqual(options, { isolationLevel: "Serializable" });
    return callback({
      order: { findFirst: async ({ where }) => {
        assert.deepEqual(where, { id: "order-a", businessId: "tenant-one" });
        return { id: "order-a", total: "15.00", currency: "KHR", status: "COMPLETED" };
      } },
      payment: {
        aggregate: async ({ where }) => {
          assert.deepEqual(where, {
            businessId: "tenant-one", orderId: "order-a",
            status: { in: ["PENDING", "VERIFYING", "VERIFIED"] },
          });
          return { _sum: { amount: "10.00" } };
        },
        create: async (args) => {
          createArgs = args;
          return { id: "payment-new", status: "PENDING", ...args.data };
        },
        findFirst: async ({ where, include }) => ({
          id: where.id, status: "PENDING", order: { id: "order-a" },
          statusHistory: [{ newStatus: "PENDING" }],
        }),
      },
      paymentStatusHistory: { create: async (args) => { auditCreateArgs = args; return args.data; } },
    });
  };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/payments", headers,
    payload: { orderId: "order-a", method: "KHQR", amount: 5, providerReference: "KHQR-123" },
  });
  assert.equal(response.statusCode, 201, response.body);
  assert.equal(response.json().status, "PENDING");
  assert.deepEqual(createArgs.data, {
    businessId: "tenant-one", orderId: "order-a", bookingId: null, method: "KHQR",
    amount: "5.00", currency: "KHR", providerReference: "KHQR-123", status: "PENDING",
  });
  assert.deepEqual(auditCreateArgs.data, {
    businessId: "tenant-one", paymentId: "payment-new",
    previousStatus: null, newStatus: "PENDING", changedByUserId: "user-one",
  });
  await app.close();
});

test("payment creation rejects overpayment, canceled orders and staff writes", async () => {
  const overpaid = basePrisma();
  overpaid.$transaction = async (callback) => callback({
    order: { findFirst: async () => ({ id: "order-a", total: "12.00", currency: "USD", status: "PENDING" }) },
    payment: { aggregate: async () => ({ _sum: { amount: "10.00" } }), create: async () => {
      throw new Error("must reject before create");
    } },
  });
  const app = createApiServer({ prisma: overpaid, botToken: token });
  const invalidPrecision = await app.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/payments", headers,
    payload: { orderId: "order-a", method: "CASH", amount: 1.005 },
  });
  assert.equal(invalidPrecision.statusCode, 400);

  const tooMuch = await app.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/payments", headers,
    payload: { orderId: "order-a", method: "CASH", amount: 3 },
  });
  assert.equal(tooMuch.statusCode, 409);
  assert.equal(tooMuch.json().error, "payment_exceeds_balance");
  await app.close();

  const canceled = basePrisma();
  canceled.$transaction = async (callback) => callback({
    order: { findFirst: async () => ({ id: "order-a", total: "12.00", currency: "USD", status: "CANCELED" }) },
    payment: { aggregate: async () => ({ _sum: { amount: "0.00" } }), create: async () => {
      throw new Error("canceled order must not accept a payment");
    } },
  });
  const canceledApp = createApiServer({ prisma: canceled, botToken: token });
  const canceledResult = await canceledApp.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/payments", headers,
    payload: { orderId: "order-a", method: "CASH", amount: 1 },
  });
  assert.equal(canceledResult.statusCode, 409);
  assert.equal(canceledResult.json().error, "payment_order_canceled");
  await canceledApp.close();

  const staff = basePrisma("STAFF");
  staff.$transaction = async () => { throw new Error("staff must be denied before payment write"); };
  const staffApp = createApiServer({ prisma: staff, botToken: token });
  const staffResult = await staffApp.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/payments", headers,
    payload: { orderId: "order-a", method: "CASH", amount: 1 },
  });
  assert.equal(staffResult.statusCode, 403);
  await staffApp.close();
});

test("payment verification is tenant-scoped, role-controlled and prevents over-settlement", async () => {
  const prisma = basePrisma();
  let updateArgs;
  let findArgs;
  let auditCreateArgs;
  prisma.payment = {
    findFirst: async ({ where }) => {
      assert.deepEqual(where, { id: "payment-a", businessId: "tenant-one" });
      return { id: "payment-a", orderId: "order-a", amount: "7.00", status: "PENDING" };
    },
  };
  prisma.$transaction = async (callback, options) => {
    assert.deepEqual(options, { isolationLevel: "Serializable" });
    return callback({
      order: { findFirst: async () => ({ id: "order-a", total: "10.00" }) },
      payment: {
        aggregate: async ({ where }) => {
          assert.deepEqual(where, {
            businessId: "tenant-one", orderId: "order-a", status: "VERIFIED", id: { not: "payment-a" },
          });
          return { _sum: { amount: "3.00" } };
        },
        updateMany: async (args) => { updateArgs = args; return { count: 1 }; },
        findFirst: async (args) => {
          findArgs = args;
          return { id: "payment-a", status: "VERIFIED", verifiedAt: new Date(), settledAt: new Date(), statusHistory: [] };
        },
      },
      paymentStatusHistory: { create: async (args) => { auditCreateArgs = args; return args.data; } },
    });
  };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/payments/payment-a/status", headers,
    payload: { status: "VERIFIED" },
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().status, "VERIFIED");
  assert.deepEqual(updateArgs.where, { id: "payment-a", businessId: "tenant-one", status: "PENDING" });
  assert.equal(updateArgs.data.status, "VERIFIED");
  assert.ok(updateArgs.data.verifiedAt instanceof Date);
  assert.ok(updateArgs.data.settledAt instanceof Date);
  assert.deepEqual(findArgs.where, { id: "payment-a", businessId: "tenant-one" });
  assert.deepEqual(auditCreateArgs.data, {
    businessId: "tenant-one", paymentId: "payment-a",
    previousStatus: "PENDING", newStatus: "VERIFIED", changedByUserId: "user-one",
  });
  await app.close();

  const overpay = basePrisma();
  overpay.payment = { findFirst: async () => ({ id: "payment-a", orderId: "order-a", amount: "7.00", status: "PENDING" }) };
  let updateCalled = false;
  overpay.$transaction = async (callback) => callback({
    order: { findFirst: async () => ({ id: "order-a", total: "10.00" }) },
    payment: {
      aggregate: async () => ({ _sum: { amount: "5.00" } }),
      updateMany: async () => { updateCalled = true; return { count: 1 }; },
    },
  });
  const overpayApp = createApiServer({ prisma: overpay, botToken: token });
  const rejected = await overpayApp.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/payments/payment-a/status", headers,
    payload: { status: "VERIFIED" },
  });
  assert.equal(rejected.statusCode, 409);
  assert.equal(rejected.json().error, "payment_exceeds_balance");
  assert.equal(updateCalled, false);
  await overpayApp.close();
});

test("only owners and admins may record a payment as refunded", async () => {
  const manager = basePrisma("MANAGER");
  manager.payment = { findFirst: async () => ({ id: "payment-a", orderId: "order-a", amount: "5.00", status: "VERIFIED" }) };
  manager.$transaction = async () => { throw new Error("refund must be rejected before transaction"); };
  const app = createApiServer({ prisma: manager, botToken: token });
  const response = await app.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/payments/payment-a/status", headers,
    payload: { status: "REFUNDED" },
  });
  assert.equal(response.statusCode, 403);
  assert.equal(response.json().error, "refund_admin_only");
  await app.close();
});


test("completing an order deducts tracked stock and records a SALE movement once", async () => {
  const prisma = basePrisma();
  let stockUpdateArgs;
  let movementArgs;
  let historyArgs;
  prisma.order = { findFirst: async ({ where }) => {
    assert.deepEqual(where, { id: "order-a", businessId: "tenant-one" });
    return { id: "order-a", status: "READY" };
  } };
  prisma.$transaction = async (callback, options) => {
    assert.deepEqual(options, { isolationLevel: "Serializable" });
    return callback({
      order: {
        updateMany: async (args) => {
          assert.deepEqual(args, {
            where: { id: "order-a", businessId: "tenant-one", status: "READY" },
            data: { status: "COMPLETED" },
          });
          return { count: 1 };
        },
        findFirst: async () => ({ id: "order-a", businessId: "tenant-one", status: "COMPLETED" }),
      },
      orderItem: {
        findMany: async ({ where }) => {
          assert.deepEqual(where, { businessId: "tenant-one", orderId: "order-a" });
          return [
            { productId: "product-tracked", productName: "Coffee", quantity: "2.000", product: { trackInventory: true } },
            { productId: "product-untracked", productName: "Cake", quantity: "1.000", product: { trackInventory: false } },
          ];
        },
      },
      inventoryItem: {
        updateMany: async (args) => {
          stockUpdateArgs = args;
          return { count: 1 };
        },
      },
      inventoryMovement: {
        create: async (args) => { movementArgs = args; return { id: "movement-sale", ...args.data }; },
      },
      orderStatusHistory: {
        create: async (args) => { historyArgs = args; return args.data; },
      },
    });
  };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/orders/order-a/status", headers,
    payload: { status: "COMPLETED" },
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().status, "COMPLETED");
  assert.deepEqual(stockUpdateArgs.where, {
    businessId: "tenant-one", productId: "product-tracked", quantity: { gte: "2.000" },
  });
  assert.deepEqual(stockUpdateArgs.data, { quantity: { decrement: "2.000" } });
  assert.deepEqual(movementArgs.data, {
    businessId: "tenant-one", productId: "product-tracked",
    type: "SALE", quantity: "-2.000", reason: "Order order-a completed", referenceId: "order-a",
  });
  assert.deepEqual(historyArgs.data, {
    businessId: "tenant-one", orderId: "order-a",
    previousStatus: "READY", newStatus: "COMPLETED", changedByUserId: "user-one",
  });
  await app.close();
});

test("an order cannot complete when tracked stock is missing or insufficient", async () => {
  const prisma = basePrisma();
  let movementCreated = false;
  let historyCreated = false;
  prisma.order = { findFirst: async () => ({ id: "order-a", status: "READY" }) };
  prisma.$transaction = async (callback) => callback({
    order: {
      updateMany: async () => ({ count: 1 }),
      findFirst: async () => ({ id: "order-a", status: "COMPLETED" }),
    },
    orderItem: {
      findMany: async () => [{
        productId: "product-tracked", productName: "Coffee",
        quantity: "3.000", product: { trackInventory: true },
      }],
    },
    inventoryItem: { updateMany: async () => ({ count: 0 }) },
    inventoryMovement: { create: async () => { movementCreated = true; } },
    orderStatusHistory: { create: async () => { historyCreated = true; } },
  });
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/orders/order-a/status", headers,
    payload: { status: "COMPLETED" },
  });
  assert.equal(response.statusCode, 409);
  assert.equal(response.json().error, "insufficient_stock");
  assert.equal(movementCreated, false);
  assert.equal(historyCreated, false);
  await app.close();
});

test("inventory list is tenant-scoped and calculates the low-stock flag", async () => {
  const prisma = basePrisma();
  prisma.inventoryItem = { findMany: async (args) => {
    assert.deepEqual(args.where, { businessId: "tenant-one" });
    assert.deepEqual(args.include.product.select, {
      id: true, name: true, sku: true, trackInventory: true, status: true,
    });
    return [{
      id: "stock-a", businessId: "tenant-one", productId: "product-a",
      quantity: "2.000", lowStockAt: "3.000",
      product: { id: "product-a", name: "Coffee", trackInventory: true },
    }];
  } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/inventory", headers,
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json()[0].lowStock, true);
  assert.equal(Number(response.json()[0].quantity), 2);
  await app.close();
});

test("low-stock threshold updates require a tracked product and stay tenant-scoped", async () => {
  const prisma = basePrisma();
  let upsertArgs;
  prisma.product = { findFirst: async (args) => {
    assert.deepEqual(args.where, { id: "product-a", businessId: "tenant-one" });
    return { id: "product-a", trackInventory: true };
  } };
  prisma.inventoryItem = { upsert: async (args) => {
    upsertArgs = args;
    return { id: "stock-a", businessId: "tenant-one", productId: "product-a", quantity: "0.000", lowStockAt: 5 };
  } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/inventory/product-a/threshold", headers,
    payload: { lowStockAt: 5 },
  });
  assert.equal(response.statusCode, 200);
  assert.deepEqual(upsertArgs.where, {
    businessId_productId: { businessId: "tenant-one", productId: "product-a" },
  });
  assert.equal(upsertArgs.create.lowStockAt, 5);
  await app.close();

  const untracked = basePrisma();
  untracked.product = { findFirst: async () => ({ id: "product-a", trackInventory: false }) };
  untracked.inventoryItem = { upsert: async () => { throw new Error("untracked product cannot get alert threshold"); } };
  const untrackedApp = createApiServer({ prisma: untracked, botToken: token });
  const denied = await untrackedApp.inject({
    method: "PATCH", url: "/api/v1/businesses/tenant-one/inventory/product-a/threshold", headers,
    payload: { lowStockAt: 5 },
  });
  assert.equal(denied.statusCode, 409);
  assert.equal(denied.json().error, "inventory_not_enabled");
  await untrackedApp.close();
});

test("inventory adjustment uses conditional atomic updates and records signed movement", async () => {
  const prisma = basePrisma();
  let upsertArgs;
  let updateArgs;
  let movementArgs;
  prisma.$transaction = async (callback, options) => {
    assert.deepEqual(options, { isolationLevel: "Serializable" });
    return callback({
      product: { findFirst: async ({ where }) => {
        assert.deepEqual(where, { id: "product-a", businessId: "tenant-one" });
        return { id: "product-a", trackInventory: true };
      } },
      inventoryItem: {
        upsert: async (args) => { upsertArgs = args; return { id: "stock-a" }; },
        updateMany: async (args) => { updateArgs = args; return { count: 1 }; },
        findUnique: async () => ({
          id: "stock-a", businessId: "tenant-one", productId: "product-a",
          quantity: "5.000", lowStockAt: "1.000",
          product: { id: "product-a", name: "Coffee", trackInventory: true },
        }),
      },
      inventoryMovement: { create: async (args) => { movementArgs = args; return args.data; } },
    });
  };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/inventory/adjustments", headers,
    payload: { productId: "product-a", quantityChange: 5, type: "PURCHASE" },
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().lowStock, false);
  assert.deepEqual(upsertArgs.create, {
    businessId: "tenant-one", productId: "product-a", quantity: "0.000", unit: "unit",
  });
  assert.deepEqual(updateArgs.data, { quantity: { increment: "5.000" }, unit: "unit" });
  assert.deepEqual(movementArgs.data, {
    businessId: "tenant-one", productId: "product-a",
    type: "PURCHASE", quantity: "5.000", reason: null,
  });
  await app.close();
});


test("CRM summary calculates customer segments from completed tenant orders only", async () => {
  const prisma = basePrisma();
  const recent = new Date();
  const old = new Date(Date.now() - 45 * 86400000);
  let countArgs;
  let groupArgs;
  prisma.customer = { count: async (args) => {
    countArgs = args;
    return 5;
  } };
  prisma.order = { groupBy: async (args) => {
    groupArgs = args;
    return [
      { customerId: "customer-repeat", currency: "USD", _count: { _all: 3 }, _sum: { total: "90.00" }, _max: { createdAt: recent } },
      { customerId: "customer-new", currency: "USD", _count: { _all: 1 }, _sum: { total: "10.00" }, _max: { createdAt: recent } },
      { customerId: "customer-risk", currency: "USD", _count: { _all: 2 }, _sum: { total: "20.00" }, _max: { createdAt: old } },
    ];
  } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/crm/summary", headers,
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(countArgs.where, { businessId: "tenant-one" });
  assert.deepEqual(groupArgs.by, ["customerId", "currency"]);
  assert.deepEqual(groupArgs.where, {
    businessId: "tenant-one", status: "COMPLETED", customerId: { not: null },
  });
  assert.deepEqual(response.json(), {
    totalCustomers: 5,
    neverPurchased: 2,
    repeatCustomers: 1,
    newCustomers: 1,
    atRiskCustomers: 1,
    purchasingCustomers: 3,
    attributedSalesByCurrency: { USD: 120 },
    recencyWindowDays: 30,
  });
  await app.close();
});

test("CRM customer list includes lifetime value and recent completed purchase history", async () => {
  const prisma = basePrisma();
  let customerArgs;
  let groupArgs;
  const recent = new Date();
  prisma.customer = { findMany: async (args) => {
    customerArgs = args;
    return [
      {
        id: "customer-repeat", businessId: "tenant-one", displayName: "Sokha",
        phone: "012345678", email: "sokha@example.com", notes: "Prefers afternoon",
        createdAt: recent,
        orders: [{
          id: "order-new", orderNumber: "SB-NEW", total: "30.00", currency: "KHR",
          createdAt: recent, items: [{ productName: "Coffee", quantity: "2.000" }],
        }],
      },
    ];
  } };
  prisma.order = { groupBy: async (args) => {
    groupArgs = args;
    return [{
      customerId: "customer-repeat", currency: "KHR", _count: { _all: 2 },
      _sum: { total: "75.00" }, _max: { createdAt: recent },
    }];
  } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/businesses/tenant-one/crm/customers?segment=REPEAT&search=Sokha&limit=25",
    headers,
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(customerArgs.where, {
    businessId: "tenant-one",
    id: { in: ["customer-repeat"] },
    OR: [
      { displayName: { contains: "Sokha", mode: "insensitive" } },
      { firstName: { contains: "Sokha", mode: "insensitive" } },
      { lastName: { contains: "Sokha", mode: "insensitive" } },
      { phone: { contains: "Sokha" } },
      { email: { contains: "Sokha", mode: "insensitive" } },
    ],
  });
  assert.equal(customerArgs.take, 25);
  assert.deepEqual(customerArgs.include.orders.where, {
    businessId: "tenant-one", status: "COMPLETED",
  });
  assert.deepEqual(groupArgs.by, ["customerId", "currency"]);
  assert.deepEqual(groupArgs.where, {
    businessId: "tenant-one", status: "COMPLETED", customerId: { not: null },
  });
  assert.equal(response.json().length, 1);
  assert.equal(response.json()[0].segment, "REPEAT");
  assert.equal(response.json()[0].completedOrderCount, 2);
  assert.deepEqual(response.json()[0].lifetimeValueByCurrency, { KHR: 75 });
  assert.equal(response.json()[0].recentPurchases[0].orderNumber, "SB-NEW");
  assert.equal(response.json()[0].recentPurchases[0].items[0].productName, "Coffee");
  await app.close();
});

test("CRM rejects unknown customer segments and remains readable by staff", async () => {
  const prisma = basePrisma("STAFF");
  let customerQueryCalled = false;
  prisma.customer = { findMany: async () => { customerQueryCalled = true; return []; } };
  prisma.order = { groupBy: async () => [] };
  const app = createApiServer({ prisma, botToken: token });
  const invalid = await app.inject({
    method: "GET",
    url: "/api/v1/businesses/tenant-one/crm/customers?segment=VIP",
    headers,
  });
  assert.equal(invalid.statusCode, 400);
  assert.equal(customerQueryCalled, false);
  const allowed = await app.inject({
    method: "GET",
    url: "/api/v1/businesses/tenant-one/crm/customers?segment=NO_PURCHASE",
    headers,
  });
  assert.equal(allowed.statusCode, 200);
  await app.close();
});


test("customer marketing consent is explicit and tenant-scoped", async () => {
  const prisma = basePrisma();
  let createdData;
  let updateArgs;
  prisma.customer = {
    create: async ({ data }) => {
      createdData = data;
      return { id: "customer-new", ...data };
    },
    findFirst: async ({ where }) => {
      assert.deepEqual(where, { id: "customer-new", businessId: "tenant-one" });
      return { id: "customer-new" };
    },
    update: async (args) => {
      updateArgs = args;
      return { id: "customer-new", ...args.data };
    },
  };
  prisma.user = { findUnique: async () => ({ id: "user-one" }) };
  const app = createApiServer({ prisma, botToken: token });
  const created = await app.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/customers", headers,
    payload: { displayName: "Opted In", marketingOptIn: true },
  });
  assert.equal(created.statusCode, 201);
  assert.equal(createdData.businessId, "tenant-one");
  assert.equal(createdData.marketingOptIn, true);
  assert.ok(createdData.marketingConsentUpdatedAt instanceof Date);

  const revoked = await app.inject({
    method: "PATCH",
    url: "/api/v1/businesses/tenant-one/customers/customer-new/marketing-consent",
    headers, payload: { marketingOptIn: false },
  });
  assert.equal(revoked.statusCode, 200);
  assert.deepEqual(updateArgs.where, { businessId_id: { businessId: "tenant-one", id: "customer-new" } });
  assert.deepEqual(updateArgs.data, { marketingOptIn: false, marketingConsentUpdatedAt: null });
  await app.close();
});

test("campaign drafts are tenant-owned and audience previews include only opted-in customers", async () => {
  const prisma = basePrisma();
  let campaignData;
  let audienceWhere;
  let linkedAudienceWhere;
  prisma.user = { findUnique: async () => ({ id: "user-one" }) };
  prisma.marketingCampaign = {
    create: async ({ data }) => { campaignData = data; return { id: "campaign-new", status: "DRAFT", ...data }; },
    findFirst: async ({ where }) => {
      assert.deepEqual(where, { id: "campaign-new", businessId: "tenant-one" });
      return { id: "campaign-new", audienceSegment: "REPEAT", status: "DRAFT" };
    },
  };
  prisma.order = { groupBy: async ({ by, where }) => {
    assert.deepEqual(by, ["customerId", "currency"]);
    assert.deepEqual(where, { businessId: "tenant-one", status: "COMPLETED", customerId: { not: null } });
    const recent = new Date();
    return [
      { customerId: "customer-repeat", currency: "USD", _count: { _all: 2 }, _max: { createdAt: recent }, _sum: { total: "12.00" } },
      { customerId: "customer-single", currency: "USD", _count: { _all: 1 }, _max: { createdAt: recent }, _sum: { total: "5.00" } },
    ];
  } };
  prisma.customer = {
    count: async ({ where }) => {
      if (where.telegramId) {
        linkedAudienceWhere = where;
        return 1;
      }
      audienceWhere = where;
      return 1;
    },
    findMany: async ({ where }) => {
      assert.deepEqual(where, audienceWhere);
      return [{
        id: "customer-repeat", displayName: "Sokha", phone: "012345678",
        marketingConsentUpdatedAt: new Date(), telegramId: 123456n,
      }];
    },
  };
  const app = createApiServer({ prisma, botToken: token });
  const created = await app.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/marketing/campaigns", headers,
    payload: {
      name: "Repeat buyer offer", message: "Welcome back!", audienceSegment: "REPEAT",
      promotionText: "Free drink this week", offerType: "PERCENT", discountValue: 15,
      maxDiscount: 5, maxRedemptions: 20,
      offerValidUntil: new Date(Date.now() + 5 * 86400000).toISOString().slice(0,10),
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(campaignData.businessId, "tenant-one");
  assert.equal(campaignData.createdByUserId, "user-one");
  assert.equal(campaignData.offerType, "PERCENT");
  assert.equal(Number(campaignData.discountValue), 15);
  assert.equal(Number(campaignData.maxDiscount), 5);
  assert.equal(campaignData.maxRedemptions, 20);
  assert.ok(campaignData.offerValidUntil instanceof Date);
  assert.equal(created.json().status, "DRAFT");
  const audience = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/marketing/campaigns/campaign-new/audience", headers,
  });
  assert.equal(audience.statusCode, 200, audience.body);
  assert.equal(audience.json().audienceCount, 1);
  assert.equal(audience.json().telegramLinkedCount, 1);
  assert.equal(audience.json().optedInOnly, true);
  assert.equal(audience.json().recipients[0].telegramLinked, true);
  assert.deepEqual(audienceWhere, {
    businessId: "tenant-one", marketingOptIn: true, id: { in: ["customer-repeat"] },
  });
  assert.deepEqual(linkedAudienceWhere, {
    businessId: "tenant-one", marketingOptIn: true, telegramId: { not: null },
    id: { in: ["customer-repeat"] },
  });
  await app.close();
});

test("loyalty API requires signed direction and records staff-audited points changes", async () => {
  const prisma = basePrisma();
  prisma.user = { findUnique: async () => ({ id: "user-one" }) };
  let ledger;
  prisma.$transaction = async (callback, options) => {
    assert.deepEqual(options, { isolationLevel: "Serializable" });
    return callback({
      customer: { findFirst: async ({ where }) => {
        assert.deepEqual(where, { id: "customer-a", businessId: "tenant-one" });
        return { id: "customer-a" };
      } },
      loyaltyAccount: {
        upsert: async () => ({ id: "account-a" }),
        updateMany: async ({ where, data }) => {
          assert.deepEqual(where, { id: "account-a", businessId: "tenant-one" });
          assert.deepEqual(data, { balance: { increment: 25 } });
          return { count: 1 };
        },
        findUnique: async () => ({ id: "account-a", balance: 25, customer: { id: "customer-a" } }),
      },
      loyaltyTransaction: { create: async ({ data }) => { ledger = data; return { id: "ledger-a", ...data }; } },
    });
  };
  const app = createApiServer({ prisma, botToken: token });
  const created = await app.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/loyalty/transactions", headers,
    payload: { customerId: "customer-a", type: "EARN", pointsChange: 25, reason: "Welcome reward" },
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().account.balance, 25);
  assert.equal(ledger.createdByUserId, "user-one");
  assert.equal(ledger.pointsChange, 25);
  const invalidDirection = await app.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/loyalty/transactions", headers,
    payload: { customerId: "customer-a", type: "REDEEM", pointsChange: 5, reason: "Invalid positive redemption" },
  });
  assert.equal(invalidDirection.statusCode, 400);
  assert.equal(invalidDirection.json().error, "invalid_points_direction");
  await app.close();
});


test("Telegram customer link requires prior consent and stores only a hashed single-use token", async () => {
  const prisma = basePrisma();
  let createdLink;
  prisma.user = { findUnique: async () => ({ id: "user-one" }) };
  prisma.customer = { findFirst: async ({ where }) => {
    assert.deepEqual(where, { id: "customer-a", businessId: "tenant-one" });
    return { id: "customer-a", marketingOptIn: true, telegramId: null };
  } };
  prisma.customerTelegramLink = {
    create: async ({ data }) => { createdLink = data; return { id: "link-a", ...data }; },
  };
  const app = createApiServer({
    prisma,
    botToken: token,
    getTelegramBotUsername: () => "@SmartBizBot",
  });
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/businesses/tenant-one/customers/customer-a/telegram-link",
    headers,
    payload: {},
  });
  assert.equal(response.statusCode, 201, response.body);
  assert.match(response.json().startUrl, /^https:\/\/t\.me\/SmartBizBot\?start=link_[A-Za-z0-9_-]{32}$/);
  assert.equal(createdLink.businessId, "tenant-one");
  assert.equal(createdLink.customerId, "customer-a");
  assert.equal(createdLink.createdByUserId, "user-one");
  assert.match(createdLink.tokenHash, /^[a-f0-9]{64}$/);
  assert.ok(createdLink.expiresAt.getTime() > Date.now());
  assert.equal(createdLink.expiresAt.getTime() - Date.now() <= 86400000, true);
  assert.equal(createdLink.usedAt, undefined);
  await app.close();
});

test("campaign offer landing page records unique and repeat clicks without exposing customer data", async () => {
  const prisma = basePrisma();
  const tokenValue = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdef";
  let stored = {
    id: "attribution-a",
    businessId: "tenant-one",
    clickedAt: null,
    customer: { marketingOptIn: true },
    campaign: {
      name: "Weekend <script>alert(1)</script>",
      message: "Visit us & enjoy <today>!",
      promotionText: "10% off & more",
      business: { name: "Kerry <Cafe>" },
    },
  };
  const updates = [];
  prisma.campaignAttribution = {
    findFirst: async ({ where }) => {
      assert.equal(where.tokenHash.length, 64);
      assert.ok(where.tokenExpiresAt.gt instanceof Date);
      assert.deepEqual(where.sentAt, { not: null });
      return stored;
    },
    updateMany: async ({ where, data }) => {
      updates.push({ where, data });
      if (where.clickedAt === null) {
        stored.clickedAt = data.clickedAt;
        stored.attributionExpiresAt = data.attributionExpiresAt;
      }
      stored.clickCount = (stored.clickCount || 0) + data.clickCount.increment;
      return { count: 1 };
    },
  };
  const app = createApiServer({ prisma, botToken: token });
  const url = `/c/${tokenValue}`;
  const first = await app.inject({ method: "GET", url });
  assert.equal(first.statusCode, 200);
  assert.ok(first.headers["cache-control"].includes("no-store"));
  assert.ok(first.body.includes("Weekend &lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(first.body.includes("Visit us &amp; enjoy &lt;today&gt;!"));
  assert.ok(first.body.includes("10% off &amp; more"));
  assert.ok(first.body.includes("Kerry &lt;Cafe&gt;"));
  assert.equal(first.body.includes("<script>"), false);
  const firstClickTime = stored.clickedAt;
  assert.ok(firstClickTime instanceof Date);
  assert.equal(stored.clickCount, 1);
  assert.equal(stored.attributionExpiresAt.getTime(), firstClickTime.getTime() + 7 * 86400000);

  const second = await app.inject({ method: "GET", url });
  assert.equal(second.statusCode, 200);
  assert.equal(stored.clickCount, 2);
  assert.equal(stored.clickedAt.getTime(), firstClickTime.getTime());
  assert.equal(updates.length, 2);
  await app.close();
});

test("Telegram campaign sends once to linked opted-in customers and skips revoked consent", async () => {
  const prisma = basePrisma();
  let deliveryCreated = false;
  let deliveryCreateData;
  let createdRecipients = [];
  const storedRecipients = [];
  const storedAttributions = [];
  const telegramCalls = [];
  let deliverySummary;
  prisma.user = { findUnique: async () => ({ id: "user-one" }) };
  prisma.marketingCampaign = {
    findFirst: async ({ where }) => {
      assert.deepEqual(where, { id: "campaign-a", businessId: "tenant-one" });
      return {
        id: "campaign-a", name: "Weekend offer", message: "Visit us this weekend!",
        promotionText: "Free drink with lunch", audienceSegment: "ALL", status: "DRAFT",
        business: { name: "Kerry Cafe" },
        delivery: deliveryCreated ? { id: "delivery-a" } : null,
      };
    },
  };
  prisma.order = { groupBy: async () => [] };
  prisma.customer = {
    findMany: async ({ where, take }) => {
      assert.deepEqual(where, {
        businessId: "tenant-one", marketingOptIn: true, telegramId: { not: null },
      });
      assert.equal(take, 101);
      return [
        { id: "customer-active", telegramId: 111111111n },
        { id: "customer-revoked", telegramId: 222222222n },
      ];
    },
    findFirst: async ({ where }) => where.id === "customer-active" ? { id: where.id } : null,
  };
  prisma.$transaction = async (callback, options) => {
    assert.deepEqual(options, { isolationLevel: "Serializable" });
    return callback({
      marketingCampaignDelivery: {
        create: async ({ data }) => {
          deliveryCreateData = data;
          deliveryCreated = true;
          return { id: "delivery-a", ...data };
        },
      },
      campaignDeliveryRecipient: {
        createMany: async ({ data }) => {
          createdRecipients = data;
          data.forEach((row,index) => storedRecipients.push({
            id: `recipient-${index+1}`, ...row, status: "PENDING", attempts: 0,
          }));
          return { count: data.length };
        },
      },
      campaignAttribution: {
        createMany: async ({ data }) => {
          data.forEach((row,index) => storedAttributions.push({
            id: `attribution-${index+1}`, ...row, sentAt: null, clickedAt: null, clickCount: 0,
          }));
          return { count: data.length };
        },
      },
    });
  };
  prisma.campaignAttribution = {
    updateMany: async ({ where, data }) => {
      const found = storedAttributions.find((row) =>
        row.businessId === where.businessId && row.campaignId === where.campaignId
        && row.deliveryId === where.deliveryId && row.customerId === where.customerId
        && row.sentAt === null);
      if (!found) return { count: 0 };
      Object.assign(found, data);
      return { count: 1 };
    },
  };
  prisma.campaignDeliveryRecipient = {
    findMany: async ({ where }) => storedRecipients.filter((row) => row.status === where.status),
    updateMany: async ({ where, data }) => {
      const found = storedRecipients.find((row) => row.id === where.id && row.status === where.status);
      if (!found) return { count: 0 };
      const updates = { ...data };
      if (updates.attempts?.increment) {
        found.attempts += updates.attempts.increment;
        delete updates.attempts;
      }
      Object.assign(found, updates);
      return { count: 1 };
    },
    count: async ({ where }) => storedRecipients.filter((row) => row.status === where.status).length,
  };
  prisma.marketingCampaignDelivery = {
    update: async ({ data }) => {
      deliverySummary = data;
      return { id: "delivery-a", ...data, recipients: storedRecipients.map(({ telegramChatId, ...row }) => row) };
    },
  };
  const app = createApiServer({
    prisma,
    botToken: token,
    getTelegramStatus: () => "running",
    trackingBaseUrl: "https://smartbiz.example",
    sendTelegramMessage: async (chatId, message, extra) => {
      telegramCalls.push({ chatId, message, extra });
      return { message_id: 901 };
    },
  });
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/businesses/tenant-one/marketing/campaigns/campaign-a/send",
    headers,
    payload: {},
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.equal(deliveryCreateData.audienceCount, 2);
  assert.equal(createdRecipients.length, 2);
  assert.equal(telegramCalls.length, 1);
  assert.equal(telegramCalls[0].chatId, 111111111);
  assert.equal(telegramCalls[0].message, "Weekend offer\n\nVisit us this weekend!\n\nFree drink with lunch\n\n— Kerry Cafe");
  const trackingButton = telegramCalls[0].extra.reply_markup.inline_keyboard[0][0];
  assert.equal(trackingButton.text, "View this offer");
  assert.match(trackingButton.url, /^https:\/\/smartbiz\.example\/c\/[A-Za-z0-9_-]{32}$/);
  assert.match(storedAttributions[0].tokenHash, /^[a-f0-9]{64}$/);
  assert.equal(storedAttributions[0].token, undefined);
  assert.ok(storedAttributions[0].sentAt instanceof Date);
  assert.equal(response.json().status, "PARTIAL");
  assert.equal(response.json().sentCount, 1);
  assert.equal(response.json().failedCount, 0);
  assert.equal(response.json().skippedCount, 1);
  assert.equal(deliverySummary.status, "PARTIAL");
  assert.equal(storedRecipients[0].status, "SENT");
  assert.equal(storedRecipients[1].status, "SKIPPED");
  assert.equal(storedRecipients[0].telegramMessageId, 901);
  assert.equal(Object.hasOwn(response.json().recipients[0], "telegramChatId"), false);

  const duplicate = await app.inject({
    method: "POST",
    url: "/api/v1/businesses/tenant-one/marketing/campaigns/campaign-a/send",
    headers,
    payload: {},
  });
  assert.equal(duplicate.statusCode, 409);
  assert.equal(duplicate.json().error, "campaign_already_delivered");
  assert.equal(telegramCalls.length, 1);
  await app.close();
});

test("Telegram campaign send is unavailable when bot delivery is disabled", async () => {
  const prisma = basePrisma();
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/businesses/tenant-one/marketing/campaigns/campaign-a/send",
    headers,
    payload: {},
  });
  assert.equal(response.statusCode, 503);
  assert.equal(response.json().error, "telegram_bot_not_ready");
  await app.close();
});


test("campaign sending is blocked when the public tracking origin is not configured", async () => {
  const prisma = basePrisma();
  let sendCalled = false;
  const app = createApiServer({
    prisma,
    botToken: token,
    getTelegramStatus: () => "running",
    sendTelegramMessage: async () => { sendCalled = true; },
  });
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/businesses/tenant-one/marketing/campaigns/campaign-a/send",
    headers,
    payload: {},
  });
  assert.equal(response.statusCode, 503);
  assert.equal(response.json().error, "campaign_tracking_not_configured");
  assert.equal(sendCalled, false);
  await app.close();
});

test("retention automation is owner-managed and validates optional discount terms", async () => {
  const prisma = basePrisma();
  prisma.user = { findUnique: async () => ({ id: "user-one" }) };
  let stored = null;
  let upsertCalls = 0;
  prisma.customerRetentionAutomation = {
    findUnique: async () => stored,
    upsert: async ({ create, update }) => {
      upsertCalls += 1;
      stored = { ...(stored || create), ...update, ...(stored ? {} : create), id: "retention-one" };
      return stored;
    },
  };
  prisma.customerRetentionRun = { findMany: async () => [] };
  const app = createApiServer({
    prisma, botToken: token,
    getTelegramStatus: () => "running",
    sendTelegramMessage: async () => ({ message_id: 1 }),
    trackingBaseUrl: "https://smartbiz.example",
  });
  const url = "/api/v1/businesses/tenant-one/retention-automation";
  const invalidOffer = await app.inject({
    method: "PUT", url, headers,
    payload: {
      enabled: true, inactivityDays: 30, cooldownDays: 30, maxRecipientsPerRun: 25,
      messageTemplate: "Hi {customerName}, welcome back.", offerType: "PERCENT",
      discountValue: 101, maxDiscount: null, offerValidDays: 7,
    },
  });
  assert.equal(invalidOffer.statusCode, 400);
  assert.equal(upsertCalls, 0);

  const created = await app.inject({
    method: "PUT", url, headers,
    payload: {
      enabled: true, inactivityDays: 45, cooldownDays: 30, maxRecipientsPerRun: 10,
      messageTemplate: "Hi {customerName}, we miss you at {businessName}.",
      offerType: "PERCENT", discountValue: 15, maxDiscount: 5, offerValidDays: 10,
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().enabled, true);
  assert.equal(created.json().inactivityDays, 45);
  assert.equal(Number(created.json().discountValue), 15);
  assert.equal(Number(created.json().maxDiscount), 5);
  assert.ok(created.json().nextRunAt);

  const disabled = await app.inject({
    method: "PUT", url, headers,
    payload: {
      enabled: false, inactivityDays: 45, cooldownDays: 30, maxRecipientsPerRun: 10,
      messageTemplate: "Hi {customerName}, we miss you at {businessName}.",
      offerType: null, discountValue: null, maxDiscount: null, offerValidDays: 7,
    },
  });
  assert.equal(disabled.statusCode, 200, disabled.body);
  assert.equal(disabled.json().enabled, false);
  assert.equal(disabled.json().nextRunAt, null);
  assert.equal(disabled.json().offerType, null);
  const snapshot = await app.inject({ method: "GET", url, headers });
  assert.equal(snapshot.statusCode, 200, snapshot.body);
  assert.equal(snapshot.json().config.enabled, false);
  assert.deepEqual(snapshot.json().runs, []);
  await app.close();
});

test("retention automation preview reports lapsed, opted-in, linked and cooldown-eligible customers", async () => {
  const prisma = basePrisma();
  const automation = { id: "retention-one", inactivityDays: 30, cooldownDays: 30, maxRecipientsPerRun: 10 };
  prisma.customerRetentionAutomation = { findUnique: async () => automation };
  prisma.order = { groupBy: async ({ where }) => {
    assert.deepEqual(where, {
      businessId: "tenant-one", status: "COMPLETED", customerId: { not: null },
    });
    return [
      { customerId: "lapsed-one", _max: { createdAt: new Date(Date.now() - 45 * 86400000) } },
      { customerId: "recent-one", _max: { createdAt: new Date() } },
    ];
  } };
  prisma.customer = { count: async ({ where }) => {
    assert.deepEqual(where.id.in, ["lapsed-one"]);
    if (where.retentionContacts) return 1;
    if (where.telegramId) return 2;
    if (where.marketingOptIn) return 3;
    return 4;
  } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/businesses/tenant-one/retention-automation/preview",
    headers,
  });
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(response.json(), {
    inactivityDays: 30, cooldownDays: 30, maxRecipientsPerRun: 10,
    lapsedCustomers: 4, optedInCustomers: 3, telegramLinkedCustomers: 2,
    cooldownEligibleCustomers: 1, estimatedRecipients: 1,
  });
  await app.close();
});

test("analytics aggregates completed revenue, repeat buyers, campaigns and loyalty by reporting period", async () => {
  const prisma = basePrisma("STAFF");
  const now = Date.now();
  const recent = new Date(now - 24 * 60 * 60 * 1000);
  const older = new Date(now - 10 * 24 * 60 * 60 * 1000);
  const groupedQueries = [];
  prisma.order = {
    groupBy: async (args) => {
      groupedQueries.push(args);
      if (args.by.join(",") === "currency" && args.where.campaignAttribution) {
        return [{ currency: "USD", _sum: { total: "30.00" }, _count: { _all: 2 } }];
      }
      if (args.by.join(",") === "currency") {
        return args.where.createdAt.lt
          ? [{ currency: "USD", _sum: { total: "80.00" }, _count: { _all: 1 } }]
          : [
            { currency: "USD", _sum: { total: "100.00" }, _count: { _all: 2 } },
            { currency: "KHR", _sum: { total: "2000.00" }, _count: { _all: 1 } },
          ];
      }
      if (args.by.join(",") === "customerId,currency") {
        return [
          { customerId: "customer-a", currency: "USD", _sum: { total: "1000.00" }, _count: { _all: 5 } },
          { customerId: "customer-a", currency: "KHR", _sum: { total: "500.00" }, _count: { _all: 2 } },
          { customerId: "customer-b", currency: "KHR", _sum: { total: "2000.00" }, _count: { _all: 1 } },
        ];
      }
      if (args.by.join(",") === "customerId") {
        if (args.where.createdAt?.lte) {
          return [
            { customerId: "customer-a", _count: { _all: 2 } },
            { customerId: "customer-b", _count: { _all: 1 } },
          ];
        }
        return [
          { customerId: "customer-a", _min: { createdAt: older } },
          { customerId: "customer-b", _min: { createdAt: recent } },
          { customerId: "customer-c", _min: { createdAt: new Date(now - 40 * 86400000) } },
        ];
      }
      throw new Error("Unexpected order groupBy query");
    },
  };
  prisma.customer = { count: async ({ where }) => {
    assert.deepEqual(where, { businessId: "tenant-one" });
    return 7;
  } };
  prisma.marketingCampaignDelivery = { aggregate: async ({ where }) => {
    assert.equal(where.businessId, "tenant-one");
    assert.ok(where.startedAt.gte instanceof Date);
    return {
      _count: { _all: 2 },
      _sum: { audienceCount: 20, sentCount: 16, failedCount: 2, skippedCount: 2 },
    };
  } };
  prisma.campaignAttribution = {
    aggregate: async ({ where }) => {
      assert.equal(where.businessId, "tenant-one");
      assert.ok(where.clickedAt.gte instanceof Date);
      return { _count: { _all: 8 }, _sum: { clickCount: 12 } };
    },
    count: async ({ where }) => {
      assert.equal(where.businessId, "tenant-one");
      assert.ok(where.orders.some);
      return 2;
    },
  };
  prisma.loyaltyAccount = { aggregate: async ({ where }) => {
    assert.deepEqual(where, { businessId: "tenant-one" });
    return { _count: { _all: 4 }, _sum: { balance: 150 } };
  } };
  prisma.campaignOfferRedemption = {
    groupBy: async ({ by, where }) => {
      assert.equal(where.businessId, "tenant-one");
      if (by[0] === "status") return [
        { status: "RESERVED", _count: { _all: 3 } },
        { status: "REDEEMED", _count: { _all: 2 } },
        { status: "RELEASED", _count: { _all: 1 } },
      ];
      return [{ currency: "USD", _sum: { discountAmount: "12.50" }, _count: { _all: 2 } }];
    },
  };
  prisma.loyaltyTransaction = { groupBy: async ({ by, where }) => {
    assert.equal(where.businessId, "tenant-one");
    if (by[0] === "type") return [
      { type: "EARN", _sum: { pointsChange: 100 }, _count: { _all: 2 } },
      { type: "REDEEM", _sum: { pointsChange: -30 }, _count: { _all: 1 } },
      { type: "ADJUST", _sum: { pointsChange: 5 }, _count: { _all: 1 } },
    ];
    return [
      { accountId: "account-a", _count: { _all: 2 } },
      { accountId: "account-b", _count: { _all: 1 } },
      { accountId: "account-c", _count: { _all: 1 } },
    ];
  } };

  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "GET",
    url: "/api/v1/businesses/tenant-one/analytics/overview?days=7",
    headers,
  });
  assert.equal(response.statusCode, 200, response.body);
  const data = response.json();
  assert.equal(data.periodDays, 7);
  assert.equal(data.customers.totalCustomers, 7);
  assert.equal(data.customers.purchasingCustomers, 2);
  assert.equal(data.customers.repeatPurchasers, 1);
  assert.equal(data.customers.repeatPurchaseRate, 50);
  assert.equal(data.customers.firstTimeBuyers, 1);
  assert.equal(data.customers.firstTimeBuyerRate, 50);
  assert.deepEqual(data.revenueByCurrency, [
    {
      currency: "KHR",
      revenue: 2000,
      orderCount: 1,
      averageOrderValue: 2000,
      previousRevenue: 0,
      revenueChangePercent: null,
      lifetimeRevenue: 2500,
      averageLifetimeCustomerValue: 1250,
      lifetimeCustomerCount: 2,
    },
    {
      currency: "USD",
      revenue: 100,
      orderCount: 2,
      averageOrderValue: 50,
      previousRevenue: 80,
      revenueChangePercent: 25,
      lifetimeRevenue: 1000,
      averageLifetimeCustomerValue: 1000,
      lifetimeCustomerCount: 1,
    },
  ]);
  assert.deepEqual(data.campaigns, {
    campaignCount: 2, audienceCount: 20, sentCount: 16, failedCount: 2, skippedCount: 2,
    deliveryRate: 80, uniqueClicks: 8, clickCount: 12, convertedCustomers: 2,
    convertedOrders: 2, conversionRate: 25,
    attributedRevenueByCurrency: [{ currency: "USD", revenue: 30, orderCount: 2 }],
    reservedOffers: 3, redeemedOffers: 2, releasedOffers: 1,
    discountsAppliedByCurrency: [{ currency: "USD", discountAmount: 12.5, redemptionCount: 2 }],
    revenueAttributionAvailable: true, attributionWindowDays: 7, attributionModel: "LAST_CLICK",
  });
  assert.deepEqual(data.loyalty, {
    memberCount: 4, activeMembers: 3, outstandingPoints: 150,
    pointsEarned: 100, pointsRedeemed: 30, pointsAdjustedNet: 5, transactions: 4,
  });
  assert.equal(groupedQueries.length, 6);
  assert.ok(groupedQueries.every((query) => query.where.businessId === "tenant-one"));
  await app.close();
});

test("analytics validates reporting periods and remains readable to staff", async () => {
  const prisma = basePrisma("STAFF");
  let queried = false;
  prisma.order = { groupBy: async () => { queried = true; return []; } };
  prisma.customer = { count: async () => 0 };
  prisma.marketingCampaignDelivery = { aggregate: async () => ({ _count: { _all: 0 }, _sum: {} }) };
  prisma.campaignAttribution = {
    aggregate: async () => ({ _count: { _all: 0 }, _sum: { clickCount: 0 } }),
    count: async () => 0,
  };
  prisma.campaignOfferRedemption = { groupBy: async ({ by }) => by[0] === "status" ? [] : [] };
  prisma.loyaltyAccount = { aggregate: async () => ({ _count: { _all: 0 }, _sum: {} }) };
  prisma.loyaltyTransaction = { groupBy: async () => [] };
  const app = createApiServer({ prisma, botToken: token });
  const invalid = await app.inject({
    method: "GET",
    url: "/api/v1/businesses/tenant-one/analytics/overview?days=14",
    headers,
  });
  assert.equal(invalid.statusCode, 400);
  assert.equal(queried, false);
  const allowed = await app.inject({
    method: "GET",
    url: "/api/v1/businesses/tenant-one/analytics/overview?days=90",
    headers,
  });
  assert.equal(allowed.statusCode, 200, allowed.body);
  assert.equal(allowed.json().periodDays, 90);
  assert.equal(allowed.json().campaigns.revenueAttributionAvailable, true);
  await app.close();
});


test("product media capability is tenant-authenticated and clearly reports missing storage configuration", async () => {
  const prisma = basePrisma();
  const app = createApiServer({ prisma, botToken: token });
  const config = await app.inject({
    method: "GET", url: "/api/v1/businesses/tenant-one/media/config", headers,
  });
  assert.equal(config.statusCode, 200);
  assert.equal(config.json().enabled, false);
  assert.equal(config.json().maxFileBytes, 8 * 1024 * 1024);
  const upload = await app.inject({
    method: "POST", url: "/api/v1/businesses/tenant-one/media/upload",
    headers: { ...headers, "content-type": "image/png" },
    payload: Buffer.from("small-test-image"),
  });
  assert.equal(upload.statusCode, 503);
  assert.equal(upload.json().error, "image_storage_not_configured");
  await app.close();
});

test("product image upload proxies the file to configured storage without exposing the storage secret", async () => {
  const prisma = basePrisma();
  const originalFetch = globalThis.fetch;
  let capturedForm;
  globalThis.fetch = async (url, options) => {
    assert.equal(url, "https://api.cloudinary.com/v1_1/demo-cloud/image/upload");
    assert.equal(options.method, "POST");
    capturedForm = options.body;
    return {
      ok: true,
      json: async () => ({
        secure_url: "https://res.cloudinary.com/demo-cloud/image/upload/v1/" + capturedForm.get("folder") + "/photo.png",
      }),
    };
  };
  const app = createApiServer({
    prisma,
    botToken: token,
    imageStorage: { cloudName: "demo-cloud", apiKey: "public-key", apiSecret: "private-secret" },
  });
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/businesses/tenant-one/media/upload",
      headers: { ...headers, "content-type": "image/png" },
      payload: Buffer.from("small-test-image"),
    });
    assert.equal(response.statusCode, 201);
    assert.equal(response.json().imageUrl, "https://res.cloudinary.com/demo-cloud/image/upload/v1/smartbiz/tenant-one/catalog/photo.png");
    assert.equal(response.body.includes("private-secret"), false);
    assert.ok(capturedForm instanceof FormData);
    assert.equal(capturedForm.get("api_key"), "public-key");
    assert.equal(capturedForm.get("folder"), "smartbiz/tenant-one/catalog");
    assert.equal(capturedForm.get("overwrite"), "false");

    const logoResponse = await app.inject({
      method: "POST",
      url: "/api/v1/businesses/tenant-one/media/upload",
      headers: { ...headers, "content-type": "image/png", "x-smartbiz-media-purpose": "logo" },
      payload: Buffer.from("small-test-logo"),
    });
    assert.equal(logoResponse.statusCode, 201);
    assert.equal(logoResponse.json().purpose, "logo");
    assert.equal(logoResponse.json().imageUrl, "https://res.cloudinary.com/demo-cloud/image/upload/v1/smartbiz/tenant-one/branding/photo.png");
    assert.equal(capturedForm.get("folder"), "smartbiz/tenant-one/branding");
    assert.equal(capturedForm.get("file").name, "store-logo.png");

    const managerApp = createApiServer({
      prisma: basePrisma("MANAGER"),
      botToken: token,
      imageStorage: { cloudName: "demo-cloud", apiKey: "public-key", apiSecret: "private-secret" },
    });
    const managerDenied = await managerApp.inject({
      method: "POST",
      url: "/api/v1/businesses/tenant-one/media/upload",
      headers: { ...headers, "content-type": "image/png", "x-smartbiz-media-purpose": "logo" },
      payload: Buffer.from("small-test-logo"),
    });
    assert.equal(managerDenied.statusCode, 403);
    assert.equal(managerDenied.json().error, "business_admin_required");
    await managerApp.close();
  } finally {
    globalThis.fetch = originalFetch;
    await app.close();
  }
});

test("product update validates category ownership and persists edited fields tenant-scoped", async () => {
  const prisma = basePrisma();
  let updateArgs;
  let findCount = 0;
  prisma.category = { findFirst: async ({ where }) => {
    assert.equal(where.businessId, "tenant-one");
    return where.id === "category-a" ? { id: "category-a" } : null;
  } };
  prisma.product = {
    findFirst: async ({ where }) => {
      assert.deepEqual(where, { id: "product-a", businessId: "tenant-one" });
      findCount += 1;
      return findCount === 1 ? { id: "product-a" } : {
        id: "product-a", businessId: "tenant-one", name: "Updated Latte",
        price: "4.25", imageUrl: "https://res.cloudinary.com/demo/image/upload/photo.jpg",
        category: { id: "category-a", name: "Drinks" },
      };
    },
    updateMany: async (args) => { updateArgs = args; return { count: 1 }; },
  };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "PATCH",
    url: "/api/v1/businesses/tenant-one/products/product-a",
    headers,
    payload: { name: "Updated Latte", price: 4.25, categoryId: "category-a" },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().name, "Updated Latte");
  assert.deepEqual(updateArgs.where, { id: "product-a", businessId: "tenant-one" });
  assert.deepEqual(updateArgs.data, { name: "Updated Latte", price: "4.25", categoryId: "category-a" });
  await app.close();
});

test("product update rejects products outside the authenticated tenant", async () => {
  const prisma = basePrisma();
  let updateCalled = false;
  prisma.product = {
    findFirst: async ({ where }) => {
      assert.deepEqual(where, { id: "another-tenant-product", businessId: "tenant-one" });
      return null;
    },
    updateMany: async () => { updateCalled = true; return { count: 1 }; },
  };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "PATCH",
    url: "/api/v1/businesses/tenant-one/products/another-tenant-product",
    headers,
    payload: { name: "Hijacked" },
  });
  assert.equal(response.statusCode, 404);
  assert.equal(updateCalled, false);
  await app.close();
});

test("category rename and reorder are scoped to the authenticated business", async () => {
  const prisma = basePrisma();
  let updateArgs;
  let findCount = 0;
  prisma.category = {
    findFirst: async ({ where }) => {
      findCount += 1;
      if (findCount === 1) {
        assert.deepEqual(where, { id: "category-a", businessId: "tenant-one", isActive: true });
        return { id: "category-a", name: "Coffee", sortOrder: 0 };
      }
      if (findCount === 2) {
        assert.deepEqual(where, { businessId: "tenant-one", name: "Hot Drinks" });
        return null;
      }
      return { id: "category-a", businessId: "tenant-one", name: "Hot Drinks", sortOrder: 2 };
    },
    updateMany: async (args) => { updateArgs = args; return { count: 1 }; },
  };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "PATCH",
    url: "/api/v1/businesses/tenant-one/categories/category-a",
    headers,
    payload: { name: "Hot Drinks", sortOrder: 2 },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().name, "Hot Drinks");
  assert.deepEqual(updateArgs, {
    where: { id: "category-a", businessId: "tenant-one", isActive: true },
    data: { name: "Hot Drinks", sortOrder: 2 },
  });
  await app.close();
});

test("category archive is blocked while products are assigned", async () => {
  const prisma = basePrisma();
  let archived = false;
  prisma.category = {
    findFirst: async () => ({ id: "category-a" }),
    updateMany: async () => { archived = true; return { count: 1 }; },
  };
  prisma.product = { count: async ({ where }) => {
    assert.deepEqual(where, { businessId: "tenant-one", categoryId: "category-a" });
    return 2;
  } };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "DELETE",
    url: "/api/v1/businesses/tenant-one/categories/category-a",
    headers,
  });
  assert.equal(response.statusCode, 409);
  assert.equal(response.json().error, "category_has_products");
  assert.equal(archived, false);
  await app.close();
});


test("product creation rejects categories that belong to another business", async () => {
  const prisma = basePrisma();
  let createCalled = false;
  prisma.category = { findFirst: async ({ where }) => {
    assert.deepEqual(where, { id: "foreign-category", businessId: "tenant-one", isActive: true });
    return null;
  } };
  prisma.product = {
    count: async () => 0,
    create: async () => { createCalled = true; return { id: "product-a" }; },
  };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/businesses/tenant-one/products",
    headers,
    payload: { name: "Test product", price: 10, categoryId: "foreign-category" },
  });
  assert.equal(response.statusCode, 400);
  assert.equal(response.json().error, "invalid_category");
  assert.equal(createCalled, false);
  await app.close();
});

test("category creation rejects duplicate names within the same business", async () => {
  const prisma = basePrisma();
  let createCalled = false;
  prisma.category = {
    findFirst: async ({ where }) => {
      assert.deepEqual(where, { businessId: "tenant-one", name: "Coffee" });
      return { id: "existing-category" };
    },
    create: async () => { createCalled = true; },
  };
  const app = createApiServer({ prisma, botToken: token });
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/businesses/tenant-one/categories",
    headers,
    payload: { name: "Coffee", sortOrder: 0 },
  });
  assert.equal(response.statusCode, 409);
  assert.equal(response.json().error, "category_name_exists");
  assert.equal(createCalled, false);
  await app.close();
});


test("public online seller checkout creates a server-priced tenant order and is idempotent", async () => {
  const checkoutToken = "8e03978a-8a3b-4e88-9c12-37d99a6d1f45";
  let savedOrder = null;
  let createCount = 0;
  let productQuery;
  const prisma = {
    business: { findFirst: async ({ where }) => {
      assert.deepEqual(where, { slug: "kerry-shop", isActive: true, type: { in: ["ONLINE_SELLER", "RESTAURANT"] } });
      return { id: "tenant-shop", currency: "USD", type: "ONLINE_SELLER" };
    } },
    $transaction: async (callback, options) => {
      assert.deepEqual(options, { isolationLevel: "Serializable" });
      return callback(prisma);
    },
    order: {
      findFirst: async ({ where }) => {
        assert.deepEqual(where, { businessId: "tenant-shop", publicCheckoutToken: checkoutToken });
        return savedOrder;
      },
      create: async ({ data }) => {
        createCount += 1;
        assert.equal(data.business.connect.id, "tenant-shop");
        assert.equal(data.customer.connect.businessId_id.id, "customer-shop");
        assert.equal(data.publicCheckoutToken, checkoutToken);
        assert.equal(data.subtotal, "25.00");
        assert.equal(data.total, "25.00");
        savedOrder = {
          id: "order-shop", orderNumber: data.orderNumber, status: "PENDING",
          subtotal: data.subtotal, total: data.total, currency: data.currency,
          items: data.items.create.map((item, index) => ({
            id: "line-" + index, productName: item.productName, quantity: item.quantity,
            unitPrice: item.unitPrice, lineTotal: item.lineTotal,
          })),
        };
        return savedOrder;
      },
    },
    product: { findMany: async (args) => {
      productQuery = args;
      return [{ id: "product-shop", businessId: "tenant-shop", name: "Coffee Beans", price: "12.50", status: "ACTIVE" }];
    } },
    customer: {
      findFirst: async ({ where }) => {
        assert.deepEqual(where, { businessId: "tenant-shop", phone: "+85512345678" });
        return null;
      },
      create: async ({ data }) => {
        assert.deepEqual(data, {
          businessId: "tenant-shop", displayName: "Dara", phone: "+85512345678", email: "dara@example.com",
        });
        return { id: "customer-shop" };
      },
    },
    notificationOutbox: { upsert: async () => ({ id: "outbox-shop" }) },
  };
  const app = createApiServer({ prisma, botToken: "public-checkout-test-token" });
  const payload = {
    checkoutToken, customerName: "Dara", customerPhone: "+855 12 345 678",
    customerEmail: "dara@example.com", customerNote: "Please call before delivery",
    items: [{ productId: "product-shop", quantity: 2 }],
  };
  const created = await app.inject({
    method: "POST", url: "/api/v1/public/stores/kerry-shop/orders",
    headers: { "content-type": "application/json" }, payload,
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().order.status, "PENDING");
  assert.equal(created.json().order.total, "25.00");
  assert.equal(created.json().order.items[0].unitPrice, "12.50");
  assert.equal(created.json().duplicate, false);
  assert.deepEqual(productQuery.where, {
    businessId: "tenant-shop", id: { in: ["product-shop"] }, status: "ACTIVE",
  });

  const replay = await app.inject({
    method: "POST", url: "/api/v1/public/stores/kerry-shop/orders",
    headers: { "content-type": "application/json" }, payload,
  });
  assert.equal(replay.statusCode, 200, replay.body);
  assert.equal(replay.json().duplicate, true);
  assert.equal(replay.json().order.id, "order-shop");
  assert.equal(createCount, 1);
  await app.close();
});

test("public online seller checkout rejects inactive or foreign products and malformed quantities", async () => {
  let customerCreated = false;
  const prisma = {
    business: { findFirst: async () => ({ id: "tenant-shop", currency: "KHR" }) },
    $transaction: async (callback) => callback(prisma),
    order: { findFirst: async () => null },
    product: { findMany: async () => [] },
    customer: {
      findFirst: async () => null,
      create: async () => { customerCreated = true; return { id: "customer-shop" }; },
    },
  };
  const app = createApiServer({ prisma, botToken: "public-checkout-test-token" });
  const unavailable = await app.inject({
    method: "POST", url: "/api/v1/public/stores/kerry-shop/orders",
    payload: {
      checkoutToken: "d7f8d4b4-3d31-4cb0-9f21-26e50c9d1d30",
      customerName: "Dara", customerPhone: "012345678",
      items: [{ productId: "foreign-product", quantity: 1 }],
    },
  });
  assert.equal(unavailable.statusCode, 409);
  assert.equal(unavailable.json().error, "product_unavailable");
  assert.equal(customerCreated, false);

  const invalid = await app.inject({
    method: "POST", url: "/api/v1/public/stores/kerry-shop/orders",
    payload: {
      checkoutToken: "d7f8d4b4-3d31-4cb0-9f21-26e50c9d1d30",
      customerName: "Dara", customerPhone: "012345678",
      items: [{ productId: "foreign-product", quantity: 0 }],
    },
  });
  assert.equal(invalid.statusCode, 400);
  await app.close();
});
