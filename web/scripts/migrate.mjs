#!/usr/bin/env node
/**
 * Applies SQL files from db/migrations in name order, once each, tracked in schema_migrations.
 * Each file runs inside its own transaction. Never drops or rewrites existing data.
 *
 *   DATABASE_URL=postgres://... node scripts/migrate.mjs
 *   MIGRATIONS_DIR overrides the folder (default: ../db/migrations, or ./db/migrations in Docker).
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const here = path.dirname(fileURLToPath(import.meta.url));
const candidates = [process.env.MIGRATIONS_DIR, path.resolve(here, "../../db/migrations"), path.resolve(here, "../db/migrations")].filter(Boolean);
const dir = candidates.find((d) => existsSync(d));

if (!process.env.DATABASE_URL) {
  console.error("[migrate] DATABASE_URL is not set.");
  process.exit(1);
}
if (!dir) {
  console.error(`[migrate] migrations folder not found. Tried: ${candidates.join(", ")}`);
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

async function connectWithRetry(attempts = 20) {
  for (let i = 1; i <= attempts; i++) {
    try {
      await client.connect();
      return;
    } catch (err) {
      if (i === attempts) throw err;
      console.log(`[migrate] database not ready (${err.code ?? err.message}); retry ${i}/${attempts - 1} in 2s`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
}

try {
  await connectWithRetry();
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())`);
  // Serialise concurrent migrators (e.g. two containers starting together).
  await client.query("SELECT pg_advisory_lock(727001)");

  const applied = new Set((await client.query("SELECT name FROM schema_migrations")).rows.map((r) => r.name));
  const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
  let count = 0;
  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = readFileSync(path.join(dir, file), "utf8");
    console.log(`[migrate] applying ${file}`);
    await client.query("BEGIN");
    try {
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (name) VALUES ($1)", [file]);
      await client.query("COMMIT");
      count++;
    } catch (err) {
      await client.query("ROLLBACK");
      throw new Error(`${file}: ${err.message}`);
    }
  }
  console.log(count ? `[migrate] applied ${count} migration(s).` : "[migrate] database is up to date.");
} catch (err) {
  console.error(`[migrate] failed: ${err.message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
