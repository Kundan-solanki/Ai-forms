import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDbConfigured, pool, query } from '../config/db.js';

const EXPECTED_TABLES = [
  'tenants',
  'users',
  'refresh_tokens',
  'invites',
  'forms',
  'form_versions',
  'contacts',
  'entries',
  'drafts',
  'templates',
  'webhooks',
  'webhook_deliveries',
  'api_keys',
  'otp_challenges',
  'form_events',
  'activity_log',
  'rate_limit_counters',
  'background_jobs',
  'ai_generation_logs',
];

export async function runSchemaMigration(): Promise<{ tables: string[] }> {
  if (!isDbConfigured()) {
    throw new Error('DATABASE_URL is not configured in backend/.env');
  }

  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const schemaPath = path.resolve(__dirname, 'schema.sql');
  const sql = await fs.readFile(schemaPath, 'utf8');

  await pool.query(sql);

  const { rows } = await query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
  );
  return { tables: rows.map((r) => r.tablename) };
}

export async function checkDatabaseTables(): Promise<{
  connected: boolean;
  existing: string[];
  missing: string[];
}> {
  if (!isDbConfigured()) {
    return { connected: false, existing: [], missing: EXPECTED_TABLES };
  }

  const { rows } = await query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename`
  );
  const existing = rows.map((r) => r.tablename);
  const existingSet = new Set(existing);
  const missing = EXPECTED_TABLES.filter((t) => !existingSet.has(t));
  return { connected: true, existing, missing };
}

const isDirectRun =
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isDirectRun) {
  const checkOnly = process.argv.includes('--check');

  (async () => {
    try {
      if (checkOnly) {
        const status = await checkDatabaseTables();
        console.log('[DB Check]', JSON.stringify(status, null, 2));
        process.exit(status.connected && status.missing.length === 0 ? 0 : 1);
      } else {
        const result = await runSchemaMigration();
        console.log(`[DB Migrate] Applied schema.sql. Tables (${result.tables.length}):`, result.tables.join(', '));
        process.exit(0);
      }
    } catch (err) {
      console.error('[DB Error]', err instanceof Error ? err.message : err);
      process.exit(1);
    } finally {
      if (isDbConfigured()) {
        await pool.end().catch(() => {});
      }
    }
  })();
}
