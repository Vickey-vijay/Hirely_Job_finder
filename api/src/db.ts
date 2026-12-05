import { mkdirSync, readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";

/** Minimal database surface. Production uses `pg`; tests use PGlite (real Postgres in WASM). */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
  exec(sql: string): Promise<void>;
  close(): Promise<void>;
  /**
   * Runs fn on ONE connection inside BEGIN/COMMIT. A throw rolls everything back. Nested calls reuse the
   * outer transaction. Plain query() on a pool may use another connection, so money paths must use this.
   */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
}

export function createPgDb(connectionString: string): Db {
  const pool = new pg.Pool({ connectionString, max: 5 });
  // An idle client can drop when PostgreSQL restarts. Without a listener that is an uncaught exception and the API crashes.
  pool.on("error", (e) => console.error("pg pool idle client error:", e.message));
  const base: Db = {
    async query<T>(sql: string, params?: unknown[]) {
      return (await pool.query(sql, params)).rows as T[];
    },
    async exec(sql) { await pool.query(sql); },
    close: () => pool.end(),
    async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const tx: Db = {
          async query<R>(sql: string, params?: unknown[]) { return (await client.query(sql, params)).rows as R[]; },
          async exec(sql) { await client.query(sql); },
          close: async () => {},
          transaction: (inner) => inner(tx), // re-entrant: nested work joins this transaction
        };
        const out = await fn(tx);
        await client.query("commit");
        return out;
      } catch (e) {
        await client.query("rollback").catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
  };
  return base;
}

/** PGlite transaction, with the same re-entrant Db surface as the pool version. */
export function pgliteTransaction<T>(pg: { transaction: <R>(cb: (tx: { query: (q: string, p?: unknown[]) => Promise<{ rows: unknown[] }>; exec: (q: string) => Promise<unknown> }) => Promise<R>) => Promise<R> }, fn: (tx: Db) => Promise<T>): Promise<T> {
  return pg.transaction(async (raw) => {
    const tx: Db = {
      async query<R>(sql: string, params?: unknown[]) { return (await raw.query(sql, params)).rows as R[]; },
      async exec(sql) { await raw.exec(sql); },
      close: async () => {},
      transaction: (inner) => inner(tx),
    };
    return fn(tx);
  });
}

/**
 * Zero-setup development database: a real Postgres engine (PGlite, WASM) stored in a local folder.
 * Used only when DATABASE_URL is empty and NODE_ENV is not production, so Google/email login
 * work immediately after `npm run dev` with no Docker and no installed Postgres.
 */
export async function createEmbeddedDb(dir: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  mkdirSync(dir, { recursive: true });
  const pg = new PGlite(dir);
  await pg.waitReady;
  return {
    async query<T>(sql: string, params?: unknown[]) { return (await pg.query<T>(sql, params)).rows as T[]; },
    async exec(sql) { await pg.exec(sql); },
    close: () => pg.close(),
    transaction: <T,>(fn: (tx: Db) => Promise<T>) => pgliteTransaction(pg, fn),
  };
}

/** Applies any new `migrations/*.sql` files in name order, each in a transaction, and records them. */
export async function migrate(db: Db, dir = fileURLToPath(new URL("../migrations/", import.meta.url))) {
  await db.exec("create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())");
  const done = new Set((await db.query<{ name: string }>("select name from schema_migrations")).map((r) => r.name));
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    if (done.has(f)) continue;
    const sql = readFileSync(dir + f, "utf8");
    await db.exec(`begin;\n${sql}\ninsert into schema_migrations (name) values ('${f.replace(/'/g, "''")}');\ncommit;`);
    console.log(`migration applied: ${f}`);
  }
}
