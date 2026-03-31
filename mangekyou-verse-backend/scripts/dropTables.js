const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  try {
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "public"."profiles" CASCADE`);
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "public"."users" CASCADE`);
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "public"."referrals" CASCADE`);
    console.log("Successfully dropped interfering tables!");
  } catch (error) {
    console.error("Error dropping tables:", error);
  } finally {
    await prisma.$disconnect();
  }
}

main();
