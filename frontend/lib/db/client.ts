import 'server-only';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { getServerEnv } from '../server/env';
import * as schema from './schema';

let _db: PostgresJsDatabase<typeof schema> | null = null;

export function getDb(): PostgresJsDatabase<typeof schema> {
  if (_db) return _db;
  const url = getServerEnv().DATABASE_URL;
  if (!url) throw new Error('DATABASE_URL is not configured');
  // Transaction-mode poolers, such as Supabase's, do not support prepared statements.
  _db = drizzle(postgres(url, { prepare: false }), { schema });
  return _db;
}

export { schema };
