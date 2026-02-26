import { Worker } from 'worker_threads';
import path from 'path';
import { v4 as uuidv4 } from 'uuid';
import { Task, WorkerOutboundMessage, WorkerStatus } from '../types';
import { taskService } from '../services/taskService';
import { sseService } from '../services/sseService';
import { logger } from '../logger';
import { config } from '../config';

interface ManagedWorker {
  worker: Worker;
  id: string;
  status: 'idle' | 'busy';
  currentTaskId: string | null;
  currentClientId: string | null;
  startedAt: Date | null;
  lastProgressAt: Date | null;
}

class WorkerManager {
  private workers: Map<string, ManagedWorker> = new Map();
  private workerCount: number = 0;
  private isShuttingDown: boolean = false;
  private watchdogInterval: NodeJS.Timeout | null = null;
  private onWorkerFreeFn: (() => void) | null = null;

  initialize(count: number): void {
    this.workerCount = count;

    for (let i = 0; i < count; i++) {
      this.spawnWorker();
    }

    // Start watchdog for hung worker detection
    this.watchdogInterval = setInterval(() => this.checkHungWorkers(), 15000);

    logger.info({ workerCount: count }, 'Worker pool initialized');
  }

  setOnWorkerFree(fn: () => void): void {
    this.onWorkerFreeFn = fn;
  }

  private spawnWorker(): ManagedWorker {
    const id = uuidv4();
    const workerPath = path.join(__dirname, 'workerThread.js');

    // In development with ts-node, we need to use the .ts file
    let resolvedPath = workerPath;
    try {
      require.resolve(workerPath);
    } catch {
      resolvedPath = path.join(__dirname, 'workerThread.ts');
    }

    const worker = new Worker(resolvedPath, {
      execArgv: resolvedPath.endsWith('.ts') ? ['--require', 'ts-node/register'] : [],
    });

    const managed: ManagedWorker = {
      worker,
      id,
      status: 'idle',
      currentTaskId: null,
      currentClientId: null,
      startedAt: null,
      lastProgressAt: null,
    };

    this.registerHandlers(managed);
    this.workers.set(id, managed);
    return managed;
  }

  private registerHandlers(managed: ManagedWorker): void {
    managed.worker.on('message', async (msg: WorkerOutboundMessage) => {
      await this.handleWorkerMessage(managed, msg);
    });

    managed.worker.on('error', (err) => {
      logger.error({ workerId: managed.id, err }, 'Worker error');
    });

    managed.worker.on('exit', (code) => {
      if (this.isShuttingDown) return;

      logger.error({ workerId: managed.id, exitCode: code }, 'Worker crashed');
      const crashedTaskId = managed.currentTaskId;
      const crashedClientId = managed.currentClientId || undefined;

      // Remove old worker
      this.workers.delete(managed.id);

      // Respawn
      const newManaged = this.spawnWorker();
      logger.info({ oldWorkerId: managed.id, newWorkerId: newManaged.id }, 'Worker respawned');

      // Handle crashed task
      if (crashedTaskId) {
        this.handleTaskFailure(crashedTaskId, 'Worker process crashed', crashedClientId);
      }
    });
  }

  private async handleWorkerMessage(managed: ManagedWorker, msg: WorkerOutboundMessage): Promise<void> {
    switch (msg.type) {
      case 'progress':
        managed.lastProgressAt = new Date();
        await taskService.updateProgress(msg.taskId, msg.progress!);
        sseService.broadcast({
          event: 'task_progress',
          data: { taskId: msg.taskId, progress: msg.progress },
          clientId: managed.currentClientId || undefined,
        });
        break;

      case 'completed': {
        const clientId = managed.currentClientId || undefined;
        managed.status = 'idle';
        managed.currentTaskId = null;
        managed.currentClientId = null;
        managed.startedAt = null;
        managed.lastProgressAt = null;
        await taskService.completeTask(msg.taskId, msg.result!);
        sseService.broadcast({
          event: 'task_completed',
          data: { taskId: msg.taskId, result: msg.result },
          clientId,
        });
        this.broadcastWorkerStatus();
        this.notifyWorkerFree();
        break;
      }

      case 'failed': {
        const clientId = managed.currentClientId || undefined;
        managed.status = 'idle';
        managed.currentTaskId = null;
        managed.currentClientId = null;
        managed.startedAt = null;
        managed.lastProgressAt = null;
        await this.handleTaskFailure(msg.taskId, msg.error!, clientId);
        this.broadcastWorkerStatus();
        this.notifyWorkerFree();
        break;
      }

      case 'cancelled':
        managed.status = 'idle';
        managed.currentTaskId = null;
        managed.currentClientId = null;
        managed.startedAt = null;
        managed.lastProgressAt = null;
        this.broadcastWorkerStatus();
        this.notifyWorkerFree();
        break;
    }
  }

