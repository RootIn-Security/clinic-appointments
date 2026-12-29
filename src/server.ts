import { buildApp } from "./app.ts";
import { database, migrateOnStart, port, sessionSecret, timeZone } from "./config.ts";
import { createPool } from "./db.ts";
import { prepareDatabase } from "./migrate.ts";

const pool = createPool(database());
const app = await buildApp({ pool, sessionSecret: sessionSecret(), timeZone, logger: true });

// Without this handler, a dropped idle connection would crash the app.
pool.on("error", (error) => app.log.error({ err: error }, "idle database connection failed"));

for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, async () => {
    await app.close();
    await pool.end();
  });
}

if (migrateOnStart) await prepareDatabase(pool, (message) => app.log.info(message));

await app.listen({ port, host: "0.0.0.0" });
