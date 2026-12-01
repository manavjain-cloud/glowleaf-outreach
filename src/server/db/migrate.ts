import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import type { Db } from "./adapter";

/** Migration versions this build expects (used by the readiness check on Neon). */
export const EXPECTED_MIGRATIONS = ["001_init"] as const;

export async function runMigrations(db: Db, dir = path.join(/* turbopackIgnore: true */ process.cwd(), "migrations")): Promise<string[]> {
  await db.query(
    "create table if not exists schema_migrations (version text primary key, applied_at timestamptz not null default now())",
  );
  const applied = new Set(
    (await db.query<{ version: string }>("select version from schema_migrations")).rows.map((r) => r.version),
  );
  const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
  const newlyApplied: string[] = [];
  for (const file of files) {
    const version = file.replace(/\.sql$/, "");
    if (applied.has(version)) continue;
    const sql = await readFile(path.join(dir, file), "utf8");
    await db.tx(async (q) => {
      // Statements are executed one by one (pg's extended protocol does not take multi-statement strings with params).
      for (const statement of splitSql(sql)) await q.query(statement);
      await q.query("insert into schema_migrations (version) values ($1)", [version]);
    });
    newlyApplied.push(version);
  }
  return newlyApplied;
}

export async function pendingMigrations(db: Db): Promise<string[]> {
  try {
    const rows = (await db.query<{ version: string }>("select version from schema_migrations")).rows;
    const applied = new Set(rows.map((r) => r.version));
    return EXPECTED_MIGRATIONS.filter((v) => !applied.has(v));
  } catch {
    return [...EXPECTED_MIGRATIONS];
  }
}

/** Splits a migration file on top-level semicolons, keeping $$-quoted function bodies intact. */
export function splitSql(sql: string): string[] {
  const out: string[] = [];
  let buf = "";
  let inDollar = false;
  const lines = sql.replace(/\r\n/g, "\n").split("\n");
  for (const raw of lines) {
    const code = inDollar ? raw : raw.replace(/--.*$/, "");
    buf += code + "\n";
    if (((code.match(/\$\$/g) ?? []).length) % 2 === 1) inDollar = !inDollar;
    if (!inDollar && /;\s*$/.test(code)) {
      const stmt = buf.trim().replace(/;\s*$/, "");
      if (stmt) out.push(stmt);
      buf = "";
    }
  }
  if (buf.trim()) out.push(buf.trim());
  return out;
}
