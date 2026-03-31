const { Worker } = require('bullmq');
const { connection, episodeQueue } = require('./queue');
const ingestionService = require('../services/ingestion/ingestionService');

const workerConfig = {
  connection,
  concurrency: 5, // Process multiple jobs concurrently for better performance
  limiter: {
    max: 10,
    duration: 1000,
  },
  lockDuration: 60000, // 1 minute lock to prevent overlap on heavy jobs
};

// 1. Anime Worker (Jikan)
const animeWorker = new Worker('anime-ingestion', async (job) => {
  const { mal_id } = job.data;
  
  // Fetch
  const rawData = await ingestionService.fetchJikanAnime(mal_id);
  
  // Normalize
  const normalizedData = ingestionService.normalizeJikan(rawData);
  
  // Ingest
  const show = await ingestionService.upsertShow(normalizedData);
  
  if (show) {
    // Dispatch episodes job
    await episodeQueue.add(`episodes-${mal_id}`, { showId: show.id, mal_id }, { jobId: `eps-${mal_id}` });
    
    // Link relations
    await ingestionService.ingestRelations(show.id, mal_id);
  }
}, workerConfig);

// Legacy listener for old queue name if any
const legacyWorker = new Worker('ingest-anime', async (job) => {
    const { mal_id } = job.data;
    const rawData = await ingestionService.fetchJikanAnime(mal_id);
    const normalizedData = ingestionService.normalizeJikan(rawData);
    await ingestionService.upsertShow(normalizedData);
}, workerConfig);

// 2. Episode Worker
const episodeWorker = new Worker('episode-ingestion', async (job) => {
  const { showId, mal_id } = job.data;
  
  // Fetch episodes
  const episodes = await ingestionService.fetchJikanEpisodes(mal_id);
  
  // Ingest episodes
  await ingestionService.ingestEpisodes(showId, episodes);
}, workerConfig);

// 3. TMDB Worker
const tmdbWorker = new Worker('tmdb-ingestion', async (job) => {
  const { item, type } = job.data;
  
  // Normalize TMDB item
  const normalizedData = ingestionService.normalizeTMDB(item, type);
  
  // Ingest
  await ingestionService.upsertShow(normalizedData);
}, workerConfig);

const workers = [animeWorker, legacyWorker, episodeWorker, tmdbWorker];

workers.forEach(w => {
  w.on('completed', (job) => console.log(`[Worker] Job ${job.id} - ${job.name} completed successfully.`));
  w.on('failed', (job, err) => {
    console.error(`[Worker] Job ${job.id} failed after ${job.attemptsMade} attempts: ${err.message}`);
  });
});

process.on('SIGINT', async () => {
  console.log('[Worker] Graceful shutdown initiated...');
  await Promise.all(workers.map(w => w.close()));
  process.exit(0);
});

module.exports = { animeWorker, episodeWorker, tmdbWorker };
