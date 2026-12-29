import cookie from "@fastify/cookie";
import formbody from "@fastify/formbody";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyReply, type FastifyRequest, LogController } from "fastify";
import type pg from "pg";
import { verifyPassword } from "./passwords.ts";
import { type Appointment, css, errorPage, loginPage, requestPage, staffPage, statusPage, visitTypes } from "./views.ts";

type Options = { pool: pg.Pool; sessionSecret: string; timeZone: string; logger?: boolean };
type Form = Record<string, string | undefined>;

const SESSION_HOURS = 8;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function buildApp({ pool, sessionSecret, timeZone, logger = false }: Options) {
  const app = Fastify({
    logger,
    // Believe a proxy on a private network about the visitor's address and HTTPS, and nobody else.
    trustProxy: "loopback, uniquelocal",
    // The default log line has the URL, and a status page's URL gives access to it.
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 16 * 1024,
  });

  await app.register(cookie, { secret: sessionSecret });
  await app.register(formbody);
  await app.register(rateLimit, { global: false });

  app.addHook("onRequest", async (request, reply) => {
    reply.headers({
      "content-security-policy": "default-src 'none'; style-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer",
      "cache-control": "no-store",
    });
    const site = request.headers["sec-fetch-site"];
    if (request.method === "POST" && site && site !== "same-origin") {
      return page(reply, 403, errorPage("Request blocked", "This form was sent from another site."));
    }
  });

  app.addHook("onResponse", async (request, reply) => {
    if (request.routeOptions.url === "/healthz") return;
    request.log.info(
      { method: request.method, route: request.routeOptions.url, status: reply.statusCode, ms: Math.round(reply.elapsedTime) },
      "request",
    );
  });

  const page = (reply: FastifyReply, status: number, body: string) =>
    reply.code(status).type("text/html; charset=utf-8").send(body);

  const notFound = (reply: FastifyReply) =>
    page(reply, 404, errorPage("Page not found", "Check the address and try again."));

  app.setNotFoundHandler((_request, reply) => notFound(reply));

  app.setErrorHandler((error: Error & { statusCode?: number }, request, reply) => {
    const status = error.statusCode ?? 500;
    if (status === 429) return page(reply, 429, errorPage("Too many attempts", "Wait a few minutes and try again."));
    if (status < 500) return page(reply, status, errorPage("Request not accepted", "Check the form and try again."));
    request.log.error({ err: error }, "request failed");
    return page(reply, 500, errorPage("Something went wrong", "Please try again in a few minutes."));
  });

  function dateRange() {
    const format = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
    const today = new Date(`${format.format(new Date())}T00:00:00Z`);
    const plus = (days: number) => new Date(today.getTime() + days * 86_400_000).toISOString().slice(0, 10);
    return { min: plus(1), max: plus(90) };
  }

  /** The signed-in staff member's ID, or null. The cookie is signed, so any copy of the app can check it. */
  function staffId(request: FastifyRequest): number | null {
    const session = request.unsignCookie(request.cookies.session ?? "");
    if (!session.valid || !session.value) return null;
    const [id, expires] = session.value.split(".").map(Number);
    return id && expires && expires > Date.now() ? id : null;
  }

  app.get("/healthz", async () => ({ status: "ok" }));
  app.get("/style.css", async (_request, reply) => reply.header("cache-control", "public, max-age=300").type("text/css").send(css));

  app.get("/", async (_request, reply) => page(reply, 200, requestPage(dateRange())));

  app.post<{ Body: Form }>(
    "/appointments",
    { config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } },
    async (request, reply) => {
      const field = (name: string) => String(request.body?.[name] ?? "").trim();
      const values = { name: field("name"), email: field("email"), visit_type: field("visit_type"), date: field("date"), part: field("part") };
      const range = dateRange();
      const realDate = /^\d{4}-\d{2}-\d{2}$/.test(values.date) && !Number.isNaN(Date.parse(values.date)) &&
        new Date(values.date).toISOString().startsWith(values.date);

      let error: string | undefined;
      if (!values.name || values.name.length > 100) error = "Enter your name, up to 100 characters.";
      else if (!EMAIL.test(values.email) || values.email.length > 200) error = "Enter a valid email address.";
      else if (!visitTypes.includes(values.visit_type)) error = "Choose a type of visit.";
      else if (!realDate || values.date < range.min || values.date > range.max) error = "Choose a date from tomorrow up to 90 days ahead.";
      else if (!["morning", "afternoon"].includes(values.part)) error = "Choose a time of day.";
      if (error) return page(reply, 400, requestPage(range, values, error));

      const { rows } = await pool.query<{ id: string }>(
        `INSERT INTO appointments (patient_name, patient_email, visit_type, preferred_date, preferred_part)
         VALUES ($1, $2, $3, $4, $5) RETURNING id`,
        [values.name, values.email, values.visit_type, values.date, values.part],
      );
      return reply.redirect(`/appointments/${rows[0]!.id}`, 303);
    },
  );

  app.get<{ Params: { id: string } }>("/appointments/:id", async (request, reply) => {
    if (!UUID.test(request.params.id)) return notFound(reply);
    const { rows } = await pool.query<Appointment>("SELECT * FROM appointments WHERE id = $1", [request.params.id]);
    return rows[0] ? page(reply, 200, statusPage(rows[0])) : notFound(reply);
  });

  app.get("/login", async (_request, reply) => page(reply, 200, loginPage()));

  app.post<{ Body: Form }>(
    "/login",
    { config: { rateLimit: { max: 10, timeWindow: "10 minutes" } } },
    async (request, reply) => {
      const email = String(request.body?.email ?? "").trim().toLowerCase();
      const { rows } = await pool.query<{ id: number; password_hash: string }>("SELECT id, password_hash FROM staff WHERE email = $1", [email]);
      if (!(await verifyPassword(String(request.body?.password ?? ""), rows[0]?.password_hash))) {
        return page(reply, 401, loginPage("Email or password is incorrect."));
      }
      reply.setCookie("session", `${rows[0]!.id}.${Date.now() + SESSION_HOURS * 3_600_000}`, {
        signed: true, httpOnly: true, sameSite: "strict", secure: request.protocol === "https", path: "/", maxAge: SESSION_HOURS * 3600,
      });
      return reply.redirect("/staff", 303);
    },
  );

  app.post("/logout", async (_request, reply) => reply.clearCookie("session", { path: "/" }).redirect("/", 303));

  async function listPage(status: Appointment["status"], error?: string) {
    const { rows } = await pool.query<Appointment>(
      "SELECT * FROM appointments WHERE status = $1 ORDER BY preferred_date, scheduled_time, created_at LIMIT 200", [status],
    );
    return staffPage(status, rows, error);
  }

  app.get<{ Querystring: { status?: string } }>("/staff", async (request, reply) => {
    if (!staffId(request)) return reply.redirect("/login", 303);
    const status = request.query.status;
    return page(reply, 200, await listPage(status === "confirmed" || status === "declined" ? status : "pending"));
  });

  app.post<{ Params: { id: string }; Body: Form }>("/staff/appointments/:id", async (request, reply) => {
    const staff = staffId(request);
    if (!staff) return reply.redirect("/login", 303);
    if (!UUID.test(request.params.id)) return notFound(reply);
    const { decision, time = "" } = request.body ?? {};
    const note = String(request.body?.note ?? "").trim();
    if (decision !== "confirmed" && decision !== "declined") return page(reply, 400, await listPage("pending", "Choose confirm or decline."));
    if (decision === "confirmed" && !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      return page(reply, 400, await listPage("pending", "Enter a time to confirm."));
    }
    if (note.length > 300) return page(reply, 400, await listPage("pending", "Keep the note under 300 characters."));
    // Only a pending request can change, so two people deciding at once can't overwrite each other.
    const { rowCount } = await pool.query(
      `UPDATE appointments SET status = $2, scheduled_time = $3, decided_by = $4, decided_at = now(), staff_note = $5
       WHERE id = $1 AND status = 'pending'`,
      [request.params.id, decision, decision === "confirmed" ? time : null, staff, note || null],
    );
    if (!rowCount) return page(reply, 409, await listPage("pending", "Someone already answered that request."));
    return reply.redirect("/staff", 303);
  });

  return app;
}
