require('dotenv').config();
const { startProducer } = require('../src/queue/producers/animeProducer');
// We require the worker simply to initialize it, BullMQ handles the rest
require('../src/queue/workers/animeWorker');

console.log("=========================================");
console.log("   V2 Ingestion Queue Started (BullMQ)   ");
console.log("=========================================");
console.log("[Notice] Ensure Redis is running on localhost:6379 or provide REDIS_URL in .env");

// Boot up the ingestion producer tracking Jikan pages
startProducer();
