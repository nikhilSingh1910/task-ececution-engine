import { Router, Request, Response } from 'express';
import { getPool } from '../db/connection';

const router = Router();

let startTime = Date.now();

export function setStartTime(time: number) {
  startTime = time;
}

// workerManager and redis will be injected after initialization
let getWorkerStatusFn: (() => any) | null = null;
let redisStatus: string = 'unavailable';

export function injectWorkerStatus(fn: () => any) {
  getWorkerStatusFn = fn;
}

export function setRedisStatus(status: string) {
  redisStatus = status;
}

router.get('/', async (_req: Request, res: Response) => {
  let dbStatus = 'disconnected';
  try {
    const pool = getPool();
    await pool.query('SELECT 1');
    dbStatus = 'connected';
  } catch {
    dbStatus = 'disconnected';
  }

  const workerStatus = getWorkerStatusFn ? getWorkerStatusFn() : { total: 0, idle: 0, busy: 0 };

  res.json({
    status: 'ok',
    uptime_seconds: Math.floor((Date.now() - startTime) / 1000),
    workers: workerStatus,
    db: dbStatus,
    redis: redisStatus,
  });
});

export default router;
