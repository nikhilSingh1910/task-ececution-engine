import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { Subscription } from 'rxjs';
import { SseService } from '../../core/services/sse.service';
import { TaskService } from '../../core/services/task.service';
import { Task, WorkerStatus } from '../../core/models/task.model';
import { ProgressBarComponent } from '../../shared/components/progress-bar/progress-bar.component';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [CommonModule, ProgressBarComponent, RelativeTimePipe],
  template: `
    <div class="dashboard">
      <!-- Worker Status Panel -->
      <div class="worker-panel">
        <h3>Worker Pool</h3>
        <div class="worker-stats">
          <div class="stat">
            <span class="stat-value">{{ workerStatus.total }}</span>
            <span class="stat-label">Total</span>
          </div>
          <div class="stat busy">
            <span class="stat-value">{{ workerStatus.busy }}</span>
            <span class="stat-label">Busy</span>
          </div>
          <div class="stat idle">
            <span class="stat-value">{{ workerStatus.idle }}</span>
            <span class="stat-label">Idle</span>
          </div>
        </div>
        <div class="worker-bar">
          <div class="worker-bar-fill" [style.width.%]="workerStatus.total ? (workerStatus.busy / workerStatus.total * 100) : 0"></div>
        </div>
        <span class="utilization">{{ workerStatus.total ? (workerStatus.busy / workerStatus.total * 100 | number:'1.0-0') : 0 }}% utilization</span>
      </div>

      <div class="seed-bar">
        <button (click)="seedTasks()" [disabled]="seeding" class="btn-seed">
          {{ seeding ? 'Seeding...' : 'Seed 60 Tasks' }}
        </button>
        <span class="task-count">Total tasks: {{ allTasks.length }}</span>
      </div>

      <!-- Status Groups -->
      <div class="status-groups">
        <div class="status-group" *ngFor="let group of statusGroups">
          <div class="group-header" [class]="'status-' + group.status">
            <span class="group-title">{{ group.label }}</span>
            <span class="group-count">{{ group.count }}</span>
          </div>
          <div class="group-tasks">
            <div class="task-card" *ngFor="let task of group.tasks; trackBy: trackById">
              <div class="card-header">
                <span class="task-type">{{ task.type }}</span>
                <span class="priority-badge" [class]="'p-' + task.priority">P{{ task.priority }}</span>
              </div>
              <div class="card-body">
                <div class="task-id">{{ task.id | slice:0:8 }}...</div>
                <div class="task-client">{{ task.client_id | slice:0:18 }}</div>
                <app-progress-bar *ngIf="task.status === 'running'" [progress]="task.progress" [priority]="task.priority"></app-progress-bar>
                <div *ngIf="task.error_message" class="task-error">{{ task.error_message }}</div>
              </div>
              <div class="card-footer">
                <span>{{ task.created_at | relativeTime }}</span>
              </div>
            </div>
            <div *ngIf="group.tasks.length === 0" class="empty">No tasks</div>
          </div>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .dashboard { display: flex; flex-direction: column; gap: 20px; }
    .worker-panel {
      background: #fff; border-radius: 8px; padding: 20px; box-shadow: 0 1px 3px rgba(0,0,0,.1);
    }
    .worker-panel h3 { margin: 0 0 12px; font-size: 16px; }
    .worker-stats { display: flex; gap: 24px; margin-bottom: 12px; }
    .stat { display: flex; flex-direction: column; align-items: center; }
    .stat-value { font-size: 28px; font-weight: 700; }
    .stat-label { font-size: 12px; color: #666; text-transform: uppercase; }
    .stat.busy .stat-value { color: #dc3545; }
    .stat.idle .stat-value { color: #198754; }
    .worker-bar { height: 8px; background: #e9ecef; border-radius: 4px; overflow: hidden; }
    .worker-bar-fill { height: 100%; background: #0d6efd; transition: width .5s; border-radius: 4px; }
    .utilization { font-size: 12px; color: #666; margin-top: 4px; }
    .seed-bar { display: flex; align-items: center; gap: 16px; }
    .btn-seed {
      padding: 8px 20px; background: #0d6efd; color: #fff; border: none; border-radius: 6px;
      cursor: pointer; font-size: 14px; font-weight: 500;
    }
    .btn-seed:hover { background: #0b5ed7; }
    .btn-seed:disabled { opacity: .6; cursor: not-allowed; }
    .task-count { font-size: 14px; color: #666; }
    .status-groups { display: grid; grid-template-columns: repeat(auto-fit, minmax(250px, 1fr)); gap: 16px; }
    .status-group { background: #fff; border-radius: 8px; box-shadow: 0 1px 3px rgba(0,0,0,.1); overflow: hidden; }
    .group-header {
      display: flex; justify-content: space-between; align-items: center;
      padding: 12px 16px; font-weight: 600; font-size: 14px; color: #fff;
    }
    .group-count {
      background: rgba(255,255,255,.3); padding: 2px 10px; border-radius: 12px; font-size: 13px;
    }
    .status-pending { background: #ffc107; color: #333; }
    .status-running { background: #0d6efd; }
    .status-completed { background: #198754; }
    .status-failed { background: #dc3545; }
    .status-cancelled { background: #6c757d; }
    .status-dead_lettered { background: #343a40; }
    .group-tasks { padding: 8px; max-height: 500px; overflow-y: auto; }
    .task-card {
      border: 1px solid #eee; border-radius: 6px; padding: 10px; margin-bottom: 8px;
      font-size: 13px; transition: box-shadow .2s;
    }
    .task-card:hover { box-shadow: 0 2px 6px rgba(0,0,0,.1); }
    .card-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 6px; }
    .task-type { font-weight: 600; font-size: 12px; text-transform: uppercase; color: #333; }
    .priority-badge {
      font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 10px; color: #fff;
    }
    .p-5 { background: #dc3545; } .p-4 { background: #fd7e14; }
    .p-3 { background: #0d6efd; } .p-2 { background: #198754; } .p-1 { background: #6c757d; }
    .task-id { color: #888; font-family: monospace; font-size: 11px; }
    .task-client { color: #555; font-size: 12px; margin: 4px 0; }
    .task-error { color: #dc3545; font-size: 11px; margin-top: 4px; }
    .card-footer { font-size: 11px; color: #999; margin-top: 6px; }
    .empty { text-align: center; padding: 20px; color: #999; font-size: 13px; }
  `]
})
export class DashboardComponent implements OnInit, OnDestroy {
  allTasks: Task[] = [];
  workerStatus: WorkerStatus = { total: 0, idle: 0, busy: 0, workers: [] };
  seeding = false;
  private subs: Subscription[] = [];

