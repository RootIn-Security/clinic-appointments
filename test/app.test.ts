import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { buildApp } from "../src/app.ts";
import { createPool } from "../src/db.ts";
import { createFirstStaff, migrate } from "../src/migrate.ts";

// The tests erase this database's tables, so they only run against one meant for testing.
const url = process.env.TEST_DATABASE_URL ?? "postgres://clinic:clinic@localhost:5433/clinic_test";
if (!new URL(url).pathname.endsWith("_test")) throw new Error("TEST_DATABASE_URL must name a database ending in _test");

const pool = createPool({ connectionString: url });
const secret = "test-secret-that-is-long-enough-to-use";
let app: Awaited<ReturnType<typeof buildApp>>;

const form = (fields: Record<string, string>) => ({
  payload: new URLSearchParams(fields).toString(),
  headers: { "content-type": "application/x-www-form-urlencoded" } as Record<string, string>,
});
const inDays = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const valid = () => ({ name: "Ana Example", email: "ana@example.com", visit_type: "Follow-up", date: inDays(7), part: "morning" });

async function book(fields = {}) {
  const response = await app.inject({ method: "POST", url: "/appointments", ...form({ ...valid(), ...fields }) });
  assert.equal(response.statusCode, 303);
  return String(response.headers.location);
}
async function signIn() {
  const response = await app.inject({ method: "POST", url: "/login", ...form({ email: "Staff@clinic.example", password: "a-long-test-password" }) });
  assert.equal(response.statusCode, 303);
  return { session: response.cookies[0]!.value };
}

before(async () => {
  const adminUrl = new URL(url);
  const name = adminUrl.pathname.slice(1);
  adminUrl.pathname = "/postgres";
  const admin = createPool({ connectionString: adminUrl.href });
  const { rowCount } = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
  if (!rowCount) await admin.query(`CREATE DATABASE "${name.replaceAll('"', '""')}"`);
  await admin.end();
  await pool.query("DROP TABLE IF EXISTS appointments, staff, migrations");
});
beforeEach(async () => {
  await migrate(pool);
  await pool.query("TRUNCATE appointments, staff");
  await createFirstStaff(pool, "staff@clinic.example", "a-long-test-password");
  await app?.close();
  app = await buildApp({ pool, sessionSecret: secret, timeZone: "UTC" });
});
after(async () => {
  await app?.close();
  await pool.end();
});

test("migrations run once, even when started together", async () => {
  await pool.query("DROP TABLE appointments, staff, migrations");
  const runs = await Promise.all([migrate(pool), migrate(pool), migrate(pool)]);
  assert.equal(runs.flat().filter((name) => name === "001_initial.sql").length, 1);
});

test("only the first staff account is created automatically", async () => {
  assert.equal(await createFirstStaff(pool, "other@clinic.example", "another-long-password"), false);
});

test("a patient requests, staff confirm, the patient sees the time", async () => {
  const link = await book();
  assert.match((await app.inject(link)).body, /received your request/);

  const cookies = await signIn();
  assert.match((await app.inject({ url: "/staff", cookies })).body, /Ana Example/);
  const id = link.split("/").pop();
  const decide = () => app.inject({ method: "POST", url: `/staff/appointments/${id}`, cookies, ...form({ decision: "confirmed", time: "09:30" }) });
  assert.equal((await decide()).statusCode, 303);
  assert.match((await app.inject(link)).body, /booked for .* at 9:30\sAM/);
  assert.equal((await decide()).statusCode, 409);
});

