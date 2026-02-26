import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { AvgExecutionTime, ThroughputData, FailureRate, QueueWaitBucket } from '../models/task.model';

@Injectable({ providedIn: 'root' })
export class AnalyticsService {
  private baseUrl = '/api/analytics';

  constructor(private http: HttpClient) {}

  getAvgExecutionTime(): Observable<AvgExecutionTime[]> {
    return this.http.get<AvgExecutionTime[]>(`${this.baseUrl}/execution-time`);
  }

  getThroughput(interval: string = 'minute'): Observable<ThroughputData[]> {
    return this.http.get<ThroughputData[]>(`${this.baseUrl}/throughput?interval=${interval}`);
  }

  getFailureRate(): Observable<FailureRate[]> {
    return this.http.get<FailureRate[]>(`${this.baseUrl}/failure-rate`);
  }

  getQueueWaitDistribution(): Observable<QueueWaitBucket[]> {
    return this.http.get<QueueWaitBucket[]>(`${this.baseUrl}/queue-wait`);
  }
}
