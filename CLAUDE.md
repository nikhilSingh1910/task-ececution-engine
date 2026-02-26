# Task Execution Engine

## Project Overview
Distributed task execution engine — clients submit long-running tasks, executed across a worker pool with real-time tracking.

## Tech Stack
- **Backend**: Node.js, Express, TypeScript, MySQL (mysql2), Redis (ioredis), Pino logger
- **Frontend**: Angular 18 (standalone components), Chart.js (ng2-charts), SCSS
- **Infra**: Docker Compose (mysql, redis, backend, frontend/nginx)

## Project Structure
```
backend/src/
  index.ts              — Express bootstrap + graceful shutdown + startup recovery
  config.ts             — Env var config with defaults
  logger.ts             — Pino JSON logger (pino-pretty in dev)
  db/connection.ts      — MySQL pool (mysql2/promise)
  db/migrations/001_initial.sql — Full schema (tasks, dead_letter_queue, api_keys)
  db/seed.ts            — Generates 60 test tasks across 4 clients
  types/index.ts        — Shared TS interfaces (Task, WorkerMessages, SSEEvent, etc.)
  middleware/            — apiKey (5min cache), rateLimiter (sliding window), errorHandler
  routes/               — tasks (CRUD+cancel+retry+DLQ), sse, analytics, health
  services/             — taskService, schedulerService (DRR), sseService, analyticsService, redis
  workers/              — workerManager (pool+crash recovery+hung detection), workerThread, taskHandlers
backend/tests/          — 21 Jest tests (scheduler, workerManager, rateLimiter, queueOrdering)

frontend/src/app/
  core/services/        — TaskService, SseService (EventSource+reconnect), AnalyticsService
  core/models/          — task.model.ts (all interfaces + API_KEYS constant)
  core/interceptors/    — api-key.interceptor.ts (functional HttpInterceptorFn)
  features/dashboard/   — Real-time SSE-driven task cards + worker utilization panel
  features/task-management/ — Reactive form submit, paginated filtered task table, cancel/retry
  features/analytics/   — 4 Chart.js panels (exec time, throughput, failure rate, queue wait)
  shared/               — ProgressBarComponent (priority colors), RelativeTimePipe
```

## Key Architecture Decisions
- **Priority**: 1-5 where **5 is highest**. SQL: `ORDER BY priority DESC, created_at ASC`
- **Fair Scheduling**: Deficit Round Robin (DRR) — alternates between clients, prevents starvation
- **Worker Pool**: `worker_threads` with crash recovery (exit handler respawns) + hung worker watchdog (15s interval, 60s timeout)
- **Task Dequeue**: `SELECT FOR UPDATE SKIP LOCKED` for concurrency-safe dequeue from MySQL
- **SSE**: Express endpoint, Map<id, Response> registry, 15s heartbeat, snapshot on connect
- **Rate Limiting**: Sliding window (10/min per API key), Redis sorted set primary, in-memory Map fallback
- **Dead Letter Queue**: Separate table, tasks move there after max_retries exhausted

## Important Implementation Details
- `worker.terminate()` triggers the `exit` event handler — never duplicate cleanup logic in both places
- `failTask()`/`deadLetterTask()` must set `completed_at` for analytics throughput queries to work
- `retryTask()` must clear `started_at` and `completed_at` to avoid stale analytics data
- Retry logic: `retry_count < max_retries` (not `max_retries - 1`) — "max 3 retries" = 3 retries + 1 original = 4 total attempts
- Scheduler orphan requeue uses `requeueTask()` (NOT `retryTask()`) — does not increment `retry_count` since the task didn't fail
- Scheduler has `isScheduling` guard to prevent concurrent tick execution from overlapping async ticks
- Task management has client-side text search (filters by ID, type, client_id, status, error_message)
- Nginx: `/api/sse/` location block must come BEFORE `/api/` block for SSE buffering config to apply
- SSE service wraps `JSON.parse(e.data)` in try/catch to prevent Subject death from malformed messages
- ORDER BY uses column whitelist + forced ASC/DESC to prevent SQL injection
- Redis client has `error` event listener to prevent unhandled errors on disconnection
- Seed data sets `completed_at` on failed/dead-lettered tasks to match runtime behavior

## Commands
- `cd backend && npm run build` — Compile TypeScript
- `cd backend && npm test` — Run 21 Jest tests
- `cd backend && npm run dev` — Dev mode with ts-node-dev
- `cd frontend && npx ng serve` — Angular dev server
- `cd frontend && npx ng build --configuration=production` — Production build
- `docker-compose up --build` — Full stack (http://localhost)

## Test API Keys
| Key | Client |
|-----|--------|
| client-alpha-key-001 | Alpha Corp |
| client-beta-key-002 | Beta Systems |
| client-gamma-key-003 | Gamma Analytics |
| client-delta-key-004 | Delta Robotics |
| client-test-key-999 | Test Client |

## API Endpoints
- `POST /api/tasks` — Submit task {type, priority, payload}
- `GET /api/tasks` — Query (status, priority, type, client_id, date range, pagination, sorting)
- `GET /api/tasks/:id` — Single task
- `GET /api/tasks/dlq` — Dead letter queue
- `POST /api/tasks/:id/cancel` — Cancel pending/running
- `POST /api/tasks/:id/retry` — Retry dead-lettered
- `GET /api/sse/events` — SSE stream (?apiKey= optional)
- `GET /api/analytics/execution-time|throughput|failure-rate|queue-wait`
- `GET /api/health` — Health check + worker status
- `POST /api/seed` — Seed 60 test tasks
