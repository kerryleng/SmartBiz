import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";

if (!process.env.DATABASE_URL) {
  throw new Error("DATABASE_URL is required to seed SmartBiz plans.");
}

const adapter = new PrismaPg({
  connectionString: process.env.DATABASE_URL
});
const prisma = new PrismaClient({ adapter });

const plans = [
  { code: "FREE", name: "Free", monthlyPrice: "0.00", annualPrice: "0.00" },
  { code: "PRO", name: "Pro", monthlyPrice: "9.00", annualPrice: "90.00" },
  { code: "PRO_PLUS", name: "Pro+", monthlyPrice: "29.00", annualPrice: "290.00" }
];

async function main() {
  for (const plan of plans) {
    await prisma.plan.upsert({
      where: { code: plan.code },
      update: {
        name: plan.name,
        monthlyPrice: plan.monthlyPrice,
        annualPrice: plan.annualPrice,
        isActive: true
      },
      create: {
        ...plan,
        entitlements: {
          tier: plan.code,
          featureFlags: [],
          limits: {}
        }
      }
    });
  }
  console.log("SmartBiz subscription plans seeded.");
}

try {
  await main();
} catch (error) {
  console.error("Plan seeding failed:", error);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
