const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

/**
 * High performance search using PostgreSQL Full Text Search
 */
async function searchShows(query, filters = {}) {
    const { 
        type, 
        genre, 
        year, 
        sortBy = 'popularity', 
        page = 1, 
        limit = 20 
    } = filters;

    const skip = (page - 1) * limit;

    // Base where conditions for standard Prisma filtering
    const where = {};
    if (type) where.type = type;
    if (year) where.releaseYear = parseInt(year);
    if (genre) {
        where.genres = {
            some: {
                genre: {
                    name: genre
                }
            }
        };
    }

    try {
        let results;
        let total;

        if (query) {
            // Use PostgreSQL Full Text Search for the title
            // Note: This requires a GIN index on to_tsvector for performance
            // We use Prisma.sql for raw segments
            
            // Formatting query for to_tsquery (e.g., 'Naruto' -> 'Naruto:*')
            const formattedQuery = query.trim().split(/\s+/).join(' & ') + ':*';

            results = await prisma.$queryRaw`
                SELECT * FROM "Show"
                WHERE 
                    (to_tsvector('english', coalesce("title", '') || ' ' || coalesce("englishTitle", '')) @@ to_tsquery('english', ${formattedQuery}))
                    ${type ? prisma.sql`AND "type"::text = ${type}` : prisma.empty}
                    ${year ? prisma.sql`AND "releaseYear" = ${parseInt(year)}` : prisma.empty}
                ORDER BY 
                    ${sortBy === 'score' ? prisma.sql`"score" DESC` : prisma.sql`"popularity" DESC`}
                LIMIT ${limit} OFFSET ${skip}
            `;

            // For count we do similar
            const countResult = await prisma.$queryRaw`
                SELECT count(*)::int as count FROM "Show"
                WHERE 
                    (to_tsvector('english', coalesce("title", '') || ' ' || coalesce("englishTitle", '')) @@ to_tsquery('english', ${formattedQuery}))
                    ${type ? prisma.sql`AND "type"::text = ${type}` : prisma.empty}
                    ${year ? prisma.sql`AND "releaseYear" = ${parseInt(year)}` : prisma.empty}
            `;
            total = countResult[0]?.count || 0;

        } else {
            // Standard Prisma search if no text query
            results = await prisma.show.findMany({
                where,
                orderBy: {
                    [sortBy]: 'desc'
                },
                take: limit,
                skip
            });
            total = await prisma.show.count({ where });
        }

        return {
            results,
            pagination: {
                total,
                page,
                limit,
                pages: Math.ceil(total / limit)
            }
        };
    } catch (error) {
        console.error('[SearchService] Search error:', error.message);
        throw error;
    }
}

module.exports = { searchShows };
