import { Component, OnInit, OnDestroy } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule, ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { Subscription } from 'rxjs';
import { TaskService } from '../../core/services/task.service';
import { SseService } from '../../core/services/sse.service';
import { Task, PaginatedResponse, TASK_TYPES, TASK_STATUSES, TaskType } from '../../core/models/task.model';
import { ProgressBarComponent } from '../../shared/components/progress-bar/progress-bar.component';
import { RelativeTimePipe } from '../../shared/pipes/relative-time.pipe';

@Component({
  selector: 'app-task-management',
  standalone: true,
  imports: [CommonModule, FormsModule, ReactiveFormsModule, ProgressBarComponent, RelativeTimePipe],
  template: `
    <div class="task-mgmt">
      <!-- Submit Form -->
      <div class="panel submit-panel">
        <h3>Submit New Task</h3>
        <form [formGroup]="submitForm" (ngSubmit)="onSubmit()">
          <div class="form-row">
            <div class="form-group">
              <label>Type</label>
              <select formControlName="type">
                <option *ngFor="let t of taskTypes" [value]="t">{{ t }}</option>
              </select>
            </div>
            <div class="form-group">
              <label>Priority (1-5, 5=highest)</label>
              <input type="range" formControlName="priority" min="1" max="5" step="1">
              <span class="priority-val">{{ submitForm.get('priority')?.value }}</span>
            </div>
          </div>
          <div class="form-group">
            <label>Payload (JSON)</label>
            <textarea formControlName="payload" rows="3" placeholder='{"key": "value"}'></textarea>
            <div *ngIf="payloadError" class="field-error">{{ payloadError }}</div>
          </div>
          <button type="submit" [disabled]="submitting" class="btn-primary">
            {{ submitting ? 'Submitting...' : 'Submit Task' }}
          </button>
          <span *ngIf="submitMessage" class="submit-msg" [class.error]="submitError">{{ submitMessage }}</span>
        </form>
      </div>

      <!-- Filter & Search -->
      <div class="panel filters-panel">
        <h3>Filter & Search Tasks</h3>
        <div class="filter-row">
          <input type="text" [(ngModel)]="searchQuery" (input)="onSearchChange()" placeholder="Search by ID, type, or client..." class="search-input">
          <select [(ngModel)]="filters.status" (ngModelChange)="onFilterChange()">
            <option value="">All Statuses</option>
            <option *ngFor="let s of statuses" [value]="s">{{ s }}</option>
          </select>
          <select [(ngModel)]="filters.type" (ngModelChange)="onFilterChange()">
            <option value="">All Types</option>
            <option *ngFor="let t of taskTypes" [value]="t">{{ t }}</option>
          </select>
          <select [(ngModel)]="filters.priority" (ngModelChange)="onFilterChange()">
            <option value="">All Priorities</option>
            <option *ngFor="let p of [5,4,3,2,1]" [value]="p">P{{ p }}</option>
          </select>
          <select [(ngModel)]="filters.sort_by" (ngModelChange)="onFilterChange()">
            <option value="created_at">Created</option>
            <option value="priority">Priority</option>
            <option value="updated_at">Updated</option>
          </select>
          <select [(ngModel)]="filters.sort_order" (ngModelChange)="onFilterChange()">
            <option value="desc">Desc</option>
            <option value="asc">Asc</option>
          </select>
        </div>
      </div>

      <!-- Task Table -->
      <div class="panel">
        <table class="task-table">
          <thead>
            <tr>
              <th>ID</th><th>Type</th><th>Status</th><th>Priority</th><th>Progress</th>
              <th>Client</th><th>Retries</th><th>Created</th><th>Actions</th>
            </tr>
          </thead>
          <tbody>
            <tr *ngFor="let task of tasks; trackBy: trackById">
              <td class="mono">{{ task.id | slice:0:8 }}</td>
              <td>{{ task.type }}</td>
              <td><span class="status-badge" [class]="'s-' + task.status">{{ task.status }}</span></td>
              <td><span class="priority-badge" [class]="'p-' + task.priority">P{{ task.priority }}</span></td>
              <td style="min-width:100px">
                <app-progress-bar *ngIf="task.status === 'running'" [progress]="task.progress" [priority]="task.priority"></app-progress-bar>
                <span *ngIf="task.status === 'completed'">100%</span>
                <span *ngIf="task.status !== 'running' && task.status !== 'completed'">{{ task.progress }}%</span>
              </td>
              <td class="mono small">{{ task.client_id | slice:0:16 }}</td>
              <td>{{ task.retry_count }}/{{ task.max_retries }}</td>
              <td>{{ task.created_at | relativeTime }}</td>
              <td class="actions">
                <button *ngIf="task.status === 'pending' || task.status === 'running'"
                        (click)="cancelTask(task.id)" class="btn-sm btn-danger">Cancel</button>
                <button *ngIf="task.status === 'dead_lettered'"
                        (click)="retryTask(task.id)" class="btn-sm btn-warning">Retry</button>
              </td>
            </tr>
            <tr *ngIf="tasks.length === 0"><td colspan="9" class="empty">No tasks found</td></tr>
          </tbody>
        </table>

        <!-- Pagination -->
        <div class="pagination" *ngIf="pagination.total_pages > 1">
          <button (click)="goToPage(pagination.page - 1)" [disabled]="pagination.page <= 1" class="btn-sm">Prev</button>
          <span>Page {{ pagination.page }} of {{ pagination.total_pages }} ({{ pagination.total }} tasks)</span>
          <button (click)="goToPage(pagination.page + 1)" [disabled]="pagination.page >= pagination.total_pages" class="btn-sm">Next</button>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .task-mgmt { display: flex; flex-direction: column; gap: 16px; }
    .panel { background: #fff; border-radius: 8px; padding: 20px; box-shadow: 0 1px 3px rgba(0,0,0,.1); }
    .panel h3 { margin: 0 0 14px; font-size: 16px; }
    .form-row { display: flex; gap: 16px; margin-bottom: 12px; }
    .form-group { display: flex; flex-direction: column; gap: 4px; flex: 1; }
    .form-group label { font-size: 13px; font-weight: 600; color: #444; }
    .form-group select, .form-group textarea, .form-group input[type="text"] {
      padding: 8px; border: 1px solid #ddd; border-radius: 4px; font-size: 14px;
    }
    .form-group textarea { font-family: monospace; resize: vertical; }
    .priority-val { font-weight: 700; font-size: 18px; text-align: center; }
    .field-error { color: #dc3545; font-size: 12px; }
    .btn-primary {
      padding: 10px 24px; background: #0d6efd; color: #fff; border: none; border-radius: 6px;
      cursor: pointer; font-size: 14px; font-weight: 500;
    }
    .btn-primary:disabled { opacity: .6; cursor: not-allowed; }
    .submit-msg { margin-left: 12px; font-size: 13px; color: #198754; }
    .submit-msg.error { color: #dc3545; }
    .filter-row { display: flex; gap: 8px; flex-wrap: wrap; }
    .search-input { padding: 6px 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 13px; min-width: 220px; }
    .filter-row select { padding: 6px 10px; border: 1px solid #ddd; border-radius: 4px; font-size: 13px; }
    .task-table { width: 100%; border-collapse: collapse; font-size: 13px; }
    .task-table th { text-align: left; padding: 10px 8px; border-bottom: 2px solid #eee; font-size: 12px; color: #666; text-transform: uppercase; }
    .task-table td { padding: 8px; border-bottom: 1px solid #f0f0f0; vertical-align: middle; }
    .task-table tr:hover { background: #f8f9fa; }
    .mono { font-family: monospace; font-size: 12px; }
    .small { font-size: 11px; }
    .status-badge { padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 600; color: #fff; }
    .s-pending { background: #ffc107; color: #333; } .s-running { background: #0d6efd; }
    .s-completed { background: #198754; } .s-failed { background: #dc3545; }
    .s-cancelled { background: #6c757d; } .s-dead_lettered { background: #343a40; }
    .priority-badge { padding: 2px 8px; border-radius: 10px; font-size: 11px; font-weight: 700; color: #fff; }
    .p-5 { background: #dc3545; } .p-4 { background: #fd7e14; }
    .p-3 { background: #0d6efd; } .p-2 { background: #198754; } .p-1 { background: #6c757d; }
    .actions { white-space: nowrap; }
    .btn-sm { padding: 4px 10px; border: none; border-radius: 4px; cursor: pointer; font-size: 12px; font-weight: 500; }
    .btn-danger { background: #dc3545; color: #fff; }
    .btn-warning { background: #ffc107; color: #333; }
    .empty { text-align: center; color: #999; padding: 24px; }
    .pagination { display: flex; align-items: center; justify-content: center; gap: 12px; margin-top: 16px; font-size: 13px; }
    .pagination .btn-sm { background: #e9ecef; }
    .pagination .btn-sm:disabled { opacity: .4; cursor: not-allowed; }
  `]
})
export class TaskManagementComponent implements OnInit, OnDestroy {
  taskTypes = TASK_TYPES;
  statuses = TASK_STATUSES;
  tasks: Task[] = [];
  allTasks: Task[] = [];
  pagination = { page: 1, limit: 20, total: 0, total_pages: 0 };
  filters = { status: '', type: '', priority: '', sort_by: 'created_at', sort_order: 'desc' };
  searchQuery = '';

