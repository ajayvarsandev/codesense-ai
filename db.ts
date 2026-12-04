import 'dotenv/config';
import pg from 'pg';

const connectionString = process.env.DATABASE_URL?.trim();
let pool: pg.Pool | undefined;
let initialization: Promise<void> | undefined;

function createPool(url: string) {
  const host = new URL(url).hostname;
  const isSupabase = host.endsWith('.supabase.co') || host.endsWith('.pooler.supabase.com');
  const database = new pg.Pool({
    connectionString: url,
    ssl: isSupabase || undefined,
    connectionTimeoutMillis: 10000,
  });
  database.on('error', error => {
    console.error('Idle PostgreSQL connection failed:', error.message);
  });
  return database;
}

export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(sql: string, params?: unknown[]) {
  if (!connectionString) throw new Error('DATABASE_URL is required');
  pool ??= createPool(connectionString);

  initialization ??= pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255) UNIQUE NOT NULL,
      password VARCHAR(255),
      google_id VARCHAR(255) UNIQUE,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    );
  `).then(() => undefined).catch(error => {
    initialization = undefined;
    throw error;
  });

  await initialization;
  return pool.query<T>(sql, params);
}
