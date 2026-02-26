import { taskService } from './taskService';
import { workerManager } from '../workers/workerManager';
import { config } from '../config';
import { logger } from '../logger';

/**
 * Deficit Round Robin (DRR) Fair Scheduler
 *
 * Ensures no single client monopolizes the worker pool.
 * Each client gets a quantum of 1 per round, meaning they can dispatch
 * exactly 1 task per round before the scheduler moves to the next client.
 *
 * This prevents client starvation: if Client A has 100 tasks and Client B
 * has 2, they each get 1 task dispatched per round. Client B's tasks
 * complete without waiting behind Client A's entire queue.
 */

interface ClientQueue {
  clientId: string;
  deficit: number;
  quantum: number;
}

class SchedulerService {
  private clientQueues: Map<string, ClientQueue> = new Map();
  private activeClients: string[] = [];
  private currentIndex: number = 0;
  private intervalHandle: NodeJS.Timeout | null = null;
  private isRunning: boolean = false;
  private immediateScheduleTimer: NodeJS.Timeout | null = null;
  private isScheduling: boolean = false;

  start(): void {
    if (this.isRunning) return;
    this.isRunning = true;

    // Register callback for when workers become free
    workerManager.setOnWorkerFree(() => this.onWorkerFree());

    // Main scheduling loop
    this.intervalHandle = setInterval(() => this.scheduleTick(), config.SCHEDULER_INTERVAL_MS);

    logger.info({ intervalMs: config.SCHEDULER_INTERVAL_MS }, 'Scheduler started');
  }

  stop(): void {
    this.isRunning = false;

    if (this.intervalHandle) {
      clearInterval(this.intervalHandle);
      this.intervalHandle = null;
    }

    if (this.immediateScheduleTimer) {
      clearTimeout(this.immediateScheduleTimer);
      this.immediateScheduleTimer = null;
    }

    logger.info('Scheduler stopped');
  }

  private onWorkerFree(): void {
    // Debounced immediate scheduling when a worker finishes
    if (this.immediateScheduleTimer) return;
    this.immediateScheduleTimer = setTimeout(() => {
      this.immediateScheduleTimer = null;
      if (this.isRunning) {
        this.scheduleTick();
      }
    }, 50);
  }

  private async scheduleTick(): Promise<void> {
    if (this.isScheduling) return;
    this.isScheduling = true;
    try {
      const idleCount = workerManager.getIdleCount();
      if (idleCount === 0) return;

      // Refresh active client list
      const clients = await taskService.getClientsWithPendingTasks();
      if (clients.length === 0) return;

      this.activeClients = clients;

      // Add new clients to the deficit map
      for (const clientId of clients) {
        if (!this.clientQueues.has(clientId)) {
          this.clientQueues.set(clientId, { clientId, deficit: 0, quantum: 1 });
        }
      }

      // Remove clients that no longer have pending tasks
      for (const [clientId] of this.clientQueues) {
        if (!clients.includes(clientId)) {
          this.clientQueues.delete(clientId);
        }
      }

      if (this.activeClients.length === 0) return;

      // Ensure currentIndex is within bounds
      if (this.currentIndex >= this.activeClients.length) {
        this.currentIndex = 0;
      }

      // DRR scheduling loop
      let assigned = 0;
      let emptyRounds = 0;
      const maxEmptyRounds = this.activeClients.length;

      while (assigned < idleCount && emptyRounds < maxEmptyRounds) {
        const clientId = this.activeClients[this.currentIndex];
        const queue = this.clientQueues.get(clientId);

        if (!queue) {
          this.currentIndex = (this.currentIndex + 1) % this.activeClients.length;
          emptyRounds++;
          continue;
        }

        // Add quantum to deficit
        queue.deficit += queue.quantum;

        if (queue.deficit >= 1) {
          // Try to dequeue this client's highest-priority pending task
          const workerId = workerManager.getIdleWorkerId();
          if (!workerId) break; // No idle workers available

          const task = await taskService.dequeueForClient(clientId, workerId);

          if (task) {
            queue.deficit -= 1;
            const success = workerManager.assignTask(task, workerId);
            if (success) {
              assigned++;
              emptyRounds = 0;
            } else {
              // Worker was no longer idle — requeue the task without incrementing retry_count
              taskService.requeueTask(task.id).catch(err => {
                logger.error({ taskId: task.id, err }, 'Failed to requeue orphaned task');
              });
            }
          } else {
            // Client has no pending tasks; skip
            queue.deficit = 0; // Reset deficit for empty client
            emptyRounds++;
          }
        }

        // Advance round-robin pointer
        this.currentIndex = (this.currentIndex + 1) % this.activeClients.length;
      }

      if (assigned > 0) {
        logger.debug({ assigned, idleCount }, 'Scheduler tick completed');
      }
    } catch (err) {
      logger.error({ err }, 'Scheduler tick error');
    } finally {
      this.isScheduling = false;
    }
  }
}

export const schedulerService = new SchedulerService();
