import Redis from 'ioredis';
import { config } from '../config';
import { logger } from '../logger';

let redis: Redis | null = null;

export async function initRedis(): Promise<void> {
  if (!config.REDIS_URL) {
    throw new Error('REDIS_URL not configured');
  }

  redis = new Redis(config.REDIS_URL, {
    maxRetriesPerRequest: 3,
    retryStrategy: (times) => {
      if (times > 3) return null;
      return Math.min(times * 200, 2000);
    },
    lazyConnect: true,
  });

  redis.on('error', (err) => {
    logger.error({ err }, 'Redis connection error');
  });

  await redis.connect();
  await redis.ping();
}

export function getRedis(): Redis | null {
  return redis;
}
