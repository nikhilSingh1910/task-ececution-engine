import { Router, Request, Response } from 'express';
import { sseService } from '../services/sseService';
import { taskService } from '../services/taskService';
import { workerManager } from '../workers/workerManager';

const router = Router();

// GET /api/sse/events - SSE stream
router.get('/events', async (req: Request, res: Response) => {
  const apiKey = (req.query.apiKey as string) || (req.headers['x-api-key'] as string) || null;

  const connectionId = sseService.addClient(res, apiKey);

  // Send current state snapshot (filtered by client)
  try {
    const tasks = await taskService.getRecentTasks(100, apiKey || undefined);
    res.write(`event: snapshot\ndata: ${JSON.stringify(tasks)}\n\n`);

    const workerStatus = workerManager.getWorkerStatus();
    res.write(`event: worker_status\ndata: ${JSON.stringify(workerStatus)}\n\n`);
  } catch (err) {
    // Connection may have been closed already
  }
});

export default router;
