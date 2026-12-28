import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { env } from './env.js';

export const pool = new Pool({
  connectionString: env.DATABASE_URL || undefined,
  max: 10,
  idleTimeoutMillis: 15_000,
  connectionTimeoutMillis: 10_000,
  keepAlive: true,
  ssl:
    env.NODE_ENV === 'production'
      ? { rejectUnauthorized: false }
      : undefined,
});

// Prevent unhandled 'error' events on idle pg clients (e.g. Neon scale-to-zero or Wi-Fi blips)
pool.on('error', (err) => {
  console.warn('[Postgres Pool warning]', err.message);
});

export function isDbConfigured(): boolean {
  return Boolean(env.DATABASE_URL.trim());
}

/**
 * Parameterized query helper enforcing explicit tenant scoping when running tenant queries.
 */
export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  if (!isDbConfigured()) {
    throw new Error('DATABASE_URL is not configured in backend/.env');
  }
  return pool.query<T>(text, params);
}

/**
 * Runs work inside a PostgreSQL transaction (used for company registration, form publishing, submissions).
 */
export async function withTransaction<T>(
  fn: (client: PoolClient) => Promise<T>
): Promise<T> {
  if (!isDbConfigured()) {
    throw new Error('DATABASE_URL is not configured in backend/.env');
  }
  const client = await pool.connect();
  const onClientError = (err: Error) => {
    console.warn('[Postgres Client warning]', err.message);
  };
  client.on('error', onClientError);
  let txError = false;
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    txError = true;
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.off('error', onClientError);
    client.release(txError);
  }
}

/**
 * Enforces mandatory tenant_id context for every tenant-scoped query helper.
 */
export async function tenantQuery<T extends QueryResultRow = QueryResultRow>(
  tenantId: string,
  text: string,
  params: unknown[] = []
): Promise<QueryResult<T>> {
  if (!tenantId) {
    throw new Error('Tenant isolation error: missing tenantId context');
  }
  return query<T>(text, [tenantId, ...params]);
}
