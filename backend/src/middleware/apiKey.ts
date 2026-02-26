import { Request, Response, NextFunction } from 'express';
import { getPool } from '../db/connection';
import { logger } from '../logger';

// In-memory cache for validated API keys (5 min TTL)
const apiKeyCache = new Map<string, { valid: boolean; expiresAt: number }>();
const CACHE_TTL_MS = 5 * 60 * 1000;

async function validateApiKey(apiKey: string): Promise<boolean> {
  const cached = apiKeyCache.get(apiKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.valid;
  }

  try {
    const pool = getPool();
    const [rows] = await pool.query(
      'SELECT api_key FROM api_keys WHERE api_key = ? AND is_active = TRUE',
      [apiKey]
    ) as any;

    const valid = rows.length > 0;
    apiKeyCache.set(apiKey, { valid, expiresAt: Date.now() + CACHE_TTL_MS });
    return valid;
  } catch (err) {
    logger.error({ err }, 'API key validation error');
    return false;
  }
}

export async function apiKeyMiddleware(req: Request, res: Response, next: NextFunction): Promise<void> {
  const apiKey = req.headers['x-api-key'] as string;

  if (!apiKey) {
    res.status(401).json({ error: 'X-API-Key header required' });
    return;
  }

  const valid = await validateApiKey(apiKey);
  if (!valid) {
    res.status(403).json({ error: 'Invalid API key' });
    return;
  }

  (req as any).clientId = apiKey;
  next();
}
