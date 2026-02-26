import { Component, Input } from '@angular/core';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-progress-bar',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="progress-container">
      <div class="progress-fill" [style.width.%]="progress" [class]="'priority-' + priority"></div>
      <span class="progress-text">{{ progress }}%</span>
    </div>
  `,
  styles: [`
    .progress-container {
      position: relative; height: 20px; background: #e9ecef; border-radius: 4px; overflow: hidden;
    }
    .progress-fill {
      height: 100%; background: #0d6efd; transition: width 0.3s ease; border-radius: 4px;
    }
    .progress-fill.priority-5 { background: #dc3545; }
    .progress-fill.priority-4 { background: #fd7e14; }
    .progress-fill.priority-3 { background: #0d6efd; }
    .progress-fill.priority-2 { background: #198754; }
    .progress-fill.priority-1 { background: #6c757d; }
    .progress-text {
      position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
      font-size: 11px; font-weight: 600; color: #333;
    }
  `]
})
export class ProgressBarComponent {
  @Input() progress: number = 0;
  @Input() priority: number = 3;
}
