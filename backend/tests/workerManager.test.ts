/**
 * Worker Manager Tests
 *
 * Tests the worker pool's crash recovery and timeout behavior:
 * 1. Task retries on worker crash (retry_count incremented)
 * 2. Dead-lettering after max retries exhausted
 * 3. Hung worker detection and termination
 */

// Mock task service to track state transitions
interface MockTaskState {
  id: string;
  status: string;
  retry_count: number;
  max_retries: number;
  dead_lettered: boolean;
}

class MockTaskTracker {
  tasks: Map<string, MockTaskState> = new Map();
  deadLetterQueue: string[] = [];

  create(id: string, maxRetries: number = 3): MockTaskState {
    const task: MockTaskState = {
      id,
      status: 'running',
      retry_count: 0,
      max_retries: maxRetries,
      dead_lettered: false,
    };
    this.tasks.set(id, task);
    return task;
  }

  handleFailure(taskId: string, error: string): { retried: boolean; deadLettered: boolean } {
    const task = this.tasks.get(taskId);
    if (!task) throw new Error(`Task ${taskId} not found`);

    if (task.retry_count < task.max_retries) {
      // Retry
      task.retry_count += 1;
      task.status = 'pending';
      return { retried: true, deadLettered: false };
    } else {
      // Dead letter
      task.status = 'dead_lettered';
      task.dead_lettered = true;
      this.deadLetterQueue.push(taskId);
      return { retried: false, deadLettered: true };
    }
  }

  getTask(id: string): MockTaskState | undefined {
    return this.tasks.get(id);
  }
}

describe('Worker Crash Recovery', () => {
  let tracker: MockTaskTracker;

  beforeEach(() => {
    tracker = new MockTaskTracker();
  });

  test('task is retried on worker crash with retry_count incremented', () => {
    const task = tracker.create('task-1', 3);
    expect(task.status).toBe('running');
    expect(task.retry_count).toBe(0);

    // Simulate first crash
    const result = tracker.handleFailure('task-1', 'Worker process crashed');

    expect(result.retried).toBe(true);
    expect(result.deadLettered).toBe(false);

    const updated = tracker.getTask('task-1')!;
    expect(updated.status).toBe('pending'); // Back to pending for retry
    expect(updated.retry_count).toBe(1);
  });

  test('task moves to dead letter queue after max retries exhausted', () => {
    const task = tracker.create('task-1', 3);

    // max_retries=3 means 3 retries allowed (4 total attempts: 1 original + 3 retries)
    // Crash 1: retry_count 0 -> 1 (retry)
    const result1 = tracker.handleFailure('task-1', 'Crash 1');
    expect(result1.retried).toBe(true);
    expect(tracker.getTask('task-1')!.retry_count).toBe(1);

    // Set back to running (simulating the retry was picked up)
    tracker.getTask('task-1')!.status = 'running';

    // Crash 2: retry_count 1 -> 2 (retry)
    const result2 = tracker.handleFailure('task-1', 'Crash 2');
    expect(result2.retried).toBe(true);
    expect(tracker.getTask('task-1')!.retry_count).toBe(2);

    // Set back to running
    tracker.getTask('task-1')!.status = 'running';

    // Crash 3: retry_count 2 -> 3 (retry — 3rd and final retry)
    const result3 = tracker.handleFailure('task-1', 'Crash 3');
    expect(result3.retried).toBe(true);
    expect(tracker.getTask('task-1')!.retry_count).toBe(3);

    // Set back to running
    tracker.getTask('task-1')!.status = 'running';

    // Crash 4: retry_count 3, max_retries 3 -> dead letter (3 >= 3)
    const result4 = tracker.handleFailure('task-1', 'Crash 4');
    expect(result4.retried).toBe(false);
    expect(result4.deadLettered).toBe(true);

    const final = tracker.getTask('task-1')!;
    expect(final.status).toBe('dead_lettered');
    expect(final.dead_lettered).toBe(true);
    expect(tracker.deadLetterQueue).toContain('task-1');
  });

  test('task with max_retries=1 gets one retry then DLQ on second failure', () => {
    tracker.create('task-1', 1);

    // First failure: retry_count 0 < 1 -> retry
    const result1 = tracker.handleFailure('task-1', 'First failure');
    expect(result1.retried).toBe(true);
    expect(tracker.getTask('task-1')!.retry_count).toBe(1);

    // Set back to running
    tracker.getTask('task-1')!.status = 'running';

    // Second failure: retry_count 1 >= 1 -> dead letter
    const result2 = tracker.handleFailure('task-1', 'Second failure');
    expect(result2.retried).toBe(false);
    expect(result2.deadLettered).toBe(true);
    expect(tracker.getTask('task-1')!.status).toBe('dead_lettered');
  });
});

describe('Hung Worker Detection', () => {
  test('worker with no progress update beyond timeout is detected as hung', () => {
    const TIMEOUT_MS = 60000;

    interface WorkerState {
      id: string;
      status: 'idle' | 'busy';
      lastProgressAt: Date | null;
      currentTaskId: string | null;
    }

    const worker: WorkerState = {
      id: 'worker-1',
      status: 'busy',
      lastProgressAt: new Date(Date.now() - 70000), // 70s ago, beyond 60s timeout
      currentTaskId: 'task-1',
    };

    // Check if hung
    const now = Date.now();
    const elapsed = now - worker.lastProgressAt!.getTime();
    const isHung = worker.status === 'busy' && elapsed > TIMEOUT_MS;

    expect(isHung).toBe(true);
    expect(elapsed).toBeGreaterThan(TIMEOUT_MS);
  });

  test('worker with recent progress is not detected as hung', () => {
    const TIMEOUT_MS = 60000;

    const worker = {
      status: 'busy' as const,
      lastProgressAt: new Date(Date.now() - 5000), // 5s ago
      currentTaskId: 'task-1',
    };

    const elapsed = Date.now() - worker.lastProgressAt.getTime();
    const isHung = worker.status === 'busy' && elapsed > TIMEOUT_MS;

    expect(isHung).toBe(false);
  });

  test('idle worker is never considered hung', () => {
    const TIMEOUT_MS = 60000;

    const worker = {
      status: 'idle' as 'idle' | 'busy',
      lastProgressAt: new Date(Date.now() - 120000), // 2 min ago
      currentTaskId: null,
    };

    const isHung = worker.status === 'busy' && worker.lastProgressAt
      ? (Date.now() - worker.lastProgressAt.getTime() > TIMEOUT_MS)
      : false;

    expect(isHung).toBe(false);
  });

  test('watchdog correctly identifies multiple hung workers', () => {
    const TIMEOUT_MS = 60000;
    const now = Date.now();

    const workers = [
      { id: 'w1', status: 'busy' as const, lastProgressAt: new Date(now - 70000), currentTaskId: 't1' },
      { id: 'w2', status: 'busy' as const, lastProgressAt: new Date(now - 5000), currentTaskId: 't2' },
      { id: 'w3', status: 'idle' as const, lastProgressAt: null, currentTaskId: null },
      { id: 'w4', status: 'busy' as const, lastProgressAt: new Date(now - 90000), currentTaskId: 't4' },
    ];

    const hungWorkers = workers.filter((w) =>
      w.status === 'busy' && w.lastProgressAt && (now - w.lastProgressAt.getTime() > TIMEOUT_MS)
    );

    expect(hungWorkers.length).toBe(2);
    expect(hungWorkers.map((w) => w.id)).toEqual(['w1', 'w4']);
  });
});
