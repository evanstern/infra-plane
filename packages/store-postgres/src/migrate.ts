// Applies migrations/*.sql in filename order, once each, recorded in schema_migrations.
// Each migration runs in its own transaction; any failure throws and leaves it unapplied.
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

// src/ and dist/ both sit one level below the package root, where migrations/ ships.
const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations/", import.meta.url));

export async function migrate(connectionString: string): Promise<string[]> {
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith(".sql")).sort();
  const client = new pg.Client({ connectionString });
  await client.connect();
  const applied: string[] = [];
  try {
    await client.query(
      "CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    for (const file of files) {
      const sql = await readFile(new URL(file, `file://${MIGRATIONS_DIR}`), "utf8");
      await client.query("BEGIN");
      try {
        // Serialise concurrent migrators; the lock releases at COMMIT or ROLLBACK.
        await client.query("SELECT pg_advisory_xact_lock(7002, 1)");
        const done = await client.query("SELECT 1 FROM schema_migrations WHERE name = $1", [file]);
        if (done.rowCount === 0) {
          await client.query(sql);
          await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
          applied.push(file);
        }
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK");
        throw err;
      }
    }
  } finally {
    await client.end();
  }
  return applied;
}
