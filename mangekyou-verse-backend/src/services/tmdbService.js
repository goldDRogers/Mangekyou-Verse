const axios = require('axios');
const { PrismaClient } = require('@prisma/client');
const { slugify } = require('../utils/slugify');

const prisma = new PrismaClient();
const TMDB_API_KEY = process.env.TMDB_API_KEY;
const TMDB_BASE_URL = 'https://api.themoviedb.org/3';

/**
 * Ingests a single TMDB item (TV show or Movie)
 * @param {Object} item - TMDB discovery item
 * @param {string} type - 'CARTOON' or 'MOVIE'
 */
const { findExistingShow } = require('./ingestionService');

/**
 * Ingests a single TMDB item (TV show or Movie)
 */
async function ingestTMDBItem(item, type) {
  try {
    const title = item.name || item.title;
    if (!title) return;

    const releaseDate = item.first_air_date || item.release_date;
    const releaseYear = releaseDate ? new Date(releaseDate).getFullYear() : null;

    // 1. Deduplication logic
    const existingShow = await findExistingShow(title, releaseYear);

    const slug = existingShow?.slug || slugify(title) || `tmdb-${item.id}`;
    const posterUrl = item.poster_path ? `https://image.tmdb.org/t/p/w500${item.poster_path}` : null;
    const bannerUrl = item.backdrop_path ? `https://image.tmdb.org/t/p/original${item.backdrop_path}` : null;
    const popularity = item.popularity || 0;
    const score = item.vote_average || 0;
    const synopsis = item.overview || null;

    const result = await prisma.show.upsert({
      where: { slug },
      update: {
        title,
        posterUrl,
        bannerUrl,
        releaseYear,
        popularity,
        score,
        synopsis
      },
      create: {
        title,
        slug,
        type,
        posterUrl,
        bannerUrl,
        releaseYear,
        popularity,
        score,
        synopsis
      }
    });

    console.log(`[TMDB Ingestion] Upserted ${type}: ${title} (Deduped: ${!!existingShow})`);
    return result;
  } catch (error) {
    console.error(`[TMDB Ingestion] Error ingesting item ${item.id}:`, error.message);
  }
}

/**
 * Fetches and ingests animated content from TMDB
 */
async function fetchAndIngestTMDB(type = 'TV', page = 1) {
  try {
    const endpoint = type === 'TV' ? '/discover/tv' : '/discover/movie';
    const mediaType = type === 'TV' ? 'CARTOON' : 'MOVIE';

    console.log(`[TMDB] Fetching ${type} page ${page}...`);
    
    const response = await axios.get(`${TMDB_BASE_URL}${endpoint}`, {
      params: {
        api_key: TMDB_API_KEY,
        with_genres: 16, // Animation
        page: page,
        sort_by: 'popularity.desc'
      }
    });

    const items = response.data.results;
    if (!items || items.length === 0) return;

    for (const item of items) {
      await ingestTMDBItem(item, mediaType);
    }

    if (response.data.total_pages > page && page < 5) { // Limit for testing/logic
       await fetchAndIngestTMDB(type, page + 1);
    }
  } catch (error) {
    console.error(`[TMDB] Error fetching from TMDB:`, error.message);
  }
}

module.exports = {
  fetchAndIngestTMDB,
  ingestTMDBItem
};
