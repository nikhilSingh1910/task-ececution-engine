import express from 'express';
import cors from 'cors';
import http from 'http';
import { config } from './config';
import { logger } from './logger';
import * as db from './db/connection';
import { errorHandler } from './middleware/errorHandler';
import healthRouter, { setStartTime, injectWorkerStatus, setRedisStatus } from './routes/health';
import taskRouter from './routes/tasks';
import sseRouter from './routes/sse';
import analyticsRouter from './routes/analytics';
import { apiKeyMiddleware } from './middleware/apiKey';
import { rateLimiter } from './middleware/rateLimiter';
import { workerManager } from './workers/workerManager';
import { schedulerService } from './services/schedulerService';
import { sseService } from './services/sseService';
import { initRedis, getRedis } from './services/redis';
import { seedDatabase } from './db/seed';

const app = express();

app.use(cors({ origin: '*' }));
app.use(express.json());

// Health route - no auth needed
app.use('/api/health', healthRouter);

// SSE route - auth optional (filters by key if provided)
app.use('/api/sse', sseRouter);

// Seed endpoint - no rate limiting
app.post('/api/seed', apiKeyMiddleware, async (_req, res, next) => {
  try {
    const count = await seedDatabase();
    res.json({ message: `Seeded ${count} tasks` });
  } catch (err) {
    next(err);
  }
});

// Task routes - auth + rate limiting required
app.use('/api/tasks', apiKeyMiddleware, rateLimiter, taskRouter);

// Analytics routes - auth required, no rate limiting
app.use('/api/analytics', apiKeyMiddleware, analyticsRouter);

app.use(errorHandler);

let server: http.Server;

async function bootstrap() {
  setStartTime(Date.now());

  // Initialize database
  await db.initialize();
  await db.runMigrations();

  // Initialize Redis (optional)
  try {
    await initRedis();
    setRedisStatus('connected');
    logger.info('Redis connected');
  } catch (err) {
    logger.warn('Redis unavailable, using in-memory fallbacks');
    setRedisStatus('unavailable');
  }

  // Startup recovery: reset stale running tasks
  const pool = db.getPool();
  const [result] = await pool.query(
    `UPDATE tasks SET status = 'pending', worker_id = NULL, progress = 0, started_at = NULL WHERE status = 'running'`
  ) as any;
  if (result.affectedRows > 0) {
    logger.info({ count: result.affectedRows }, 'Reset stale running tasks to pending');
  }

  // Initialize worker pool
  workerManager.initialize(config.WORKER_COUNT);
  injectWorkerStatus(() => workerManager.getWorkerStatus());

  // Initialize SSE service
  sseService.initialize();

  // Start scheduler
  schedulerService.start();

  // Start server
  server = app.listen(config.PORT, () => {
    logger.info({ port: config.PORT, workers: config.WORKER_COUNT }, 'Task Engine started');
  });
}

function gracefulShutdown(signal: string) {
  logger.info({ signal }, 'Graceful shutdown initiated');

  // Stop accepting new connections
  if (server) {
    server.close(() => {
      logger.info('HTTP server closed');
    });
  }

  // Stop scheduler
  schedulerService.stop();

  // Drain SSE connections
  sseService.drainAll();

  // Wait for workers then exit
  workerManager.shutdown().then(async () => {
    await db.close();
    const redis = getRedis();
    if (redis) {
      redis.disconnect();
    }
    logger.info('Shutdown complete');
    process.exit(0);
  });

  // Force exit after 30s
  setTimeout(() => {
    logger.error('Forced shutdown after timeout');
    process.exit(1);
  }, 30000);
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});

export { app };
