import { getPool } from '../db/connection';

class AnalyticsService {
  async getAvgExecutionTime(clientId?: string): Promise<any[]> {
    const pool = getPool();
    const clientFilter = clientId ? ' AND client_id = ?' : '';
    const params = clientId ? [clientId] : [];
    const [rows] = await pool.query(`
      SELECT
        type,
        ROUND(AVG(TIMESTAMPDIFF(MICROSECOND, started_at, completed_at)) / 1000) AS avg_ms,
        ROUND(MIN(TIMESTAMPDIFF(MICROSECOND, started_at, completed_at)) / 1000) AS min_ms,
        ROUND(MAX(TIMESTAMPDIFF(MICROSECOND, started_at, completed_at)) / 1000) AS max_ms,
        COUNT(*) as count
      FROM tasks
      WHERE status = 'completed' AND started_at IS NOT NULL AND completed_at IS NOT NULL${clientFilter}
      GROUP BY type
      ORDER BY avg_ms DESC
    `, params) as any;
    return rows;
  }

  async getThroughput(interval: string = 'hour', clientId?: string): Promise<any[]> {
    const pool = getPool();

    let dateFormat: string;
    switch (interval) {
      case 'minute':
        dateFormat = '%Y-%m-%d %H:%i:00';
        break;
      case 'day':
        dateFormat = '%Y-%m-%d 00:00:00';
        break;
      case 'hour':
      default:
        dateFormat = '%Y-%m-%d %H:00:00';
        break;
    }

    const clientFilter = clientId ? ' AND client_id = ?' : '';
    const params: any[] = [dateFormat];
    if (clientId) params.push(clientId);

    const [rows] = await pool.query(`
      SELECT
        DATE_FORMAT(completed_at, ?) AS time_bucket,
        SUM(CASE WHEN status = 'completed' THEN 1 ELSE 0 END) AS completed,
        SUM(CASE WHEN status IN ('failed', 'dead_lettered') THEN 1 ELSE 0 END) AS failed
      FROM tasks
      WHERE completed_at IS NOT NULL${clientFilter}
      GROUP BY time_bucket
      ORDER BY time_bucket ASC
      LIMIT 100
    `, params) as any;
    return rows;
  }

  async getFailureRate(clientId?: string): Promise<any[]> {
    const pool = getPool();
    const clientFilter = clientId ? ' AND client_id = ?' : '';
    const params = clientId ? [clientId] : [];
    const [rows] = await pool.query(`
      SELECT
        type,
        COUNT(*) as total,
        SUM(CASE WHEN status IN ('failed', 'dead_lettered') THEN 1 ELSE 0 END) AS failed,
        ROUND(
          SUM(CASE WHEN status IN ('failed', 'dead_lettered') THEN 1 ELSE 0 END) / COUNT(*),
          3
        ) AS failure_rate
      FROM tasks
      WHERE status IN ('completed', 'failed', 'dead_lettered')${clientFilter}
      GROUP BY type
      ORDER BY failure_rate DESC
    `, params) as any;
    return rows;
  }

  async getQueueWaitDistribution(clientId?: string): Promise<any[]> {
    const pool = getPool();
    const clientFilter = clientId ? ' AND client_id = ?' : '';
    const params = clientId ? [clientId] : [];
    const [rows] = await pool.query(`
      SELECT
        CASE
          WHEN wait_seconds <= 5 THEN '0-5s'
          WHEN wait_seconds <= 15 THEN '5-15s'
          WHEN wait_seconds <= 30 THEN '15-30s'
          WHEN wait_seconds <= 60 THEN '30-60s'
          ELSE '60s+'
        END AS bucket,
        COUNT(*) as count
      FROM (
        SELECT TIMESTAMPDIFF(SECOND, created_at, started_at) AS wait_seconds
        FROM tasks
        WHERE started_at IS NOT NULL AND created_at IS NOT NULL${clientFilter}
      ) AS waits
      GROUP BY bucket
      ORDER BY FIELD(bucket, '0-5s', '5-15s', '15-30s', '30-60s', '60s+')
    `, params) as any;
    return rows;
  }

  async getOverview(clientId?: string): Promise<any> {
    const pool = getPool();
    const where = clientId ? 'WHERE client_id = ?' : '';
    const params = clientId ? [clientId] : [];
    const [rows] = await pool.query(`
      SELECT
        status,
        COUNT(*) as count
      FROM tasks
      ${where}
      GROUP BY status
    `, params) as any;

    const statusCounts: Record<string, number> = {};
    for (const row of rows) {
      statusCounts[row.status] = row.count;
    }
    return statusCounts;
  }
}

export const analyticsService = new AnalyticsService();
