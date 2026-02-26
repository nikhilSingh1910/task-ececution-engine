# Distributed Task Execution Engine

A full-stack system where clients submit long-running tasks and track their execution across multiple workers in real-time.

**Tech Stack**: Node.js (Express + TypeScript), Angular 18, MySQL 8, Redis 7, Docker

## Quick Start

```bash
docker-compose up --build
```

Then open **http://localhost** in your browser.

To populate test data, click "Seed 60 Tasks" on the dashboard, or:

```bash
curl -X POST http://localhost/api/seed -H "X-API-Key: client-test-key-999"
```

### Test API Keys

| Key | Client |
|-----|--------|
| `client-alpha-key-001` | Alpha Corp |
| `client-beta-key-002` | Beta Systems |
| `client-gamma-key-003` | Gamma Analytics |
| `client-delta-key-004` | Delta Robotics |
| `client-test-key-999` | Test Client |

---

## Architecture Overview

```
┌─────────────┐     ┌──────────────────────────────────────────┐
│   Angular    │────>│  Nginx (port 80)                         │
│   Frontend   │<────│  - Serves SPA                            │
│              │     │  - Proxies /api -> backend:3000           │
│  Dashboard   │     │  - SSE: proxy_buffering off              │
│  Task Mgmt   │     └──────────────┬───────────────────────────┘
│  Analytics   │                    │
└──────┬───────┘                    v
       │ SSE              ┌─────────────────────┐
       └─────────────────>│  Express API (3000)  │
                          │                     │
                          │  Routes:            │
                          │  - POST /api/tasks  │
                          │  - GET  /api/tasks  │
                          │  - GET  /api/sse    │
                          │  - GET  /api/analytics │
                          │                     │
                          │  Middleware:         │
                          │  - API Key auth     │
                          │  - Rate limiter     │
                          └──────┬──────────────┘
                                 │
                    ┌────────────┼────────────┐
                    v            v            v
            ┌───────────┐ ┌──────────┐ ┌──────────┐
            │  DRR Fair  │ │  Worker  │ │   SSE    │
            │ Scheduler  │ │  Pool    │ │ Service  │
            │            │ │ (4 threads)│ │ (broadcast)│
            └─────┬──────┘ └────┬─────┘ └──────────┘
                  │             │
                  v             v
            ┌──────────┐  ┌──────────┐
            │  MySQL   │  │  Redis   │
            │ (tasks,  │  │ (rate    │
            │  DLQ,    │  │  limits) │
            │  api_keys)│  │         │
            └──────────┘  └──────────┘
```

### Key Components

**Worker Pool** (`workerManager.ts`): Manages N configurable `worker_threads`. Each worker runs task handlers that simulate 5-30 seconds of work with progress updates every ~10% of completion. The pool handles:
- **Crash recovery**: If a worker thread crashes (`exit` event), it is automatically respawned and the failed task is retried (up to 3 attempts).
- **Hung worker detection**: A watchdog runs every 15s. Workers with no progress update for >60s are terminated, respawned, and their task retried or dead-lettered.
- **Task cancellation**: Cancel signals are forwarded to worker threads, which check a cancellation flag between progress steps.
- **Graceful shutdown**: On SIGTERM/SIGINT, the system waits for running tasks to complete (30s timeout), then terminates workers.

**Task Service** (`taskService.ts`): Business logic for task lifecycle — submit, query (with filtering, pagination, sorting), cancel, retry, dead-letter. Uses `SELECT FOR UPDATE SKIP LOCKED` for concurrency-safe task dequeue from MySQL, preventing race conditions when multiple scheduler ticks overlap.

**SSE Service** (`sseService.ts`): Maintains a registry of connected clients. Broadcasts real-time events (task_created, task_progress, task_completed, task_failed, task_cancelled, task_dead_lettered, worker_status). Events are filtered per-client — each SSE connection only receives events for tasks belonging to that client's API key. Worker status events (system-wide) are broadcast to all. Sends heartbeat every 15s. On client connect, sends a filtered state snapshot.

**Client Data Isolation**: All data access is scoped to the authenticated client's API key. Task queries, analytics, SSE events, and dead letter queue are all filtered by `client_id`. Switching API keys in the frontend immediately refreshes all views (dashboard, task management, analytics) to show only that client's data. This multi-tenant isolation is enforced at the API layer — the frontend simply sends the `X-API-Key` header on every request.

---

## Fairness Mechanism: Deficit Round Robin (DRR)

### The Problem

Without fairness, a single client could submit 1000 high-priority tasks and monopolize every worker, starving other clients entirely.

### The Solution

We implement **Deficit Round Robin (DRR)**, a well-established algorithm from network scheduling (RFC 2211).

**How it works:**
1. The scheduler maintains a per-client deficit counter and a quantum (set to 1 for all clients = equal weight).
2. On each scheduling tick (every 1 second), the scheduler round-robins through all clients that have pending tasks.
3. For each client, it adds the quantum to their deficit. If the deficit >= 1, it dequeues that client's highest-priority pending task and dispatches it to an idle worker.
4. The deficit is decremented by 1 per task dispatched.
5. This continues until all idle workers are filled or all queues are empty.

