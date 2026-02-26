import { Component, OnInit, OnDestroy } from '@angular/core';
import { Subscription } from 'rxjs';
import { CommonModule } from '@angular/common';
import { BaseChartDirective } from 'ng2-charts';
import { ChartConfiguration } from 'chart.js';
import {
  Chart,
  CategoryScale,
  LinearScale,
  BarController,
  BarElement,
  LineController,
  LineElement,
  PointElement,
  Title,
  Tooltip,
  Legend,
  Filler
} from 'chart.js';
import { AnalyticsService } from '../../core/services/analytics.service';
import { SseService } from '../../core/services/sse.service';

Chart.register(
  CategoryScale, LinearScale,
  BarController, BarElement,
  LineController, LineElement, PointElement,
  Title, Tooltip, Legend, Filler
);

@Component({
  selector: 'app-analytics',
  standalone: true,
  imports: [CommonModule, BaseChartDirective],
  template: `
    <div class="analytics">
      <div class="chart-grid">
        <!-- Avg Execution Time -->
        <div class="chart-panel">
          <h3>Avg Execution Time by Type</h3>
          <canvas *ngIf="execTimeData" baseChart
            [data]="execTimeData" [options]="barOptions" type="bar"></canvas>
          <p *ngIf="!execTimeData" class="loading">Loading...</p>
        </div>

        <!-- Throughput -->
        <div class="chart-panel">
          <h3>Throughput Over Time</h3>
          <canvas *ngIf="throughputData" baseChart
            [data]="throughputData" [options]="lineOptions" type="line"></canvas>
          <p *ngIf="!throughputData" class="loading">Loading...</p>
        </div>

        <!-- Failure Rate -->
        <div class="chart-panel">
          <h3>Failure Rate by Type</h3>
          <canvas *ngIf="failureData" baseChart
            [data]="failureData" [options]="percentOptions" type="bar"></canvas>
          <p *ngIf="!failureData" class="loading">Loading...</p>
        </div>

        <!-- Queue Wait -->
        <div class="chart-panel">
          <h3>Queue Wait Time Distribution</h3>
          <canvas *ngIf="waitData" baseChart
            [data]="waitData" [options]="barOptions" type="bar"></canvas>
          <p *ngIf="!waitData" class="loading">Loading...</p>
        </div>
      </div>

      <button (click)="refresh()" class="btn-refresh">Refresh</button>
    </div>
  `,
  styles: [`
    .analytics { display: flex; flex-direction: column; gap: 16px; }
    .chart-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(500px, 1fr)); gap: 16px; }
    .chart-panel {
      background: #fff; border-radius: 8px; padding: 20px; box-shadow: 0 1px 3px rgba(0,0,0,.1);
    }
    .chart-panel h3 { margin: 0 0 12px; font-size: 15px; }
    .loading { color: #999; font-size: 13px; }
    .btn-refresh {
      align-self: flex-start; padding: 8px 20px; background: #6c757d; color: #fff;
      border: none; border-radius: 6px; cursor: pointer; font-size: 14px;
    }
    .btn-refresh:hover { background: #5a6268; }
  `]
})
export class AnalyticsComponent implements OnInit, OnDestroy {
  execTimeData: ChartConfiguration<'bar'>['data'] | null = null;
  throughputData: ChartConfiguration<'line'>['data'] | null = null;
  failureData: ChartConfiguration<'bar'>['data'] | null = null;
  waitData: ChartConfiguration<'bar'>['data'] | null = null;

  barOptions: ChartConfiguration<'bar'>['options'] = {
    responsive: true,
    plugins: { legend: { display: false } },
    scales: { y: { beginAtZero: true } },
  };

  lineOptions: ChartConfiguration<'line'>['options'] = {
    responsive: true,
    plugins: { legend: { position: 'top' } },
    scales: { y: { beginAtZero: true } },
  };

  percentOptions: ChartConfiguration<'bar'>['options'] = {
    responsive: true,
    plugins: { legend: { display: false } },
    scales: { y: { beginAtZero: true, max: 1, ticks: { callback: (v) => (Number(v) * 100).toFixed(0) + '%' } } },
  };

  private apiKeySub?: Subscription;

  constructor(private analyticsService: AnalyticsService, private sseService: SseService) {}

  ngOnInit() {
    this.refresh();
    this.apiKeySub = this.sseService.onApiKeyChanged().subscribe(() => this.refresh());
  }

  ngOnDestroy() {
    this.apiKeySub?.unsubscribe();
  }

  refresh() {
    this.analyticsService.getAvgExecutionTime().subscribe(data => {
      this.execTimeData = {
        labels: data.map(d => d.type),
        datasets: [{
          data: data.map(d => d.avg_ms / 1000),
          backgroundColor: ['#0d6efd', '#198754', '#ffc107', '#dc3545', '#6c757d'],
          label: 'Avg Time (s)',
        }],
      };
    });

    this.analyticsService.getThroughput('minute').subscribe(data => {
      const labels = data.map(d => {
        const dt = new Date(d.time_bucket);
        return dt.getHours() + ':' + String(dt.getMinutes()).padStart(2, '0');
      });
      this.throughputData = {
        labels,
        datasets: [
          { data: data.map(d => Number(d.completed)), label: 'Completed', borderColor: '#198754', backgroundColor: 'rgba(25,135,84,.1)', fill: true },
          { data: data.map(d => Number(d.failed)), label: 'Failed', borderColor: '#dc3545', backgroundColor: 'rgba(220,53,69,.1)', fill: true },
        ],
      };
    });

    this.analyticsService.getFailureRate().subscribe(data => {
      this.failureData = {
        labels: data.map(d => d.type),
        datasets: [{
          data: data.map(d => Number(d.failure_rate)),
          backgroundColor: ['#dc3545', '#fd7e14', '#ffc107', '#0d6efd', '#6c757d'],
          label: 'Failure Rate',
        }],
      };
    });

    this.analyticsService.getQueueWaitDistribution().subscribe(data => {
      this.waitData = {
        labels: data.map(d => d.bucket),
        datasets: [{
          data: data.map(d => d.count),
          backgroundColor: '#0d6efd',
          label: 'Tasks',
        }],
      };
    });
  }
}
