import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required to seed SmartBiz plans.");

const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
const prisma = new PrismaClient({ adapter });

const plans = [
  { code: "FREE", name: "Free", monthlyPrice: "0.00", annualPrice: "0.00",
    entitlements: { tier: "FREE", featureFlags: ["core_operations"], limits: { products: 50, customers: 500, campaignsPerMonth: 0 } } },
  { code: "PRO", name: "Pro", monthlyPrice: "9.00", annualPrice: "90.00",
    entitlements: { tier: "PRO", featureFlags: ["core_operations", "crm", "marketing_campaigns", "loyalty", "analytics", "telegram_notifications"], limits: { products: 1000, customers: 10000, campaignsPerMonth: 30 } } },
  { code: "PRO_PLUS", name: "Pro+", monthlyPrice: "29.00", annualPrice: "290.00",
    entitlements: { tier: "PRO_PLUS", featureFlags: ["core_operations", "crm", "marketing_campaigns", "loyalty", "analytics", "advanced_analytics", "retention_automation", "telegram_notifications"], limits: { products: 10000, customers: 100000, campaignsPerMonth: 200 } } },
];

async function main() {
  for (const plan of plans) {
    await prisma.plan.upsert({
      where: { code: plan.code },
      update: { name: plan.name, monthlyPrice: plan.monthlyPrice, annualPrice: plan.annualPrice, entitlements: plan.entitlements, isActive: true },
      create: { ...plan, isActive: true },
    });
  }
  console.log("SmartBiz plans seeded with server-enforced entitlements.");
}

try { await main(); }
catch (error) { console.error("Plan seeding failed:", error); process.exitCode = 1; }
finally { await prisma.$disconnect(); }