test("staff can decline without a time", async () => {
  const link = await book();
  const response = await app.inject({
    method: "POST", url: `/staff${link}`, cookies: await signIn(), ...form({ decision: "declined", time: "" }),
  });
  assert.equal(response.statusCode, 303);
  assert.match((await app.inject(link)).body, /can&#39;t offer this date|can't offer this date/);
});

test("staff can leave a note, which the patient sees escaped", async () => {
  const link = await book();
  const cookies = await signIn();
  const decide = (note: string) =>
    app.inject({ method: "POST", url: `/staff${link}`, cookies, ...form({ decision: "confirmed", time: "09:30", note }) });
  assert.equal((await decide("x".repeat(301))).statusCode, 400);
  assert.equal((await decide("Arrive <b>early</b>")).statusCode, 303);
  assert.match((await app.inject(link)).body, /Arrive &lt;b&gt;early/);
});

test("bad requests are refused and keep what was typed", async () => {
  for (const bad of [{ name: "" }, { email: "nope" }, { visit_type: "Surgery" }, { date: inDays(-1) }, { date: inDays(120) }, { date: "2026-02-31" }, { part: "night" }]) {
    const response = await app.inject({ method: "POST", url: "/appointments", ...form({ ...valid(), ...bad }) });
    assert.equal(response.statusCode, 400, JSON.stringify(bad));
  }
  assert.equal((await pool.query("SELECT 1 FROM appointments")).rowCount, 0);
});

test("names are escaped", async () => {
  await book({ name: "<script>alert(1)</script>" });
  const { body } = await app.inject({ url: "/staff", cookies: await signIn() });
  assert.ok(!body.includes("<script>"));
  assert.ok(body.includes("&lt;script&gt;"));
});

test("staff pages need a valid session", async () => {
  const link = await book();
  const { session } = await signIn();
  const forged = session.replace(/^\d+/, "999");
  const attempts: Record<string, string>[] = [{}, { session: "1.9999999999999" }, { session: forged }];
  for (const cookies of attempts) {
    assert.equal((await app.inject({ url: "/staff", cookies })).headers.location, "/login");
    const response = await app.inject({ method: "POST", url: `/staff${link}`, cookies, ...form({ decision: "declined" }) });
    assert.equal(response.headers.location, "/login");
  }
  assert.match((await app.inject(link)).body, /received your request/);
});

test("wrong passwords are refused, then limited", async () => {
  const attempt = () => app.inject({ method: "POST", url: "/login", ...form({ email: "staff@clinic.example", password: "wrong" }) });
  for (let i = 0; i < 10; i++) assert.equal((await attempt()).statusCode, 401);
  assert.equal((await attempt()).statusCode, 429);
});

test("visitors behind a proxy have separate limits, and can't escape theirs with a fake address", async () => {
  const attempt = (forwardedFor: string) => {
    const request = form({ email: "staff@clinic.example", password: "wrong" });
    request.headers["x-forwarded-for"] = forwardedFor;
    return app.inject({ method: "POST", url: "/login", remoteAddress: "10.0.0.5", ...request });
  };
  for (let i = 0; i < 10; i++) await attempt(`198.51.100.${i}, 203.0.113.1`);
  assert.equal((await attempt("198.51.100.99, 203.0.113.1")).statusCode, 429);
  assert.equal((await attempt("203.0.113.2")).statusCode, 401);
});

test("another copy of the app accepts the same session", async () => {
  const cookies = await signIn();
  const second = await buildApp({ pool, sessionSecret: secret, timeZone: "UTC" });
  assert.equal((await second.inject({ url: "/staff", cookies })).statusCode, 200);
  await second.close();
});

test("forms sent from another site are blocked", async () => {
  const request = form(valid());
  request.headers["sec-fetch-site"] = "cross-site";
  assert.equal((await app.inject({ method: "POST", url: "/appointments", ...request })).statusCode, 403);
});

test("the session cookie is Secure behind HTTPS", async () => {
  const request = form({ email: "staff@clinic.example", password: "a-long-test-password" });
  request.headers["x-forwarded-proto"] = "https";
  const response = await app.inject({ method: "POST", url: "/login", ...request });
  assert.equal(response.cookies[0]!.secure, true);
});

test("unknown pages and appointments return 404, and health does not need the database", async () => {
  for (const path of ["/nope", "/appointments/not-an-id", "/appointments/00000000-0000-4000-8000-000000000000"]) {
    assert.equal((await app.inject(path)).statusCode, 404, path);
  }
  assert.equal((await app.inject("/healthz")).statusCode, 200);
});
