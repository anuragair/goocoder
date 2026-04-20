import Redis from 'ioredis';
import env from './env.js';

let redis = null;
let connectionFailed = false;

const getRedis = () => {
  // If no Redis URL configured, skip entirely
  if (!env.REDIS_URL) {
    return null;
  }

  // If previous connection permanently failed, don't retry
  if (connectionFailed) {
    return null;
  }

  if (redis) return redis;

  try {
    redis = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null, // Required by BullMQ
      enableReadyCheck: false,
      retryStrategy(times) {
        if (times > 3) {
          connectionFailed = true;
          return null; // Stop retrying
        }
        return Math.min(times * 100, 2000);
      },
      lazyConnect: true,
    });

    redis.on('connect', () => console.log('✅ Redis connected'));
    redis.on('error', () => {}); // Suppress noisy errors

    return redis;
  } catch {
    connectionFailed = true;
    return null;
  }
};

export default getRedis;
