/**
 * Scheduler Fairness Tests
 *
 * Tests the Deficit Round Robin (DRR) scheduler to ensure:
 * 1. Fair alternation between clients
 * 2. No client starvation when another floods the queue
 * 3. Priority ordering within a single client's queue
 */

// We test the scheduling logic in isolation by mocking DB and worker manager

interface MockTask {
  id: string;
  type: string;
  priority: number;
  client_id: string;
  status: string;
}

interface ClientQueue {
  clientId: string;
  deficit: number;
  quantum: number;
}

/**
 * Standalone DRR scheduler implementation for testing.
 * Mirrors the production schedulerService logic without DB/worker dependencies.
 */
class TestDRRScheduler {
  private clientQueues: Map<string, ClientQueue> = new Map();
  private activeClients: string[] = [];
  private currentIndex: number = 0;
  private pendingTasks: Map<string, MockTask[]> = new Map(); // client_id -> tasks (sorted by priority desc)
  public dispatched: Array<{ clientId: string; taskId: string }> = [];

  addTasks(tasks: MockTask[]): void {
    for (const task of tasks) {
      if (!this.pendingTasks.has(task.client_id)) {
        this.pendingTasks.set(task.client_id, []);
      }
      this.pendingTasks.get(task.client_id)!.push(task);
    }

    // Sort each client's queue by priority DESC (5 = highest), then by insertion order
    for (const [, queue] of this.pendingTasks) {
      queue.sort((a, b) => b.priority - a.priority);
    }

    this.refreshActiveClients();
  }

  private refreshActiveClients(): void {
    this.activeClients = [];
    for (const [clientId, tasks] of this.pendingTasks) {
      if (tasks.length > 0) {
        this.activeClients.push(clientId);
        if (!this.clientQueues.has(clientId)) {
          this.clientQueues.set(clientId, { clientId, deficit: 0, quantum: 1 });
        }
      }
    }

    // Remove stale clients
    for (const [clientId] of this.clientQueues) {
      if (!this.activeClients.includes(clientId)) {
        this.clientQueues.delete(clientId);
      }
    }
  }

  /**
   * Run one scheduling tick, dispatching up to `idleWorkers` tasks.
   */
  tick(idleWorkers: number): number {
    this.refreshActiveClients();
    if (this.activeClients.length === 0) return 0;
    if (this.currentIndex >= this.activeClients.length) {
      this.currentIndex = 0;
    }

    let assigned = 0;
    let emptyRounds = 0;

    while (assigned < idleWorkers && emptyRounds < this.activeClients.length) {
      const clientId = this.activeClients[this.currentIndex];
      const queue = this.clientQueues.get(clientId);

      if (!queue) {
        this.currentIndex = (this.currentIndex + 1) % this.activeClients.length;
        emptyRounds++;
        continue;
      }

      queue.deficit += queue.quantum;

      if (queue.deficit >= 1) {
        const clientTasks = this.pendingTasks.get(clientId);
        if (clientTasks && clientTasks.length > 0) {
          const task = clientTasks.shift()!;
          queue.deficit -= 1;
          this.dispatched.push({ clientId, taskId: task.id });
          assigned++;
          emptyRounds = 0;
        } else {
          queue.deficit = 0;
          emptyRounds++;
        }
      }

      this.currentIndex = (this.currentIndex + 1) % this.activeClients.length;

      // Refresh in case a client ran out of tasks
      this.refreshActiveClients();
      if (this.activeClients.length === 0) break;
      if (this.currentIndex >= this.activeClients.length) {
        this.currentIndex = 0;
      }
    }

    return assigned;
  }
}

