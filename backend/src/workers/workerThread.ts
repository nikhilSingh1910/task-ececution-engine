import { parentPort } from 'worker_threads';
import { taskHandlers, CancellationError } from './taskHandlers';
import { WorkerInboundMessage, WorkerOutboundMessage } from '../types';

if (!parentPort) {
  throw new Error('This file must be run as a worker thread');
}

const cancelledTasks = new Set<string>();

parentPort.on('message', async (msg: WorkerInboundMessage) => {
  if (msg.type === 'cancel') {
    cancelledTasks.add(msg.taskId);
    return;
  }

  if (msg.type !== 'execute') return;

  const { task } = msg;
  const handler = taskHandlers[task.type];

  if (!handler) {
    const response: WorkerOutboundMessage = {
      type: 'failed',
      taskId: task.id,
      error: `Unknown task type: ${task.type}`,
    };
    parentPort!.postMessage(response);
    return;
  }

  try {
    const reportProgress = (progress: number) => {
      const response: WorkerOutboundMessage = {
        type: 'progress',
        taskId: task.id,
        progress,
      };
      parentPort!.postMessage(response);
    };

    const isCancelled = () => cancelledTasks.has(task.id);

    const result = await handler(task.payload, reportProgress, isCancelled);

    // Check if cancelled during execution
    if (cancelledTasks.has(task.id)) {
      cancelledTasks.delete(task.id);
      const response: WorkerOutboundMessage = {
        type: 'cancelled',
        taskId: task.id,
      };
      parentPort!.postMessage(response);
      return;
    }

    const response: WorkerOutboundMessage = {
      type: 'completed',
      taskId: task.id,
      result,
    };
    parentPort!.postMessage(response);
  } catch (err: any) {
    cancelledTasks.delete(task.id);

    if (err instanceof CancellationError) {
      const response: WorkerOutboundMessage = {
        type: 'cancelled',
        taskId: task.id,
      };
      parentPort!.postMessage(response);
      return;
    }

    const response: WorkerOutboundMessage = {
      type: 'failed',
      taskId: task.id,
      error: err.message || 'Unknown error',
    };
    parentPort!.postMessage(response);
  }
});
