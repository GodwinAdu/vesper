/**
 * Vesper's data: PostgreSQL when there's a DATABASE_URL, else a SQLite file for trying things out.
 *
 * Queries are written once, for both: `?` for values, text for times (ISO). What Vesper remembers
 * about people is in Kernova's memory, not here (lib/memory.ts).
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Row = Record<string, any>;

export interface Queries {
  all<T = Row>(sql: string, ...values: unknown[]): Promise<T[]>;
  get<T = Row>(sql: string, ...values: unknown[]): Promise<T | undefined>;
  /** How many rows it changed */
  run(sql: string, ...values: unknown[]): Promise<number>;
}

interface Db extends Queries {
  /** All of `work` or none of it. Inside, use the `tx` it is given */
  transaction<T>(work: (tx: Queries) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', mood TEXT NOT NULL DEFAULT 'fun',
  created_at TEXT NOT NULL, seen_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS chats (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', answering_until TEXT,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS chats_user ON chats (user_id, updated_at);
CREATE TABLE IF NOT EXISTS messages (
  seq {serial}, id TEXT NOT NULL UNIQUE, chat_id TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL,
  mood TEXT NOT NULL DEFAULT '', failed INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL,
  picture TEXT, seen TEXT, kind TEXT NOT NULL DEFAULT 'answer');
CREATE INDEX IF NOT EXISTS messages_chat ON messages (chat_id, seq);
CREATE TABLE IF NOT EXISTS codes (
  seq {serial}, phone TEXT NOT NULL, sent INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS codes_phone ON codes (phone, created_at);
CREATE TABLE IF NOT EXISTS answers (
  seq {serial}, user_id TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS answers_user ON answers (user_id, created_at);
CREATE TABLE IF NOT EXISTS uses (
  seq {serial}, user_id TEXT NOT NULL, kind TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS uses_user ON uses (user_id, kind, created_at);
CREATE TABLE IF NOT EXISTS drawings (
  id TEXT PRIMARY KEY, user_id TEXT NOT NULL, chat_id TEXT NOT NULL, prompt TEXT NOT NULL, type TEXT NOT NULL,
  image TEXT NOT NULL, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS drawings_chat ON drawings (chat_id);
CREATE TABLE IF NOT EXISTS telegram_links (
  telegram_id TEXT PRIMARY KEY, user_id TEXT NOT NULL, chat_id TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS whatsapp_chats (
  user_id TEXT PRIMARY KEY, chat_id TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events_seen (
  id TEXT PRIMARY KEY, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS telegram_updates (
  update_id TEXT PRIMARY KEY, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS briefings (
  user_id TEXT PRIMARY KEY, topics TEXT NOT NULL, hour INTEGER NOT NULL, channel TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  last_sent_on TEXT, tries INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS briefings_due ON briefings (active, hour);
CREATE TABLE IF NOT EXISTS shares (
  token TEXT PRIMARY KEY, chat_id TEXT NOT NULL UNIQUE, user_id TEXT NOT NULL, upto_seq INTEGER NOT NULL,
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
`;

/** Columns added after a table was first made: added to older databases when they open */
const ADDED: Array<[table: string, column: string, type: string]> = [
  ['messages', 'picture', 'TEXT'],
  ['messages', 'seen', 'TEXT'],
  ['messages', 'kind', "TEXT NOT NULL DEFAULT 'answer'"],
];
const schemaFor = (serial: string) => SCHEMA.replaceAll('{serial}', serial).split(';').map(s => s.trim()).filter(Boolean);

function queries(all: (sql: string, values: unknown[]) => Promise<Row[]>, run: Queries['run']): Queries {
  return {
    all: async (sql, ...values) => await all(sql, values) as any,
    get: async (sql, ...values) => (await all(sql, values))[0] as any,
    run,
  };
}

async function openPostgres(url: string): Promise<Db> {
  const { default: pg } = await import('pg');
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  // A connection that drops while idle is replaced; without a listener it would stop the app
  pool.on('error', err => console.error('[db]', err.message));
  const numbered = (sql: string) => { let n = 0; return sql.replace(/\?/g, () => `$${++n}`); };
  const on = (client: { query(sql: string, values: unknown[]): Promise<{ rows: Row[]; rowCount: number | null }> }) => queries(
    async (sql, values) => (await client.query(numbered(sql), values)).rows,
    async (sql, ...values) => (await client.query(numbered(sql), values)).rowCount ?? 0,
  );
  const transaction: Db['transaction'] = async (work) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(on(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  };
  await transaction(async tx => {
    // The web app and the agent server can start together: one of them makes the tables
    await tx.all('SELECT pg_advisory_xact_lock(7203115)');
    for (const statement of schemaFor('SERIAL PRIMARY KEY')) await tx.run(statement);
    for (const [table, column, type] of ADDED) await tx.run(`ALTER TABLE ${table} ADD COLUMN IF NOT EXISTS ${column} ${type}`);
  });
  return { ...on(pool), transaction, close: () => pool.end() };
}

async function openSqlite(path: string): Promise<Db> {
  const { default: Database } = await import('better-sqlite3');
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const file = new Database(path);
  file.pragma('busy_timeout = 5000');
  file.pragma('journal_mode = WAL');
  for (const statement of schemaFor('INTEGER PRIMARY KEY AUTOINCREMENT')) file.exec(statement);
  for (const [table, column, type] of ADDED) {
    const has = (file.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name: string }>).some(c => c.name === column);
    if (!has) file.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }

  // One connection: a query from elsewhere must not land in the middle of a transaction
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const turn = last.then(work, work);
    last = turn.catch(() => {});
    return turn;
  };
  const now = queries(
    async (sql, values) => file.prepare(sql).all(...values) as Row[],
    async (sql, ...values) => file.prepare(sql).run(...values).changes,
  );
  return {
    ...queries((sql, values) => inTurn(() => now.all(sql, ...values)), (sql, ...values) => inTurn(() => now.run(sql, ...values))),
    transaction: work => inTurn(async () => {
      file.exec('BEGIN IMMEDIATE');
      try {
        const result = await work(now);
        file.exec('COMMIT');
        return result;
      } catch (err) {
        file.exec('ROLLBACK');
        throw err;
      }
    }),
    close: async () => { file.close(); },
  };
}

function open(): Promise<Db> {
  if (process.env.DATABASE_URL) return openPostgres(process.env.DATABASE_URL);
  if (process.env.NODE_ENV === 'production' && !process.env.SQLITE_PATH) {
    // A file on the server can vanish with the next deploy, and the chats with it
    return Promise.reject(new Error('Set DATABASE_URL: Vesper needs a PostgreSQL database in production.'));
  }
  return openSqlite(process.env.SQLITE_PATH || './kernova-data/vesper.db');
}

// Next.js reloads modules while developing: keep one connection
const shared = globalThis as { __vesperDb?: Promise<Db> };
const current = (): Promise<Db> => {
  shared.__vesperDb ??= open().catch(err => { shared.__vesperDb = undefined; throw err; });
  return shared.__vesperDb;
};
const inside = new AsyncLocalStorage<true>();
const outside = async () => {
  if (inside.getStore()) throw new Error('Inside a transaction, use the tx it gives you');
  return current();
};

export const db: Db = {
  all: async (sql, ...values) => (await outside()).all(sql, ...values) as any,
  get: async (sql, ...values) => (await outside()).get(sql, ...values) as any,
  run: async (sql, ...values) => (await outside()).run(sql, ...values),
  transaction: async work => (await outside()).transaction(tx => inside.run(true, () => work(tx))),
  close: async () => { const open = shared.__vesperDb; shared.__vesperDb = undefined; await (await open)?.close(); },
};

export const now = () => new Date().toISOString();
export const ago = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
export const newId = (kind: string) => `${kind}_${crypto.randomUUID().replaceAll('-', '')}`;