  private async handleTaskFailure(taskId: string, error: string, clientId?: string): Promise<void> {
    try {
      const task = await taskService.getById(taskId);
      if (!task) return;
      const taskClientId = clientId || task.client_id;

      if (task.retry_count < task.max_retries) {
        // Retry
        const updated = await taskService.retryTask(taskId);
        logger.warn({ taskId, retryCount: updated.retry_count }, 'Task retrying');
        sseService.broadcast({ event: 'task_updated', data: updated, clientId: taskClientId });
      } else {
        // Dead letter
        await taskService.deadLetterTask(taskId, error);
        const updated = await taskService.getById(taskId);
        sseService.broadcast({ event: 'task_dead_lettered', data: { taskId, error, task: updated }, clientId: taskClientId });
      }
    } catch (err) {
      logger.error({ taskId, err }, 'Error handling task failure');
    }
  }

  assignTask(task: Task, workerId?: string): boolean {
    // Find a specific worker or first idle worker
    let managed: ManagedWorker | undefined;

    if (workerId) {
      managed = this.workers.get(workerId);
      if (!managed || managed.status !== 'idle') return false;
    } else {
      for (const w of this.workers.values()) {
        if (w.status === 'idle') {
          managed = w;
          break;
        }
      }
    }

    if (!managed) return false;

    managed.status = 'busy';
    managed.currentTaskId = task.id;
    managed.currentClientId = task.client_id;
    managed.startedAt = new Date();
    managed.lastProgressAt = new Date();

    managed.worker.postMessage({ type: 'execute', task });

    logger.info({ taskId: task.id, workerId: managed.id, taskType: task.type }, 'Task assigned to worker');
    this.broadcastWorkerStatus();
    return true;
  }

  cancelTask(taskId: string): void {
    for (const managed of this.workers.values()) {
      if (managed.currentTaskId === taskId) {
        managed.worker.postMessage({ type: 'cancel', taskId });
        logger.info({ taskId, workerId: managed.id }, 'Cancel sent to worker');
        return;
      }
    }
  }

  getIdleCount(): number {
    let count = 0;
    for (const w of this.workers.values()) {
      if (w.status === 'idle') count++;
    }
    return count;
  }

  getIdleWorkerId(): string | null {
    for (const w of this.workers.values()) {
      if (w.status === 'idle') return w.id;
    }
    return null;
  }

  getWorkerStatus(): WorkerStatus {
    const workers: WorkerStatus['workers'] = [];
    let idle = 0;
    let busy = 0;

    for (const w of this.workers.values()) {
      workers.push({
        id: w.id,
        status: w.status,
        currentTaskId: w.currentTaskId,
      });
      if (w.status === 'idle') idle++;
      else busy++;
    }

    return { total: this.workers.size, idle, busy, workers };
  }

  private checkHungWorkers(): void {
    if (this.isShuttingDown) return;
    const now = Date.now();

    for (const managed of this.workers.values()) {
      if (managed.status !== 'busy') continue;
      if (!managed.lastProgressAt) continue;

      const elapsed = now - managed.lastProgressAt.getTime();
      if (elapsed > config.WORKER_TIMEOUT_MS) {
        logger.error({
          workerId: managed.id,
          taskId: managed.currentTaskId,
          elapsedMs: elapsed,
        }, 'Hung worker detected, terminating');

        // Terminate the worker — the exit handler will respawn and handle the task failure
        managed.worker.terminate();
      }
    }
  }

  private broadcastWorkerStatus(): void {
    sseService.broadcast({
      event: 'worker_status',
      data: this.getWorkerStatus(),
    });
  }

  private notifyWorkerFree(): void {
    if (this.onWorkerFreeFn) {
      this.onWorkerFreeFn();
    }
  }

  async shutdown(): Promise<void> {
    this.isShuttingDown = true;

    if (this.watchdogInterval) {
      clearInterval(this.watchdogInterval);
    }

    const busyWorkers = [...this.workers.values()].filter((w) => w.status === 'busy');

    if (busyWorkers.length > 0) {
      logger.info({ count: busyWorkers.length }, 'Waiting for busy workers to finish');

      await Promise.race([
        Promise.all(
          busyWorkers.map(
            (w) =>
              new Promise<void>((resolve) => {
                w.worker.on('message', (msg: WorkerOutboundMessage) => {
                  if (msg.type === 'completed' || msg.type === 'failed' || msg.type === 'cancelled') {
                    resolve();
                  }
                });
              })
          )
        ),
        new Promise<void>((resolve) => setTimeout(resolve, 30000)),
      ]);
    }

    // Terminate all workers
    const terminations = [...this.workers.values()].map((w) => w.worker.terminate());
    await Promise.all(terminations);
    this.workers.clear();

    logger.info('All workers terminated');
  }
}

export const workerManager = new WorkerManager();
