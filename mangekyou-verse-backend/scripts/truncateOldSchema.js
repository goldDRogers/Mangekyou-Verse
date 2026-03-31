const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  try {
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "public"."Show" CASCADE;`);
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "public"."Episode" CASCADE;`);
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "public"."Stream" CASCADE;`);
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "public"."Genre" CASCADE;`);
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "public"."ShowGenre" CASCADE;`);
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "public"."Studio" CASCADE;`);
    await prisma.$executeRawUnsafe(`DROP TABLE IF EXISTS "public"."ShowStudio" CASCADE;`);
    
    // Also drop the enums if they exist in public schema and we need to redefine them
    await prisma.$executeRawUnsafe(`DROP TYPE IF EXISTS "public"."ShowType" CASCADE;`);
    await prisma.$executeRawUnsafe(`DROP TYPE IF EXISTS "public"."DataSource" CASCADE;`);
    await prisma.$executeRawUnsafe(`DROP TYPE IF EXISTS "public"."MediaType" CASCADE;`);
    await prisma.$executeRawUnsafe(`DROP TYPE IF EXISTS "public"."Status" CASCADE;`);
    
    console.log("Successfully dropped legacy tables and types!");
  } catch (error) {
    console.error("Error dropping tables:", error);
  } finally {
    await prisma.$disconnect();
  }
}

main();
