const { Queue } = require('bullmq');
const Redis = require('ioredis');

// Reusable Redis connection
const connection = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', {
  maxRetriesPerRequest: null,
});

const defaultOptions = {
  attempts: 3,
  backoff: {
    type: 'exponential',
    delay: 2000,
  },
  removeOnComplete: true,
  removeOnFail: false,
};

// Create the ingestion queues
const ingestQueue = new Queue('ingest-anime', { connection, defaultJobOptions: defaultOptions }); // Keep legacy name if needed, but adding others
const animeQueue = new Queue('anime-ingestion', { connection, defaultJobOptions: defaultOptions });
const episodeQueue = new Queue('episode-ingestion', { connection, defaultJobOptions: defaultOptions });
const tmdbQueue = new Queue('tmdb-ingestion', { connection, defaultJobOptions: defaultOptions });

module.exports = { connection, ingestQueue, animeQueue, episodeQueue, tmdbQueue };