**Result:** Each client gets exactly 1 task dispatched per scheduling round before the scheduler moves to the next client. Priority ordering still applies *within* each client's queue, but no single client can starve others by flooding high-priority tasks.

### Example

- Client A submits 100 tasks (priority 5)
- Client B submits 2 tasks (priority 1)
- With 4 workers, scheduling proceeds: A, B, A, B — then A, A (since B is empty)
- Client B's tasks complete within the first 4 dispatches, despite lower priority

### Trade-offs

| Aspect | DRR | Alternative: Global Priority Queue |
|--------|-----|-----------------------------------|
| Fairness | Guaranteed — no starvation | None — highest priority wins |
| Throughput | Slightly lower (round-robin overhead) | Maximum (always highest priority) |
| Complexity | Moderate (per-client state) | Simple |
| Latency for high-priority | Slightly higher across clients | Lowest for dominant client |

**Why DRR over alternatives:**
- **Simple round-robin** doesn't handle clients with empty queues gracefully — DRR's deficit mechanism accumulates credit for idle clients.
- **Token bucket** is better for rate limiting than scheduling — it doesn't naturally integrate with a worker pool.
- **Weighted Fair Queuing** (WFQ) would allow configurable per-client weights (e.g., premium vs free tier), but equal weights suffice for this use case. DRR is the standard practical implementation of WFQ.

---

## Scaling Beyond a Single Node

### Current Limitations
- Single-process scheduler (single point of failure)
- Worker threads share a single machine's CPU/memory
- SSE connections are held in-memory (lost on restart)

### Scaling Strategy

**1. Horizontal Backend Scaling (Multiple API Servers)**
- Run N backend instances behind a load balancer.
- The `SELECT FOR UPDATE SKIP LOCKED` pattern already supports concurrent dequeues — multiple schedulers can safely pull tasks from the same MySQL table without conflicts.
- Move SSE to a Redis Pub/Sub fan-out: each backend subscribes to a Redis channel and broadcasts to its local SSE clients. Task updates are published to Redis by whatever instance processes them.

**2. Dedicated Worker Nodes**
- Separate the worker pool from the API server. Workers become independent processes (or containers) that poll MySQL for tasks.
- Scale worker count by adding more containers: `docker-compose up --scale worker=8`.
- Each worker node runs its own `workerManager` with its own thread pool.

**3. Database Scaling**
- Add read replicas for analytics queries (which are read-heavy and can tolerate slight staleness).
- Partition the `tasks` table by `created_at` (range partitioning) to keep query performance stable as the table grows.
- Add a TTL/archival job that moves completed tasks older than N days to an archive table.

**4. Redis as Primary Queue**
- Replace MySQL polling with Redis sorted sets for the task queue. Score = priority + timestamp gives O(log N) dequeue.
- MySQL becomes the system of record; Redis is the hot queue.
- This eliminates the `SELECT FOR UPDATE SKIP LOCKED` overhead and reduces DB load.

**5. Observability**
- Structured JSON logs (already implemented via Pino) pipe directly into ELK/Datadog/Loki.
- Add OpenTelemetry tracing: trace a task from submission through scheduling, execution, and completion.
- Prometheus metrics: worker utilization, queue depth, task latency percentiles.

---

## API Reference

### Tasks

| Method | Path | Description |
|--------|------|-------------|
| `POST` | `/api/tasks` | Submit task `{type, priority, payload}` |
| `GET` | `/api/tasks` | Query tasks (query params: status, priority, type, client_id, from_date, to_date, page, limit, sort_by, sort_order) |
| `GET` | `/api/tasks/:id` | Get single task |
| `POST` | `/api/tasks/:id/cancel` | Cancel pending/running task |
| `POST` | `/api/tasks/:id/retry` | Retry dead-lettered task |
| `GET` | `/api/tasks/dlq` | Get dead letter queue entries |

### Real-time

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/sse/events` | SSE stream (optional `?apiKey=` filter) |

### Analytics

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/analytics/execution-time` | Avg execution time by type |
| `GET` | `/api/analytics/throughput?interval=minute` | Throughput over time |
| `GET` | `/api/analytics/failure-rate` | Failure rate by type |
| `GET` | `/api/analytics/queue-wait` | Queue wait time distribution |

### System

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/api/health` | Health check + worker status |
| `POST` | `/api/seed` | Seed 60 test tasks |

All endpoints (except health and SSE) require `X-API-Key` header. Task submission is rate-limited to 10 requests per minute per API key. All data endpoints return only data belonging to the authenticated client.

---

## Running Tests

```bash
cd backend
npm test
```

Runs 21 tests covering:
- **Scheduler fairness**: DRR alternation, starvation prevention, within-client priority ordering
- **Worker crash recovery**: Retry on crash, dead-letter after max retries, hung worker detection
- **Rate limiter**: Window enforcement, independent client limits, window expiry
- **Queue ordering**: Priority DESC ordering, FIFO within same priority
