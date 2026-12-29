import { readFileSync } from "node:fs";
import type { PoolConfig } from "pg";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

/** One DATABASE_URL, or the separate DB_* settings some platforms provide. */
export function database(): PoolConfig {
  if (process.env.DATABASE_URL) return { connectionString: process.env.DATABASE_URL };
  if (!process.env.DB_HOST) throw new Error("Set DATABASE_URL, or DB_HOST and the other DB_* settings");
  return {
    host: required("DB_HOST"),
    port: Number(process.env.DB_PORT ?? 5432),
    database: required("DB_NAME"),
    user: required("DB_USER"),
    password: required("DB_PASSWORD"),
    // Encrypted, and only to a server whose certificate and name check out.
    ssl: { ca: readFileSync(process.env.DB_CA_FILE ?? "/app/rds-ca.pem", "utf8") },
  };
}

export function sessionSecret(): string {
  const secret = required("SESSION_SECRET");
  if (secret.length < 32) throw new Error("SESSION_SECRET must be at least 32 characters");
  return secret;
}

export const migrateOnStart = process.env.MIGRATE_ON_START === "true";
export const port = Number(process.env.PORT ?? 8080);
export const timeZone = process.env.CLINIC_TIME_ZONE ?? "America/New_York";
