import { Request, Response, NextFunction } from 'express';
import { config } from '../config';
import { getRedis } from '../services/redis';
import { logger } from '../logger';

// In-memory fallback: Map<clientId, timestamps[]>
const clientWindows = new Map<string, number[]>();

async function checkRateLimitRedis(clientId: string): Promise<{ allowed: boolean; remaining: number }> {
  const redis = getRedis()!;
  const key = `rate_limit:${clientId}`;
  const now = Date.now();
  const windowStart = now - config.RATE_LIMIT_WINDOW_MS;

  const pipeline = redis.pipeline();
  pipeline.zremrangebyscore(key, 0, windowStart);
  pipeline.zadd(key, now, `${now}-${Math.random().toString(36).slice(2)}`);
  pipeline.zcard(key);
  pipeline.expire(key, Math.ceil(config.RATE_LIMIT_WINDOW_MS / 1000));

  const results = await pipeline.exec();
  const count = results![2][1] as number;

  if (count > config.RATE_LIMIT_MAX) {
    // Remove the entry we just added
    await redis.zremrangebyscore(key, now, now);
    return { allowed: false, remaining: 0 };
  }

  return { allowed: true, remaining: config.RATE_LIMIT_MAX - count };
}

function checkRateLimitMemory(clientId: string): { allowed: boolean; remaining: number } {
  const now = Date.now();
  const windowStart = now - config.RATE_LIMIT_WINDOW_MS;

  let timestamps = clientWindows.get(clientId) || [];
  timestamps = timestamps.filter((t) => t > windowStart);

  if (timestamps.length >= config.RATE_LIMIT_MAX) {
    clientWindows.set(clientId, timestamps);
    return { allowed: false, remaining: 0 };
  }

  timestamps.push(now);
  clientWindows.set(clientId, timestamps);
  return { allowed: true, remaining: config.RATE_LIMIT_MAX - timestamps.length };
}

export async function rateLimiter(req: Request, res: Response, next: NextFunction): Promise<void> {
  // Only rate limit task submission (POST)
  if (req.method !== 'POST') {
    next();
    return;
  }

  const clientId = (req as any).clientId as string;
  if (!clientId) {
    res.status(401).json({ error: 'API key required for rate limiting' });
    return;
  }

  let result: { allowed: boolean; remaining: number };

  const redis = getRedis();
  if (redis) {
    try {
      result = await checkRateLimitRedis(clientId);
    } catch (err) {
      logger.warn({ err }, 'Redis rate limit check failed, falling back to memory');
      result = checkRateLimitMemory(clientId);
    }
  } else {
    result = checkRateLimitMemory(clientId);
  }

  res.set('X-RateLimit-Limit', String(config.RATE_LIMIT_MAX));
  res.set('X-RateLimit-Remaining', String(result.remaining));
  res.set('X-RateLimit-Window-Seconds', String(config.RATE_LIMIT_WINDOW_MS / 1000));

  if (!result.allowed) {
    res.status(429).json({
      error: 'Rate limit exceeded',
      limit: config.RATE_LIMIT_MAX,
      window_seconds: config.RATE_LIMIT_WINDOW_MS / 1000,
      retry_after_ms: config.RATE_LIMIT_WINDOW_MS,
    });
    return;
  }

  next();
}

// Export for testing
export { checkRateLimitMemory, clientWindows };
