const { Queue } = require('bullmq');
const axios = require('axios');
const redisConnection = require('../redis');

const ingestQueue = new Queue('ingest-anime-queue', { connection: redisConnection });

const JIKAN_BASE_URL = 'https://api.jikan.moe/v4';

async function queueAnimePage(page = 1) {
  try {
    console.log(`[Producer] Fetching Jikan page ${page}...`);
    const response = await axios.get(`${JIKAN_BASE_URL}/anime`, {
      params: {
        page,
        limit: 25,
        order_by: 'popularity',
        sort: 'desc'
      }
    });

    const animes = response.data.data;
    const pagination = response.data.pagination;

    for (const anime of animes) {
      await ingestQueue.add('fetch-anime-details', { mal_id: anime.mal_id }, {
        attempts: 5,
        backoff: {
          type: 'exponential',
          delay: 2000 // 2s, 4s, 8s -> handles 429s beautifully
        }
      });
      console.log(`[Producer] Added Anime ID ${anime.mal_id} to the ingestion queue.`);
    }

    if (pagination.has_next_page) {
      console.log(`[Producer] Enqueueing next page ${page + 1} after delay to respect rate limit...`);
      setTimeout(() => queueAnimePage(page + 1), 2000);
    } else {
      console.log('[Producer] Finished queueing all anime.');
    }
  } catch (error) {
    console.error(`[Producer] Error on page ${page}:`, error.message);
    // Exponential retry for producer on failure
    setTimeout(() => queueAnimePage(page), 5000);
  }
}

module.exports = { startProducer: () => queueAnimePage(1) };