describe('DRR Fair Scheduler', () => {
  let scheduler: TestDRRScheduler;

  beforeEach(() => {
    scheduler = new TestDRRScheduler();
  });

  test('alternates between two clients with equal tasks', () => {
    const tasks: MockTask[] = [];
    for (let i = 0; i < 4; i++) {
      tasks.push({ id: `a-${i}`, type: 'data_processing', priority: 3, client_id: 'client-A', status: 'pending' });
      tasks.push({ id: `b-${i}`, type: 'data_processing', priority: 3, client_id: 'client-B', status: 'pending' });
    }

    scheduler.addTasks(tasks);

    // Dispatch 4 tasks with 4 idle workers
    scheduler.tick(4);

    const dispatched = scheduler.dispatched;
    expect(dispatched.length).toBe(4);

    // Verify alternation: should be A, B, A, B (or B, A, B, A)
    const firstClient = dispatched[0].clientId;
    const secondClient = dispatched[1].clientId;
    expect(firstClient).not.toBe(secondClient); // Must alternate

    // Each client should get exactly 2 tasks
    const clientACounts = dispatched.filter((d) => d.clientId === 'client-A').length;
    const clientBCounts = dispatched.filter((d) => d.clientId === 'client-B').length;
    expect(clientACounts).toBe(2);
    expect(clientBCounts).toBe(2);
  });

  test('prevents starvation: client B with 2 tasks is not blocked by client A with 50 tasks', () => {
    const tasks: MockTask[] = [];

    // Client A floods the queue with 50 tasks
    for (let i = 0; i < 50; i++) {
      tasks.push({ id: `a-${i}`, type: 'data_processing', priority: 3, client_id: 'client-A', status: 'pending' });
    }

    // Client B has just 2 tasks
    tasks.push({ id: 'b-0', type: 'data_processing', priority: 3, client_id: 'client-B', status: 'pending' });
    tasks.push({ id: 'b-1', type: 'data_processing', priority: 3, client_id: 'client-B', status: 'pending' });

    scheduler.addTasks(tasks);

    // Run 4 scheduling ticks with 1 idle worker each
    for (let i = 0; i < 4; i++) {
      scheduler.tick(1);
    }

    // Client B's tasks should be dispatched within the first 4 rounds
    const dispatched = scheduler.dispatched;
    expect(dispatched.length).toBe(4);

    const clientBDispatched = dispatched.filter((d) => d.clientId === 'client-B');
    expect(clientBDispatched.length).toBe(2); // Both of B's tasks dispatched

    // Client A should also have gotten 2 tasks (fair split)
    const clientADispatched = dispatched.filter((d) => d.clientId === 'client-A');
    expect(clientADispatched.length).toBe(2);
  });

  test('respects priority ordering within a single client queue', () => {
    const tasks: MockTask[] = [
      { id: 'p1', type: 'data_processing', priority: 1, client_id: 'client-A', status: 'pending' },
      { id: 'p3', type: 'data_processing', priority: 3, client_id: 'client-A', status: 'pending' },
      { id: 'p5', type: 'data_processing', priority: 5, client_id: 'client-A', status: 'pending' },
      { id: 'p2', type: 'data_processing', priority: 2, client_id: 'client-A', status: 'pending' },
      { id: 'p4', type: 'data_processing', priority: 4, client_id: 'client-A', status: 'pending' },
    ];

    scheduler.addTasks(tasks);

    // Dispatch all 5
    for (let i = 0; i < 5; i++) {
      scheduler.tick(1);
    }

    const dispatched = scheduler.dispatched;
    expect(dispatched.length).toBe(5);

    // Should be dispatched in priority order: 5, 4, 3, 2, 1 (highest first)
    expect(dispatched[0].taskId).toBe('p5');
    expect(dispatched[1].taskId).toBe('p4');
    expect(dispatched[2].taskId).toBe('p3');
    expect(dispatched[3].taskId).toBe('p2');
    expect(dispatched[4].taskId).toBe('p1');
  });

  test('handles three clients with uneven task counts fairly', () => {
    const tasks: MockTask[] = [];

    // Client A: 10 tasks, Client B: 3 tasks, Client C: 1 task
    for (let i = 0; i < 10; i++) {
      tasks.push({ id: `a-${i}`, type: 'data_processing', priority: 3, client_id: 'client-A', status: 'pending' });
    }
    for (let i = 0; i < 3; i++) {
      tasks.push({ id: `b-${i}`, type: 'data_processing', priority: 3, client_id: 'client-B', status: 'pending' });
    }
    tasks.push({ id: 'c-0', type: 'data_processing', priority: 3, client_id: 'client-C', status: 'pending' });

    scheduler.addTasks(tasks);

    // Run ticks one at a time to observe ordering
    for (let i = 0; i < 6; i++) {
      scheduler.tick(1);
    }

    const dispatched = scheduler.dispatched;

    // Within first 3 dispatches, each client should get 1 task
    const first3Clients = dispatched.slice(0, 3).map((d) => d.clientId);
    expect(first3Clients).toContain('client-A');
    expect(first3Clients).toContain('client-B');
    expect(first3Clients).toContain('client-C');

    // Client C has only 1 task, so after 6 dispatches:
    // C gets 1, B gets 3, A gets 2 (or similar fair distribution)
    const cCount = dispatched.filter((d) => d.clientId === 'client-C').length;
    expect(cCount).toBe(1); // C only had 1 task
  });

  test('handles client with all high-priority tasks not starving others', () => {
    const tasks: MockTask[] = [];

    // Client A: all priority 5 (highest)
    for (let i = 0; i < 10; i++) {
      tasks.push({ id: `a-${i}`, type: 'data_processing', priority: 5, client_id: 'client-A', status: 'pending' });
    }

    // Client B: all priority 1 (lowest)
    for (let i = 0; i < 5; i++) {
      tasks.push({ id: `b-${i}`, type: 'data_processing', priority: 1, client_id: 'client-B', status: 'pending' });
    }

    scheduler.addTasks(tasks);

    // Dispatch 6 tasks
    for (let i = 0; i < 6; i++) {
      scheduler.tick(1);
    }

    const dispatched = scheduler.dispatched;

    // Despite A having higher priority, fairness means B still gets tasks
    const clientBCount = dispatched.filter((d) => d.clientId === 'client-B').length;
    expect(clientBCount).toBe(3); // B gets half of 6 = 3

    const clientACount = dispatched.filter((d) => d.clientId === 'client-A').length;
    expect(clientACount).toBe(3); // A gets half of 6 = 3
  });
});
