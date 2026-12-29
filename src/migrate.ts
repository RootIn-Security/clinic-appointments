import { readdir, readFile } from "node:fs/promises";
import type pg from "pg";
import { database } from "./config.ts";
import { createPool } from "./db.ts";
import { hashPassword } from "./passwords.ts";

const folder = new URL("../migrations/", import.meta.url);

/** Applies new migrations in order. Safe to run from several places at once. */
export async function migrate(pool: pg.Pool): Promise<string[]> {
  const client = await pool.connect();
  const applied: string[] = [];
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(727001)");
    await client.query(
      "CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    const { rows } = await client.query<{ name: string }>("SELECT name FROM migrations");
    const done = new Set(rows.map((row) => row.name));
    for (const name of (await readdir(folder)).filter((file) => file.endsWith(".sql")).sort()) {
      if (done.has(name)) continue;
      await client.query(await readFile(new URL(name, folder), "utf8"));
      await client.query("INSERT INTO migrations (name) VALUES ($1)", [name]);
      applied.push(name);
    }
    await client.query("COMMIT");
    return applied;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

/** Creates the first staff account. Does nothing once any account exists. */
export async function createFirstStaff(pool: pg.Pool, email: string, password: string): Promise<boolean> {
  if (password.length < 12) throw new Error("STAFF_PASSWORD must be at least 12 characters");
  const { rowCount } = await pool.query(
    "INSERT INTO staff (email, password_hash) SELECT $1, $2 WHERE NOT EXISTS (SELECT 1 FROM staff) ON CONFLICT DO NOTHING",
    [email.trim().toLowerCase(), await hashPassword(password)],
  );
  return rowCount === 1;
}

/** Brings the database up to date, and creates the first staff account if its details are set. */
export async function prepareDatabase(pool: pg.Pool, log: (message: string) => void): Promise<void> {
  const applied = await migrate(pool);
  log(applied.length ? `Applied: ${applied.join(", ")}` : "Database is up to date");
  const { STAFF_EMAIL, STAFF_PASSWORD } = process.env;
  if (STAFF_EMAIL && STAFF_PASSWORD && (await createFirstStaff(pool, STAFF_EMAIL, STAFF_PASSWORD))) {
    log("Created the first staff account");
  }
}

if (import.meta.main) {
  const pool = createPool(database());
  try {
    await prepareDatabase(pool, console.log);
  } finally {
    await pool.end();
  }
}
