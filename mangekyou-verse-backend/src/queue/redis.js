const { Redis } = require('ioredis');

// Connect to a local Redis instance or parse a REDIS_URL from .env
const redisConnection = new Redis(process.env.REDIS_URL || 'redis://127.0.0.1:6379', {
  maxRetriesPerRequest: null,
});

redisConnection.on('error', (err) => {
  console.error('[Redis Core] Connection error:', err);
});

module.exports = redisConnection;
