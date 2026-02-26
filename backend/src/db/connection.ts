import mysql from 'mysql2/promise';
import fs from 'fs';
import path from 'path';
import { config } from '../config';
import { logger } from '../logger';

let pool: mysql.Pool;

export function getPool(): mysql.Pool {
  if (!pool) {
    throw new Error('Database pool not initialized. Call initialize() first.');
  }
  return pool;
}

export async function initialize(): Promise<void> {
  pool = mysql.createPool({
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    database: config.DB_NAME,
    waitForConnections: true,
    connectionLimit: 20,
    queueLimit: 0,
    multipleStatements: true,
  });

  // Test connection
  const connection = await pool.getConnection();
  logger.info({ host: config.DB_HOST, database: config.DB_NAME }, 'Database connected');
  connection.release();
}

export async function runMigrations(): Promise<void> {
  const migrationPath = path.join(__dirname, 'migrations', '001_initial.sql');
  const sql = fs.readFileSync(migrationPath, 'utf-8');

  const connection = await pool.getConnection();
  try {
    await connection.query(sql);
    logger.info('Database migrations applied');
  } finally {
    connection.release();
  }
}

export async function close(): Promise<void> {
  if (pool) {
    await pool.end();
    logger.info('Database pool closed');
  }
}
