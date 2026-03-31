const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function initSearchIndex() {
    try {
        console.log('[Database] Creating GIN indexes for Full Text Search...');
        
        await prisma.$executeRawUnsafe(`
            CREATE INDEX IF NOT EXISTS show_search_idx 
            ON "Show" 
            USING GIN (to_tsvector('english', coalesce("title", '') || ' ' || coalesce("englishTitle", '')));
        `);

        console.log('[Database] Search indexes created successfully.');
    } catch (error) {
        console.error('[Database] Failed to create search indexes:', error.message);
    } finally {
        await prisma.$disconnect();
    }
}

if (require.main === module) {
    initSearchIndex();
}

module.exports = { initSearchIndex };
