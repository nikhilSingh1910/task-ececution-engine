import { v4 as uuidv4 } from 'uuid';
import { getPool } from './connection';
import { TaskType } from '../types';
import { logger } from '../logger';

const CLIENTS = [
  'client-alpha-key-001',
  'client-beta-key-002',
  'client-gamma-key-003',
  'client-delta-key-004',
  'client-test-key-999',
];

const TASK_TYPES: TaskType[] = ['data_processing', 'report_generation', 'email_send', 'image_resize', 'cleanup'];

function randomInt(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function randomPick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomRecentDate(minutesAgoMin: number, minutesAgoMax: number): Date {
  const now = Date.now();
  const minutesAgo = randomInt(minutesAgoMin, minutesAgoMax);
  return new Date(now - minutesAgo * 60 * 1000);
}

function formatTimestamp(date: Date): string {
  return date.toISOString().slice(0, 23).replace('T', ' ');
}

function makePayload(type: TaskType): Record<string, any> {
  switch (type) {
    case 'data_processing':
      return { record_count: randomInt(100, 10000), source: randomPick(['warehouse_db', 'analytics_db', 'logs_db']) };
    case 'report_generation':
      return { report_type: randomPick(['monthly', 'quarterly', 'annual']), department: randomPick(['sales', 'engineering', 'marketing']) };
    case 'email_send':
      return { recipients: randomInt(1, 100), template: randomPick(['welcome', 'alert', 'digest']), subject: 'Automated notification' };
    case 'image_resize':
      return { width: randomPick([800, 1200, 1920]), height: randomPick([600, 900, 1080]), format: 'webp' };
    case 'cleanup':
      return { target: randomPick(['/tmp', '/var/cache', '/logs']), older_than_days: randomInt(7, 90) };
  }
}

export async function seedDatabase(): Promise<number> {
  const pool = getPool();

  // Clear existing data
  await pool.query('DELETE FROM dead_letter_queue');
  await pool.query('DELETE FROM tasks');

  const tasks: any[] = [];
  const dlqEntries: any[] = [];

  // 15 pending tasks (recent, spread across clients)
  for (let i = 0; i < 15; i++) {
    const type = randomPick(TASK_TYPES);
    tasks.push({
      id: uuidv4(),
      type,
      status: 'pending',
      priority: randomInt(1, 5),
      payload: JSON.stringify(makePayload(type)),
      result: null,
      progress: 0,
      client_id: CLIENTS[i % CLIENTS.length],
      retry_count: 0,
      max_retries: 3,
      worker_id: null,
      error_message: null,
      created_at: formatTimestamp(randomRecentDate(0, 5)),
      started_at: null,
      completed_at: null,
    });
  }

  // 20 completed tasks (with realistic timestamps)
  for (let i = 0; i < 20; i++) {
    const type = randomPick(TASK_TYPES);
    const created = randomRecentDate(30, 120);
    const started = new Date(created.getTime() + randomInt(1000, 15000));
    const completed = new Date(started.getTime() + randomInt(5000, 30000));

    tasks.push({
      id: uuidv4(),
      type,
      status: 'completed',
      priority: randomInt(1, 5),
      payload: JSON.stringify(makePayload(type)),
      result: JSON.stringify({ success: true, duration_ms: completed.getTime() - started.getTime() }),
      progress: 100,
      client_id: randomPick(CLIENTS),
      retry_count: 0,
      max_retries: 3,
      worker_id: null,
      error_message: null,
      created_at: formatTimestamp(created),
      started_at: formatTimestamp(started),
      completed_at: formatTimestamp(completed),
    });
  }

  // 7 failed tasks
  const errors = [
    'Connection timeout',
    'Out of memory',
    'Invalid input format',
    'External API unavailable',
    'Data corruption detected',
    'Permission denied',
    'Resource limit exceeded',
  ];
  for (let i = 0; i < 7; i++) {
    const type = randomPick(TASK_TYPES);
    const created = randomRecentDate(20, 90);
    const started = new Date(created.getTime() + randomInt(1000, 10000));

    tasks.push({
      id: uuidv4(),
      type,
      status: 'failed',
      priority: randomInt(1, 5),
      payload: JSON.stringify(makePayload(type)),
      result: null,
      progress: randomInt(10, 80),
      client_id: randomPick(CLIENTS),
      retry_count: randomInt(1, 2),
      max_retries: 3,
      worker_id: null,
      error_message: errors[i],
      created_at: formatTimestamp(created),
      started_at: formatTimestamp(started),
      completed_at: formatTimestamp(new Date(started.getTime() + randomInt(5000, 25000))),
    });
  }

  // 5 cancelled tasks
  for (let i = 0; i < 5; i++) {
    const type = randomPick(TASK_TYPES);
    const created = randomRecentDate(15, 60);

    tasks.push({
      id: uuidv4(),
      type,
      status: 'cancelled',
      priority: randomInt(1, 5),
      payload: JSON.stringify(makePayload(type)),
      result: null,
      progress: randomInt(0, 50),
      client_id: randomPick(CLIENTS),
      retry_count: 0,
      max_retries: 3,
      worker_id: null,
      error_message: null,
      created_at: formatTimestamp(created),
      started_at: null,
      completed_at: formatTimestamp(new Date(created.getTime() + randomInt(5000, 20000))),
    });
  }

  // 5 dead_lettered tasks
  for (let i = 0; i < 5; i++) {
    const type = randomPick(TASK_TYPES);
    const created = randomRecentDate(60, 180);
    const started = new Date(created.getTime() + randomInt(1000, 10000));
    const taskId = uuidv4();
    const error = randomPick(['Max retries exceeded', 'Persistent connection failure', 'Corrupt data detected']);

    tasks.push({
      id: taskId,
      type,
      status: 'dead_lettered',
      priority: randomInt(1, 5),
      payload: JSON.stringify(makePayload(type)),
      result: null,
      progress: randomInt(0, 60),
      client_id: randomPick(CLIENTS),
      retry_count: 3,
      max_retries: 3,
      worker_id: null,
      error_message: error,
      created_at: formatTimestamp(created),
      started_at: formatTimestamp(started),
      completed_at: formatTimestamp(new Date(started.getTime() + randomInt(30000, 70000))),
    });

    dlqEntries.push({
      id: uuidv4(),
      task_id: taskId,
      type,
      payload: tasks[tasks.length - 1].payload,
      client_id: tasks[tasks.length - 1].client_id,
      error_message: error,
      retry_history: JSON.stringify([
        { attempt: 1, error: 'First attempt failed', timestamp: new Date(started.getTime() + 5000).toISOString() },
        { attempt: 2, error: 'Second attempt failed', timestamp: new Date(started.getTime() + 35000).toISOString() },
        { attempt: 3, error: error, timestamp: new Date(started.getTime() + 65000).toISOString() },
      ]),
      original_priority: tasks[tasks.length - 1].priority,
      original_created_at: tasks[tasks.length - 1].created_at,
    });
  }

  // 8 additional pending tasks to demonstrate load
  for (let i = 0; i < 8; i++) {
    const type = randomPick(TASK_TYPES);
    tasks.push({
      id: uuidv4(),
      type,
      status: 'pending',
      priority: randomInt(1, 5),
      payload: JSON.stringify(makePayload(type)),
      result: null,
      progress: 0,
      client_id: randomPick(CLIENTS),
      retry_count: 0,
      max_retries: 3,
      worker_id: null,
      error_message: null,
      created_at: formatTimestamp(randomRecentDate(0, 10)),
      started_at: null,
      completed_at: null,
    });
  }

  // Batch insert tasks
  const taskValues = tasks.map((t) => [
    t.id, t.type, t.status, t.priority, t.payload, t.result,
    t.progress, t.client_id, t.retry_count, t.max_retries,
    t.worker_id, t.error_message, t.created_at, t.started_at, t.completed_at,
  ]);

  await pool.query(
    `INSERT INTO tasks (id, type, status, priority, payload, result, progress, client_id, retry_count, max_retries, worker_id, error_message, created_at, started_at, completed_at)
     VALUES ?`,
    [taskValues]
  );

  // Insert DLQ entries
  if (dlqEntries.length > 0) {
    const dlqValues = dlqEntries.map((d) => [
      d.id, d.task_id, d.type, d.payload, d.client_id,
      d.error_message, d.retry_history, d.original_priority, d.original_created_at,
    ]);

    await pool.query(
      `INSERT INTO dead_letter_queue (id, task_id, type, payload, client_id, error_message, retry_history, original_priority, original_created_at)
       VALUES ?`,
      [dlqValues]
    );
  }

  logger.info({ taskCount: tasks.length, dlqCount: dlqEntries.length }, 'Database seeded');
  return tasks.length;
}

// Allow running directly
if (require.main === module) {
  const { initialize } = require('./connection');
  const { runMigrations } = require('./connection');

  (async () => {
    await initialize();
    await runMigrations();
    const count = await seedDatabase();
    logger.info({ count }, 'Seed complete');
    process.exit(0);
  })().catch((err) => {
    logger.error({ err }, 'Seed failed');
    process.exit(1);
  });
}