  submitForm: FormGroup;
  submitting = false;
  submitMessage = '';
  submitError = false;
  payloadError = '';
  private apiKeySub?: Subscription;

  constructor(private taskService: TaskService, private sseService: SseService, private fb: FormBuilder) {
    this.submitForm = this.fb.group({
      type: ['data_processing', Validators.required],
      priority: [3],
      payload: ['{"record_count": 1000}', Validators.required],
    });
  }

  ngOnInit() {
    this.loadTasks();
    this.apiKeySub = this.sseService.onApiKeyChanged().subscribe(() => {
      this.pagination.page = 1;
      this.loadTasks();
    });
  }

  ngOnDestroy() {
    this.apiKeySub?.unsubscribe();
  }

  loadTasks() {
    const params: Record<string, any> = {
      page: this.pagination.page,
      limit: this.pagination.limit,
      ...this.filters,
    };
    // Remove empty filters
    Object.keys(params).forEach(k => { if (!params[k]) delete params[k]; });

    this.taskService.getTasks(params).subscribe({
      next: (res) => {
        this.allTasks = res.data;
        this.applySearch();
        this.pagination = { ...res.pagination };
      },
      error: () => { this.allTasks = []; this.tasks = []; }
    });
  }

  applySearch() {
    if (!this.searchQuery.trim()) {
      this.tasks = this.allTasks;
      return;
    }
    const q = this.searchQuery.toLowerCase();
    this.tasks = this.allTasks.filter(t =>
      t.id.toLowerCase().includes(q) ||
      t.type.toLowerCase().includes(q) ||
      t.client_id.toLowerCase().includes(q) ||
      t.status.toLowerCase().includes(q) ||
      (t.error_message && t.error_message.toLowerCase().includes(q))
    );
  }

