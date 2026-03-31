require('dotenv').config();
const { fetchAndQueueTMDB } = require('./queue/producer');
const { tmdbWorker } = require('./queue/worker');

console.log('--- Starting Mangekyou Verse TMDB Ingestion Pipeline ---');
console.log('[System] Initializing TMDB worker and kicking off producer...');

process.on('SIGINT', async () => {
  console.log('[System] Gracefully shutting down TMDB ingestion pipeline...');
  await tmdbWorker.close();
  process.exit(0);
});

async function main() {
  try {
    console.log('[System] Dispatching TMDB jobs to the queue...');
    // Ingest both TV (cartoons) and Movies
    await fetchAndQueueTMDB('TV', 1);
    await fetchAndQueueTMDB('MOVIE', 1);
    console.log('[System] TMDB producer finished queuing items.');
    console.log('[System] Workers will continue processing until queue is empty.');
    console.log('[System] Press Ctrl+C to stop.');
  } catch (error) {
    console.error('[System] Critical error in TMDB ingestion:', error);
    process.exit(1);
  }
}

main();
