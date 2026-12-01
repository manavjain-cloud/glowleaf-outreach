/**
 * Minimal database abstraction shared by the Neon (pg) and PGlite adapters.
 * Business code only ever sees `Queryable` / `Db`, so the same SQL runs in production,
 * the local demo and the test-suite.
 */
export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface Db extends Queryable {
  kind: "pg" | "pglite";
  /** Run `fn` inside a single transaction. Rolls back on throw. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

class Mutex {
  private last: Promise<void> = Promise.resolve();
  async run<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const next = new Promise<void>((r) => (release = r));
    const prev = this.last;
    this.last = prev.then(() => next);
    await prev;
    try {
      return await fn();
    } finally {
      release();
    }
  }
}

export async function createPgliteDb(dataDir: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (!dataDir.startsWith("memory://")) {
    const { mkdirSync } = await import("node:fs");
    const { dirname } = await import("node:path");
    mkdirSync(dirname(dataDir), { recursive: true });
  }
  // 1082 = date, 1700 = numeric: keep as strings to avoid timezone and float surprises.
  const pg = await PGlite.create(dataDir, {
    parsers: { 1082: (v: string) => v, 1700: (v: string) => v },
  });
  // PGlite is a single session: serialise every top-level statement and transaction so
  // that an outside query can never interleave with an open transaction.
  const mutex = new Mutex();
  const wrap = (exec: { query: typeof pg.query }): Queryable => ({
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await exec.query<T>(sql, params as never[]);
      return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
    },
  });
  const direct = wrap(pg);
  return {
    kind: "pglite",
    query: (sql, params) => mutex.run(() => direct.query(sql, params)),
    tx: (fn) => mutex.run(() => pg.transaction(async (t) => fn(wrap(t as never)))),
    close: () => pg.close(),
  };
}

export async function createPgDb(connectionString: string): Promise<Db> {
  const pgmod = await import("pg");
  const pg = pgmod.default ?? pgmod;
  pg.types.setTypeParser(1082, (v: string) => v);
  const pool = new pg.Pool({
    connectionString,
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  return {
    kind: "pg",
    async query<T>(sql: string, params: unknown[] = []) {
      const r = await pool.query(sql, params);
      return { rows: r.rows as T[], rowCount: r.rowCount ?? 0 };
    },
    async tx<T>(fn: (q: Queryable) => Promise<T>) {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const q: Queryable = {
          async query<R>(sql: string, params: unknown[] = []) {
            const r = await client.query(sql, params);
            return { rows: r.rows as R[], rowCount: r.rowCount ?? 0 };
          },
        };
        const result = await fn(q);
        await client.query("commit");
        return result;
      } catch (err) {
        await client.query("rollback").catch(() => undefined);
        throw err;
      } finally {
        client.release();
      }
    },
    close: () => pool.end(),
  };
}

export async function createDb(url: string | undefined): Promise<Db> {
  const value = (url ?? "").trim();
  if (/^postgres(ql)?:\/\//i.test(value)) return createPgDb(value);
  if (process.env.VERCEL) {
    throw new Error("DATABASE_URL must point to Neon PostgreSQL in deployed environments.");
  }
  const dataDir = value.startsWith("pglite:") ? value.slice("pglite:".length) : "./.data/pglite";
  return createPgliteDb(dataDir || "memory://");
}
