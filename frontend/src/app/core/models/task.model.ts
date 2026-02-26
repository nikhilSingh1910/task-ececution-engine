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
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
  updated_at: string;
}

export interface TaskSubmitRequest {
  type: TaskType;
  priority: number;
  payload: Record<string, any>;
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

export interface DeadLetterEntry {
  id: string;
  task_id: string;
  type: TaskType;
  payload: Record<string, any>;
  client_id: string;
  error_message: string | null;
  retry_history: Array<{ attempt: number; error: string; timestamp: string }>;
  original_priority: number;
  original_created_at: string;
  dead_lettered_at: string;
}

export interface AvgExecutionTime {
  type: string;
  avg_ms: number;
  min_ms: number;
  max_ms: number;
  count: number;
}

export interface ThroughputData {
  time_bucket: string;
  completed: number;
  failed: number;
}

export interface FailureRate {
  type: string;
  total: number;
  failed: number;
  failure_rate: number;
}

export interface QueueWaitBucket {
  bucket: string;
  count: number;
}

export const API_KEYS = [
  { key: 'client-alpha-key-001', name: 'Alpha Corp' },
  { key: 'client-beta-key-002', name: 'Beta Systems' },
  { key: 'client-gamma-key-003', name: 'Gamma Analytics' },
  { key: 'client-delta-key-004', name: 'Delta Robotics' },
  { key: 'client-test-key-999', name: 'Test Client' },
];
