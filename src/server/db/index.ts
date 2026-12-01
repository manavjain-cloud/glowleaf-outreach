import "server-only";
import { createDb, type Db } from "./adapter";
import { runMigrations } from "./migrate";

/**
 * Process-wide database handle.
 * - DATABASE_URL=postgres(ql)://…  → Neon (or any PostgreSQL) through `pg`
 * - DATABASE_URL unset or pglite:… → embedded PGlite (local demo only; refused on Vercel)
 */
const globalForDb = globalThis as unknown as { __glowleafDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  if (!globalForDb.__glowleafDb) {
    globalForDb.__glowleafDb = (async () => {
      const db = await createDb(process.env.DATABASE_URL);
      // The embedded database migrates itself. Neon is migrated explicitly with `npm run db:migrate`.
      if (db.kind === "pglite") await runMigrations(db);
      return db;
    })().catch((err) => {
      globalForDb.__glowleafDb = undefined;
      throw err;
    });
  }
  return globalForDb.__glowleafDb;
}

export type { Db, Queryable } from "./adapter";
