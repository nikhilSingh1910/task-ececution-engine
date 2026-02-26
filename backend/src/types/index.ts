export type TaskStatus = 'pending' | 'running' | 'completed' | 'failed' | 'cancelled' | 'dead_lettered';
export type TaskType = 'data_processing' | 'report_generation' | 'email_send' | 'image_resize' | 'cleanup';

export const TASK_TYPES: TaskType[] = ['data_processing', 'report_generation', 'email_send', 'image_resize', 'cleanup'];
export const TASK_STATUSES: TaskStatus[] = ['pending', 'running', 'completed', 'failed', 'cancelled', 'dead_lettered'];

export interface Task {
  id: string;
  type: TaskType;
  status: TaskStatus;
  priority: number;
  payload: Record<string, any>;
  result: Record<string, any> | null;
  progress: number;
  client_id: string;
  retry_count: number;
  max_retries: number;
  worker_id: string | null;
  error_message: string | null;
  created_at: Date;
  started_at: Date | null;
  completed_at: Date | null;
  updated_at: Date;
}

export interface TaskSubmitRequest {
  type: TaskType;
  priority?: number;
  payload: Record<string, any>;
}

export interface TaskQueryParams {
  status?: TaskStatus;
  priority?: number;
  type?: TaskType;
  client_id?: string;
  from_date?: string;
  to_date?: string;
  page?: number;
  limit?: number;
  sort_by?: 'created_at' | 'priority' | 'updated_at';
  sort_order?: 'asc' | 'desc';
}

export interface PaginatedResponse<T> {
  data: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    total_pages: number;
  };
}

export interface DeadLetterEntry {
  id: string;
  task_id: string;
  type: TaskType;
  payload: Record<string, any>;
  client_id: string;
  error_message: string | null;
  retry_history: Array<{ attempt: number; error: string; timestamp: string }>;
  original_priority: number;
  original_created_at: Date;
  dead_lettered_at: Date;
}

// Messages between main thread and worker threads
export interface WorkerExecuteMessage {
  type: 'execute';
  task: Task;
}

export interface WorkerCancelMessage {
  type: 'cancel';
  taskId: string;
}

export type WorkerInboundMessage = WorkerExecuteMessage | WorkerCancelMessage;

export interface WorkerProgressResponse {
  type: 'progress';
  taskId: string;
  progress: number;
}

export interface WorkerCompletedResponse {
  type: 'completed';
  taskId: string;
  result: Record<string, any>;
}

export interface WorkerFailedResponse {
  type: 'failed';
  taskId: string;
  error: string;
}

export interface WorkerCancelledResponse {
  type: 'cancelled';
  taskId: string;
}

export type WorkerOutboundMessage =
  | WorkerProgressResponse
  | WorkerCompletedResponse
  | WorkerFailedResponse
  | WorkerCancelledResponse;

export interface SSEEvent {
  event: string;
  data: any;
  clientId?: string;
}

export interface WorkerStatus {
  total: number;
  idle: number;
  busy: number;
  workers: Array<{
    id: string;
    status: 'idle' | 'busy';
    currentTaskId: string | null;
  }>;
}
