import { Injectable, NgZone } from '@angular/core';
import { Subject, Observable } from 'rxjs';
import { Task, WorkerStatus } from '../models/task.model';

@Injectable({ providedIn: 'root' })
export class SseService {
  private eventSource: EventSource | null = null;
  private reconnectDelay = 1000;
  private reconnectTimer: any = null;

  private taskSnapshot$ = new Subject<Task[]>();
  private taskCreated$ = new Subject<Task>();
  private taskUpdated$ = new Subject<any>();
  private taskProgress$ = new Subject<{ taskId: string; progress: number }>();
  private taskCompleted$ = new Subject<any>();
  private taskFailed$ = new Subject<any>();
  private taskCancelled$ = new Subject<any>();
  private taskDeadLettered$ = new Subject<any>();
  private workerStatus$ = new Subject<WorkerStatus>();
  private apiKeyChanged$ = new Subject<void>();

  constructor(private zone: NgZone) {}

  connect(): void {
    if (this.eventSource) {
      this.eventSource.close();
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }

    const apiKey = localStorage.getItem('apiKey') || 'client-test-key-999';
    this.eventSource = new EventSource(`/api/sse/events?apiKey=${apiKey}`);

    this.eventSource.addEventListener('snapshot', (e: any) => {
      this.zone.run(() => {
        try { this.taskSnapshot$.next(JSON.parse(e.data)); } catch {}
      });
    });

    this.eventSource.addEventListener('task_created', (e: any) => {
      this.zone.run(() => {
        try { this.taskCreated$.next(JSON.parse(e.data)); } catch {}
      });
    });

    this.eventSource.addEventListener('task_updated', (e: any) => {
      this.zone.run(() => {
        try { this.taskUpdated$.next(JSON.parse(e.data)); } catch {}
      });
    });

    this.eventSource.addEventListener('task_progress', (e: any) => {
      this.zone.run(() => {
        try { this.taskProgress$.next(JSON.parse(e.data)); } catch {}
      });
    });

    this.eventSource.addEventListener('task_completed', (e: any) => {
      this.zone.run(() => {
        try { this.taskCompleted$.next(JSON.parse(e.data)); } catch {}
      });
    });

    this.eventSource.addEventListener('task_failed', (e: any) => {
      this.zone.run(() => {
        try { this.taskFailed$.next(JSON.parse(e.data)); } catch {}
      });
    });

    this.eventSource.addEventListener('task_cancelled', (e: any) => {
      this.zone.run(() => {
        try { this.taskCancelled$.next(JSON.parse(e.data)); } catch {}
      });
    });

    this.eventSource.addEventListener('task_dead_lettered', (e: any) => {
      this.zone.run(() => {
        try { this.taskDeadLettered$.next(JSON.parse(e.data)); } catch {}
      });
    });

    this.eventSource.addEventListener('worker_status', (e: any) => {
      this.zone.run(() => {
        try { this.workerStatus$.next(JSON.parse(e.data)); } catch {}
      });
    });

    this.eventSource.onerror = () => {
      this.eventSource?.close();
      this.reconnectTimer = setTimeout(() => {
        this.reconnectTimer = null;
        this.connect();
      }, this.reconnectDelay);
      this.reconnectDelay = Math.min(this.reconnectDelay * 2, 30000);
    };

    this.eventSource.onopen = () => {
      this.reconnectDelay = 1000;
    };
  }

  disconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.eventSource?.close();
    this.eventSource = null;
  }

  getSnapshot(): Observable<Task[]> { return this.taskSnapshot$.asObservable(); }
  getTaskCreated(): Observable<Task> { return this.taskCreated$.asObservable(); }
  getTaskUpdated(): Observable<any> { return this.taskUpdated$.asObservable(); }
  getTaskProgress(): Observable<{ taskId: string; progress: number }> { return this.taskProgress$.asObservable(); }
  getTaskCompleted(): Observable<any> { return this.taskCompleted$.asObservable(); }
  getTaskFailed(): Observable<any> { return this.taskFailed$.asObservable(); }
  getTaskCancelled(): Observable<any> { return this.taskCancelled$.asObservable(); }
  getTaskDeadLettered(): Observable<any> { return this.taskDeadLettered$.asObservable(); }
  getWorkerStatus(): Observable<WorkerStatus> { return this.workerStatus$.asObservable(); }
  onApiKeyChanged(): Observable<void> { return this.apiKeyChanged$.asObservable(); }
  notifyApiKeyChanged(): void { this.apiKeyChanged$.next(); }
}
