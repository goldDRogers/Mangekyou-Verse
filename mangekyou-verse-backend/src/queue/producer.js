const axios = require('axios');
const { animeQueue, tmdbQueue } = require('./queue');

const JIKAN_API = process.env.JIKAN_API || 'https://api.jikan.moe/v4';
const TMDB_API_KEY = process.env.TMDB_API_KEY;

/**
 * Fetches anime from Jikan API and pushes them to the queue
 */
async function fetchAndQueueAnime(page = 1) {
  try {
    console.log(`[Producer] Jikan Page ${page}...`);
    const response = await axios.get(`${JIKAN_API}/anime?page=${page}`);
    const { data: animes, pagination } = response.data;

    for (const anime of animes) {
      // Ingest the initial record as minimal to allow worker to fetch full
      await animeQueue.add('anime-ingestion', { mal_id: anime.mal_id }, { jobId: `anime-${anime.mal_id}` });
    }

    if (pagination.has_next_page) {
      await new Promise(r => setTimeout(r, 2000)); // Protect Jikan rate limit
      return fetchAndQueueAnime(page + 1);
    }
  } catch (error) {
    if (error.response?.status === 429) {
      console.warn(`[Producer] Jikan Rate Limit hit on page ${page}. Waiting 5 seconds and retrying...`);
      await new Promise(r => setTimeout(r, 5000));
      return fetchAndQueueAnime(page);
    }
    console.error(`[Producer] Jikan Error page ${page}:`, error.message);
  }
}

/**
 * Fetches worldwide content from TMDB
 */
async function fetchAndQueueTMDB(type = 'TV', page = 1) {
  try {
    const endpoint = type === 'TV' ? '/discover/tv' : '/discover/movie';
    const mediaType = type === 'TV' ? 'CARTOON' : 'MOVIE';

    console.log(`[Producer] TMDB ${type} Page ${page}...`);
    const response = await axios.get(`https://api.themoviedb.org/3${endpoint}`, {
      params: {
        api_key: TMDB_API_KEY,
        with_genres: 16, // Animation
        page
      }
    });

    for (const item of response.data.results) {
      await tmdbQueue.add('ingest-tmdb', { item, type: mediaType }, { jobId: `tmdb-${item.id}` });
    }

    if (page < response.data.total_pages && page < 50) { // Safety limit for testing
       return fetchAndQueueTMDB(type, page + 1);
    }
  } catch (error) {
    console.error(`[Producer] TMDB Error:`, error.message);
  }
}

module.exports = { fetchAndQueueAnime, fetchAndQueueTMDB };
