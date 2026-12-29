import { buildApp } from "./app.ts";
import { databaseUrl, port, sessionSecret, timeZone } from "./config.ts";
import { createPool } from "./db.ts";

const pool = createPool(databaseUrl());
const app = await buildApp({ pool, sessionSecret: sessionSecret(), timeZone, logger: true });

// Without this handler, a dropped idle connection would crash the app.
pool.on("error", (error) => app.log.error({ err: error }, "idle database connection failed"));

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, async () => {
    await app.close();
    await pool.end();
  });
}

await app.listen({ port, host: "0.0.0.0" });
