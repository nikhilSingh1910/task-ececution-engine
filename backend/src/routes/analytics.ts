import { Router, Request, Response, NextFunction } from 'express';
import { analyticsService } from '../services/analyticsService';

const router = Router();

// GET /api/analytics/execution-time
router.get('/execution-time', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientId = (req as any).clientId;
    const data = await analyticsService.getAvgExecutionTime(clientId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/throughput?interval=hour|minute|day
router.get('/throughput', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientId = (req as any).clientId;
    const interval = (req.query.interval as string) || 'hour';
    const data = await analyticsService.getThroughput(interval, clientId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/failure-rate
router.get('/failure-rate', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientId = (req as any).clientId;
    const data = await analyticsService.getFailureRate(clientId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/queue-wait
router.get('/queue-wait', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientId = (req as any).clientId;
    const data = await analyticsService.getQueueWaitDistribution(clientId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

// GET /api/analytics/overview
router.get('/overview', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientId = (req as any).clientId;
    const data = await analyticsService.getOverview(clientId);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

export default router;
