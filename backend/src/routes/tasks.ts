import { Router, Request, Response, NextFunction } from 'express';
import { taskService } from '../services/taskService';
import { sseService } from '../services/sseService';
import { workerManager } from '../workers/workerManager';
import { TaskQueryParams } from '../types';

const router = Router();

// POST /api/tasks - Submit a new task
router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientId = (req as any).clientId;
    const task = await taskService.submit(req.body, clientId);
    sseService.broadcast({ event: 'task_created', data: task, clientId });
    res.status(201).json(task);
  } catch (err) {
    next(err);
  }
});

// GET /api/tasks - Query tasks with filters (forced to authenticated client)
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientId = (req as any).clientId;
    const params: TaskQueryParams = {
      status: req.query.status as any,
      priority: req.query.priority ? parseInt(req.query.priority as string, 10) : undefined,
      type: req.query.type as any,
      client_id: clientId,
      from_date: req.query.from_date as string,
      to_date: req.query.to_date as string,
      page: req.query.page ? parseInt(req.query.page as string, 10) : undefined,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : undefined,
      sort_by: req.query.sort_by as any,
      sort_order: req.query.sort_order as any,
    };
    const result = await taskService.query(params);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

// GET /api/tasks/dlq - Get dead letter queue (filtered by client)
router.get('/dlq', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientId = (req as any).clientId;
    const dlq = await taskService.getDeadLetterQueue(clientId);
    res.json(dlq);
  } catch (err) {
    next(err);
  }
});

// GET /api/tasks/:id - Get single task (must belong to client)
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientId = (req as any).clientId;
    const task = await taskService.getById(req.params.id);
    if (!task || task.client_id !== clientId) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }
    res.json(task);
  } catch (err) {
    next(err);
  }
});

// POST /api/tasks/:id/cancel - Cancel a task (must belong to client)
router.post('/:id/cancel', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientId = (req as any).clientId;
    const existing = await taskService.getById(req.params.id);
    if (!existing || existing.client_id !== clientId) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }

    const task = await taskService.cancel(req.params.id);

    // If the task was running, notify the worker to cancel
    if (task.status === 'cancelled' && task.worker_id) {
      workerManager.cancelTask(req.params.id);
    }

    sseService.broadcast({ event: 'task_cancelled', data: task, clientId });
    res.json(task);
  } catch (err) {
    next(err);
  }
});

// POST /api/tasks/:id/retry - Retry a dead-lettered task (must belong to client)
router.post('/:id/retry', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const clientId = (req as any).clientId;
    const existing = await taskService.getById(req.params.id);
    if (!existing || existing.client_id !== clientId) {
      res.status(404).json({ error: 'Task not found' });
      return;
    }

    const task = await taskService.retryDeadLetteredTask(req.params.id);
    sseService.broadcast({ event: 'task_updated', data: task, clientId });
    res.json(task);
  } catch (err) {
    next(err);
  }
});

export default router;
