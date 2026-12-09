// Demo helper: alter one audit record in the middle of the chain, bypassing the append-only
// trigger, so the integrity check has something to find.
// Needs a PostgreSQL superuser. DATABASE_URL defaults to the compose demo database.
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// pg is a dependency of the store package only; resolve it from there.
const pg = createRequire(join(root, "packages/store-postgres/package.json"))("pg");

const url =
  process.env.DATABASE_URL ?? "postgres://postgres:demo-only-password@localhost:5432/infra_plane";
const client = new pg.Client({ connectionString: url });

try {
  await client.connect();
  await client.query("BEGIN");
  const rows = await client.query(
    "SELECT id, seq FROM records WHERE type = 'audit' AND seq IS NOT NULL ORDER BY seq",
  );
  if (rows.rowCount < 3) {
    throw new Error(`need at least 3 audit records, found ${rows.rowCount}; use the demo first`);
  }
  const target = rows.rows[Math.floor(rows.rowCount / 2)];
  await client.query("ALTER TABLE records DISABLE TRIGGER ALL");
  await client.query(
    `UPDATE records SET body = jsonb_set(body, '{reason}', '"tampered"') WHERE type = 'audit' AND id = $1`,
    [target.id],
  );
  await client.query("ALTER TABLE records ENABLE TRIGGER ALL");
  await client.query("COMMIT");
  console.log(
    `changed audit record seq ${target.seq} (of ${rows.rowCount}); run the integrity check`,
  );
} catch (err) {
  await client.query("ROLLBACK").catch(() => undefined);
  console.error(`tamper failed: ${err instanceof Error ? err.message : err}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
