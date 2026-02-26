import { Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { Task, TaskSubmitRequest, PaginatedResponse } from '../models/task.model';

@Injectable({ providedIn: 'root' })
export class TaskService {
  private baseUrl = '/api/tasks';

  constructor(private http: HttpClient) {}

  submitTask(request: TaskSubmitRequest): Observable<Task> {
    return this.http.post<Task>(this.baseUrl, request);
  }

  getTasks(params: Record<string, string | number | undefined>): Observable<PaginatedResponse<Task>> {
    let httpParams = new HttpParams();
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== '') {
        httpParams = httpParams.set(key, String(value));
      }
    }
    return this.http.get<PaginatedResponse<Task>>(this.baseUrl, { params: httpParams });
  }

  getTask(id: string): Observable<Task> {
    return this.http.get<Task>(`${this.baseUrl}/${id}`);
  }

  cancelTask(id: string): Observable<Task> {
    return this.http.post<Task>(`${this.baseUrl}/${id}/cancel`, {});
  }

  retryTask(id: string): Observable<Task> {
    return this.http.post<Task>(`${this.baseUrl}/${id}/retry`, {});
  }

  getDeadLetterQueue(): Observable<any[]> {
    return this.http.get<any[]>(`${this.baseUrl}/dlq`);
  }

  seed(): Observable<any> {
    return this.http.post('/api/seed', {});
  }

  getHealth(): Observable<any> {
    return this.http.get('/api/health');
  }
}
