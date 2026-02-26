import { Component, OnInit } from '@angular/core';
import { RouterOutlet, RouterLink, RouterLinkActive } from '@angular/router';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { SseService } from './core/services/sse.service';
import { API_KEYS } from './core/models/task.model';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, RouterLink, RouterLinkActive, CommonModule, FormsModule],
  template: `
    <div class="app-shell">
      <nav class="navbar">
        <div class="nav-brand">Task Engine</div>
        <div class="nav-links">
          <a routerLink="/dashboard" routerLinkActive="active">Dashboard</a>
          <a routerLink="/tasks" routerLinkActive="active">Tasks</a>
          <a routerLink="/analytics" routerLinkActive="active">Analytics</a>
        </div>
        <div class="nav-right">
          <label>API Key:
            <select [(ngModel)]="selectedApiKey" (ngModelChange)="onApiKeyChange($event)">
              <option *ngFor="let k of apiKeys" [value]="k.key">{{ k.name }}</option>
            </select>
          </label>
        </div>
      </nav>
      <main class="content">
        <router-outlet />
      </main>
    </div>
  `,
  styles: [`
    .app-shell { min-height: 100vh; background: #f5f6fa; }
    .navbar {
      display: flex; align-items: center; justify-content: space-between;
      padding: 0 24px; height: 56px; background: #1a1a2e; color: #fff;
    }
    .nav-brand { font-size: 18px; font-weight: 700; letter-spacing: 1px; }
    .nav-links { display: flex; gap: 8px; }
    .nav-links a {
      color: #aaa; text-decoration: none; padding: 8px 16px; border-radius: 6px;
      font-size: 14px; font-weight: 500; transition: all .2s;
    }
    .nav-links a:hover { color: #fff; background: rgba(255,255,255,.1); }
    .nav-links a.active { color: #fff; background: rgba(255,255,255,.15); }
    .nav-right { display: flex; align-items: center; gap: 8px; }
    .nav-right label { color: #aaa; font-size: 13px; }
    .nav-right select {
      background: #16213e; color: #fff; border: 1px solid #444; border-radius: 4px;
      padding: 4px 8px; font-size: 13px;
    }
    .content { padding: 24px; max-width: 1400px; margin: 0 auto; }
  `]
})
export class AppComponent implements OnInit {
  apiKeys = API_KEYS;
  selectedApiKey = localStorage.getItem('apiKey') || 'client-test-key-999';

  constructor(private sseService: SseService) {}

  ngOnInit() {
    localStorage.setItem('apiKey', this.selectedApiKey);
    this.sseService.connect();
  }

  onApiKeyChange(key: string) {
    localStorage.setItem('apiKey', key);
    this.sseService.disconnect();
    this.sseService.connect();
    this.sseService.notifyApiKeyChanged();
  }
}
