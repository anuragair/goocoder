import Redis from 'ioredis';
import env from './env.js';

const clients = new Map();

const getRedis = (role = 'producer') => {
  if (!env.REDIS_URL) {
    return null;
  }

  if (clients.has(role)) return clients.get(role);

  try {
    const redis = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: role === 'worker' ? null : 1,
      enableReadyCheck: false,
      retryStrategy(times) {
        return Math.min(times * 500, 5000);
      },
      lazyConnect: true,
    });

    redis.on('connect', () => console.log('✅ Redis connected'));
    redis.on('error', (error) => console.error('Redis connection error:', error.message));

    clients.set(role, redis);
    return redis;
  } catch (error) {
    console.error('Redis initialization error:', error.message);
    return null;
  }
};

export const closeRedis = () => {
  for (const redis of clients.values()) {
    redis.disconnect();
  }
  clients.clear();
};

export default getRedis;
