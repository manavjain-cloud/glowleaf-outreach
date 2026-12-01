/** Applies pending SQL migrations to DATABASE_URL (Neon) or the local PGlite store. */
import { createDb } from "../src/server/db/adapter";
import { runMigrations } from "../src/server/db/migrate";

async function main() {
  const db = await createDb(process.env.DATABASE_URL);
  console.log(`Migrating ${db.kind === "pg" ? "PostgreSQL (DATABASE_URL)" : "local PGlite store"}…`);
  const applied = await runMigrations(db);
  console.log(applied.length ? `Applied: ${applied.join(", ")}` : "Already up to date.");
  await db.close();
}
main().catch((err) => {
  console.error("Migration failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
