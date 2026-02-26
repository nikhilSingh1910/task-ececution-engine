import { v4 as uuidv4 } from 'uuid';
import { getPool } from '../db/connection';
import { Task, TaskSubmitRequest, TaskQueryParams, PaginatedResponse, DeadLetterEntry, TASK_TYPES } from '../types';
import { logger } from '../logger';

class TaskService {
  async submit(request: TaskSubmitRequest, clientId: string): Promise<Task> {
    const pool = getPool();
    const id = uuidv4();
    const priority = request.priority ?? 3;

    if (!TASK_TYPES.includes(request.type)) {
      const err: any = new Error(`Invalid task type: ${request.type}. Must be one of: ${TASK_TYPES.join(', ')}`);
      err.status = 400;
      throw err;
    }

    if (priority < 1 || priority > 5) {
      const err: any = new Error('Priority must be between 1 and 5');
      err.status = 400;
      throw err;
    }

    if (!request.payload || typeof request.payload !== 'object') {
      const err: any = new Error('Payload must be a JSON object');
      err.status = 400;
      throw err;
    }

    await pool.query(
      `INSERT INTO tasks (id, type, status, priority, payload, client_id) VALUES (?, ?, 'pending', ?, ?, ?)`,
      [id, request.type, priority, JSON.stringify(request.payload), clientId]
    );

    const task = await this.getById(id);
    logger.info({ taskId: id, type: request.type, priority, clientId }, 'Task submitted');
    return task!;
  }

  async getById(id: string): Promise<Task | null> {
    const pool = getPool();
    const [rows] = await pool.query('SELECT * FROM tasks WHERE id = ?', [id]) as any;
    if (rows.length === 0) return null;
    return this.mapRow(rows[0]);
  }

  async query(params: TaskQueryParams): Promise<PaginatedResponse<Task>> {
    const pool = getPool();
    const page = Math.max(1, params.page || 1);
    const limit = Math.min(100, Math.max(1, params.limit || 20));
    const offset = (page - 1) * limit;
    const ALLOWED_SORT_COLUMNS: Record<string, string> = {
      created_at: 'created_at',
      priority: 'priority',
      status: 'status',
      type: 'type',
      updated_at: 'updated_at',
      started_at: 'started_at',
      completed_at: 'completed_at',
    };
    const sortBy = ALLOWED_SORT_COLUMNS[params.sort_by || 'created_at'] || 'created_at';
    const sortOrder = params.sort_order === 'asc' ? 'ASC' : 'DESC';

    const conditions: string[] = [];
    const values: any[] = [];

    if (params.status) {
      conditions.push('status = ?');
      values.push(params.status);
    }
    if (params.priority) {
      conditions.push('priority = ?');
      values.push(params.priority);
    }
    if (params.type) {
      conditions.push('type = ?');
      values.push(params.type);
    }
    if (params.client_id) {
      conditions.push('client_id = ?');
      values.push(params.client_id);
    }
    if (params.from_date) {
      conditions.push('created_at >= ?');
      values.push(params.from_date);
    }
    if (params.to_date) {
      conditions.push('created_at <= ?');
      values.push(params.to_date);
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const [countRows] = await pool.query(
      `SELECT COUNT(*) as total FROM tasks ${where}`,
      values
    ) as any;
    const total = countRows[0].total;

    const [rows] = await pool.query(
      `SELECT * FROM tasks ${where} ORDER BY ${sortBy} ${sortOrder} LIMIT ? OFFSET ?`,
      [...values, limit, offset]
    ) as any;

    return {
      data: rows.map((r: any) => this.mapRow(r)),
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.ceil(total / limit),
      },
    };
  }

  async cancel(id: string): Promise<Task> {
    const pool = getPool();
    const task = await this.getById(id);
    if (!task) {
      const err: any = new Error('Task not found');
      err.status = 404;
      throw err;
    }

    if (task.status !== 'pending' && task.status !== 'running') {
      const err: any = new Error(`Cannot cancel task with status: ${task.status}`);
      err.status = 400;
      throw err;
    }

    await pool.query(
      `UPDATE tasks SET status = 'cancelled', completed_at = NOW(3) WHERE id = ?`,
      [id]
    );

    logger.info({ taskId: id }, 'Task cancelled');
    return (await this.getById(id))!;
  }

  async updateProgress(id: string, progress: number): Promise<void> {
    const pool = getPool();
    await pool.query('UPDATE tasks SET progress = ? WHERE id = ?', [progress, id]);
  }

  async completeTask(id: string, result: Record<string, any>): Promise<void> {
    const pool = getPool();
    await pool.query(
      `UPDATE tasks SET status = 'completed', progress = 100, result = ?, completed_at = NOW(3), worker_id = NULL WHERE id = ?`,
      [JSON.stringify(result), id]
    );
    logger.info({ taskId: id }, 'Task completed');
  }

  async failTask(id: string, error: string): Promise<void> {
    const pool = getPool();
    await pool.query(
      `UPDATE tasks SET status = 'failed', error_message = ?, completed_at = NOW(3), worker_id = NULL WHERE id = ?`,
      [error, id]
    );
  }

  async retryTask(id: string): Promise<Task> {
    const pool = getPool();
    const task = await this.getById(id);
    if (!task) {
      const err: any = new Error('Task not found');
      err.status = 404;
      throw err;
    }

    await pool.query(
      `UPDATE tasks SET status = 'pending', progress = 0, retry_count = retry_count + 1, worker_id = NULL, error_message = NULL, started_at = NULL, completed_at = NULL WHERE id = ?`,
      [id]
    );

    logger.info({ taskId: id, retryCount: task.retry_count + 1 }, 'Task retrying');
    return (await this.getById(id))!;
  }

