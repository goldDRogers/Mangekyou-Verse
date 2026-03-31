require('dotenv').config();
const { fetchAndQueueAnime } = require('./queue/producer');
const { animeWorker, episodeWorker, tmdbWorker } = require('./queue/worker');

console.log('--- Starting Mangekyou Verse Anime Ingestion Pipeline ---');
console.log('[System] Initializing workers and kicking off producer...');

// Graceful shutdown for all workers
process.on('SIGINT', async () => {
  console.log('[System] Gracefully shutting down ingestion pipeline...');
  await Promise.all([
    animeWorker.close(),
    episodeWorker.close(),
    tmdbWorker.close()
  ]);
  process.exit(0);
});

async function main() {
  try {
    console.log('[System] Dispatching initial jobs to the queue...');
    await fetchAndQueueAnime(1);
    console.log('[System] Producer has finished fetching all pages.');
    console.log('[System] Workers will continue running until all jobs are processed.');
    console.log('[System] Press Ctrl+C to stop the process gracefully.');
  } catch (error) {
    console.error('[System] Critical error running ingestion:', error);
    process.exit(1);
  }
}

// Start pipeline
main();
