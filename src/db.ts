import pg from "pg";

// Keep DATE as "YYYY-MM-DD". The default turns it into a Date, which can shift by a day.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);

export function createPool(connectionString: string): pg.Pool {
  return new pg.Pool({ connectionString, max: 10, connectionTimeoutMillis: 5000, statement_timeout: 10_000 });
}