  /**
   * Requeue a task that was dequeued but couldn't be assigned to a worker.
   * Unlike retryTask(), this does NOT increment retry_count because
   * the task didn't actually fail — it just couldn't be dispatched.
   */
  async requeueTask(id: string): Promise<void> {
    const pool = getPool();
    await pool.query(
      `UPDATE tasks SET status = 'pending', progress = 0, worker_id = NULL, started_at = NULL, completed_at = NULL WHERE id = ?`,
      [id]
    );
    logger.info({ taskId: id }, 'Task requeued (assignment failed)');
  }

  async deadLetterTask(id: string, error: string): Promise<void> {
    const pool = getPool();
    const task = await this.getById(id);
    if (!task) return;

    const dlqId = uuidv4();

    // Build retry history
    const retryHistory = [];
    for (let i = 0; i <= task.retry_count; i++) {
      retryHistory.push({
        attempt: i + 1,
        error: i === task.retry_count ? error : 'Previous attempt failed',
        timestamp: new Date().toISOString(),
      });
    }

    await pool.query(
      `INSERT INTO dead_letter_queue (id, task_id, type, payload, client_id, error_message, retry_history, original_priority, original_created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [dlqId, id, task.type, JSON.stringify(task.payload), task.client_id, error,
       JSON.stringify(retryHistory), task.priority, task.created_at]
    );

    await pool.query(
      `UPDATE tasks SET status = 'dead_lettered', error_message = ?, completed_at = NOW(3), worker_id = NULL WHERE id = ?`,
      [error, id]
    );

    logger.error({ taskId: id, error }, 'Task moved to dead letter queue');
  }

  async retryDeadLetteredTask(taskId: string): Promise<Task> {
    const pool = getPool();

    const task = await this.getById(taskId);
    if (!task) {
      const err: any = new Error('Task not found');
      err.status = 404;
      throw err;
    }

    if (task.status !== 'dead_lettered') {
      const err: any = new Error('Task is not dead-lettered');
      err.status = 400;
      throw err;
    }

    // Reset the task to pending with retry count reset
    await pool.query(
      `UPDATE tasks SET status = 'pending', progress = 0, retry_count = 0, worker_id = NULL, error_message = NULL, started_at = NULL, completed_at = NULL WHERE id = ?`,
      [taskId]
    );

    // Remove from DLQ
    await pool.query('DELETE FROM dead_letter_queue WHERE task_id = ?', [taskId]);

    logger.info({ taskId }, 'Dead-lettered task retried');
    return (await this.getById(taskId))!;
  }

  async getDeadLetterQueue(clientId?: string): Promise<DeadLetterEntry[]> {
    const pool = getPool();
    const where = clientId ? 'WHERE client_id = ?' : '';
    const params = clientId ? [clientId] : [];
    const [rows] = await pool.query(`SELECT * FROM dead_letter_queue ${where} ORDER BY dead_lettered_at DESC`, params) as any;
    return rows.map((r: any) => ({
      ...r,
      retry_history: typeof r.retry_history === 'string' ? JSON.parse(r.retry_history) : r.retry_history,
      payload: typeof r.payload === 'string' ? JSON.parse(r.payload) : r.payload,
    }));
  }

  // Dequeue next pending task for a specific client (with SELECT FOR UPDATE SKIP LOCKED)
  async dequeueForClient(clientId: string, workerId: string): Promise<Task | null> {
    const pool = getPool();
    const connection = await pool.getConnection();

    try {
      await connection.beginTransaction();

      const [rows] = await connection.query(
        `SELECT id FROM tasks WHERE status = 'pending' AND client_id = ?
         ORDER BY priority DESC, created_at ASC LIMIT 1 FOR UPDATE SKIP LOCKED`,
        [clientId]
      ) as any;

      if (rows.length === 0) {
        await connection.rollback();
        return null;
      }

      const taskId = rows[0].id;

      await connection.query(
        `UPDATE tasks SET status = 'running', started_at = NOW(3), worker_id = ? WHERE id = ?`,
        [workerId, taskId]
      );

      await connection.commit();
      return this.getById(taskId);
    } catch (err) {
      await connection.rollback();
      throw err;
    } finally {
      connection.release();
    }
  }

  // Get distinct clients with pending tasks
  async getClientsWithPendingTasks(): Promise<string[]> {
    const pool = getPool();
    const [rows] = await pool.query(
      `SELECT DISTINCT client_id FROM tasks WHERE status = 'pending'`
    ) as any;
    return rows.map((r: any) => r.client_id);
  }

  // Get recent tasks for SSE snapshot
  async getRecentTasks(limit: number = 50, clientId?: string): Promise<Task[]> {
    const pool = getPool();
    if (clientId) {
      const [rows] = await pool.query(
        `SELECT * FROM tasks WHERE client_id = ? ORDER BY updated_at DESC LIMIT ?`,
        [clientId, limit]
      ) as any;
      return rows.map((r: any) => this.mapRow(r));
    }
    const [rows] = await pool.query(
      `SELECT * FROM tasks ORDER BY updated_at DESC LIMIT ?`,
      [limit]
    ) as any;
    return rows.map((r: any) => this.mapRow(r));
  }

  private mapRow(row: any): Task {
    return {
      ...row,
      payload: typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload,
      result: row.result ? (typeof row.result === 'string' ? JSON.parse(row.result) : row.result) : null,
    };
  }
}

export const taskService = new TaskService();
