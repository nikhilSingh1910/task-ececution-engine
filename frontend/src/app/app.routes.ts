import { Routes } from '@angular/router';
import { DashboardComponent } from './features/dashboard/dashboard.component';
import { TaskManagementComponent } from './features/task-management/task-management.component';
import { AnalyticsComponent } from './features/analytics/analytics.component';

export const routes: Routes = [
  { path: '', redirectTo: 'dashboard', pathMatch: 'full' },
  { path: 'dashboard', component: DashboardComponent },
  { path: 'tasks', component: TaskManagementComponent },
  { path: 'analytics', component: AnalyticsComponent },
];