  statusGroups: { status: string; label: string; tasks: Task[]; count: number }[] = [];

  constructor(private sseService: SseService, private taskService: TaskService) {}

  ngOnInit() {
    this.buildGroups();
    this.loadTasks();

    this.subs.push(
      this.sseService.onApiKeyChanged().subscribe(() => {
        this.allTasks = [];
        this.workerStatus = { total: 0, idle: 0, busy: 0, workers: [] };
        this.buildGroups();
        this.loadTasks();
      }),
      this.sseService.getSnapshot().subscribe(tasks => {
        this.allTasks = tasks;
        this.buildGroups();
      }),
      this.sseService.getTaskCreated().subscribe(task => {
        this.upsertTask(task);
      }),
      this.sseService.getTaskUpdated().subscribe(task => {
        this.upsertTask(task);
      }),
      this.sseService.getTaskProgress().subscribe(({ taskId, progress }) => {
        const t = this.allTasks.find(x => x.id === taskId);
        if (t) { t.progress = progress; }
      }),
      this.sseService.getTaskCompleted().subscribe(data => {
        const t = this.allTasks.find(x => x.id === data.taskId);
        if (t) { t.status = 'completed'; t.progress = 100; t.result = data.result; }
        this.buildGroups();
      }),
      this.sseService.getTaskFailed().subscribe(data => {
        const t = this.allTasks.find(x => x.id === data.taskId);
        if (t) { t.status = 'failed'; }
        this.buildGroups();
      }),
      this.sseService.getTaskCancelled().subscribe(task => {
        this.upsertTask(task);
      }),
      this.sseService.getTaskDeadLettered().subscribe(data => {
        const t = this.allTasks.find(x => x.id === data.taskId);
        if (t) { t.status = 'dead_lettered'; t.error_message = data.error; }
        this.buildGroups();
      }),
      this.sseService.getWorkerStatus().subscribe(status => {
        this.workerStatus = status;
      }),
    );
  }

  ngOnDestroy() {
    this.subs.forEach(s => s.unsubscribe());
  }

  seedTasks() {
    this.seeding = true;
    this.taskService.seed().subscribe({
      next: () => { this.seeding = false; },
      error: () => { this.seeding = false; },
    });
  }

  trackById(_index: number, task: Task) { return task.id; }

  private loadTasks() {
    this.taskService.getTasks({ limit: 1000 }).subscribe(res => {
      this.allTasks = res.data;
      this.buildGroups();
    });
    this.taskService.getHealth().subscribe(res => {
      this.workerStatus = res.workers;
    });
  }

  private upsertTask(task: Task) {
    const idx = this.allTasks.findIndex(t => t.id === task.id);
    if (idx >= 0) { this.allTasks[idx] = task; } else { this.allTasks.unshift(task); }
    this.buildGroups();
  }

  private buildGroups() {
    const order: { status: string; label: string }[] = [
      { status: 'running', label: 'Running' },
      { status: 'pending', label: 'Queued' },
      { status: 'completed', label: 'Completed' },
      { status: 'failed', label: 'Failed' },
      { status: 'cancelled', label: 'Cancelled' },
      { status: 'dead_lettered', label: 'Dead Letter' },
    ];
    this.statusGroups = order.map(g => {
      const filtered = this.allTasks.filter(t => t.status === g.status);
      return { ...g, count: filtered.length, tasks: filtered.slice(0, 20) };
    });
  }
}