  onSubmit() {
    this.payloadError = '';
    this.submitMessage = '';
    let payload: Record<string, any>;
    try {
      payload = JSON.parse(this.submitForm.value.payload);
    } catch {
      this.payloadError = 'Invalid JSON';
      return;
    }

    this.submitting = true;
    this.taskService.submitTask({
      type: this.submitForm.value.type as TaskType,
      priority: Number(this.submitForm.value.priority),
      payload,
    }).subscribe({
      next: (task) => {
        this.submitting = false;
        this.submitMessage = `Task ${task.id.slice(0, 8)} submitted`;
        this.submitError = false;
        this.loadTasks();
      },
      error: (err) => {
        this.submitting = false;
        this.submitMessage = err.error?.error || 'Submission failed';
        this.submitError = true;
      }
    });
  }

  onFilterChange() {
    this.pagination.page = 1;
    this.loadTasks();
  }

  onSearchChange() {
    this.applySearch();
  }

  cancelTask(id: string) {
    this.taskService.cancelTask(id).subscribe(() => this.loadTasks());
  }

  retryTask(id: string) {
    this.taskService.retryTask(id).subscribe(() => this.loadTasks());
  }

  goToPage(page: number) {
    this.pagination.page = page;
    this.loadTasks();
  }

  trackById(_i: number, task: Task) { return task.id; }
}
