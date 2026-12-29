class Html {
  readonly value: string;
  constructor(value: string) {
    this.value = value;
  }
}
type Part = Html | Html[] | string | number | null | undefined | false;

const escapes: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

function render(part: Part): string {
  if (part === null || part === undefined || part === false) return "";
  if (part instanceof Html) return part.value;
  if (Array.isArray(part)) return part.map(render).join("");
  return String(part).replace(/[&<>"']/g, (char) => escapes[char]!);
}

/** Escapes every value that is not already HTML from this function. */
function html(strings: TemplateStringsArray, ...parts: Part[]): Html {
  return new Html(strings.reduce((out, text, i) => out + render(parts[i - 1]) + text));
}

export const visitTypes = ["New patient", "Follow-up", "Annual check-up", "Vaccination"];

export type Appointment = {
  id: string;
  patient_name: string;
  patient_email: string;
  visit_type: string;
  preferred_date: string;
  preferred_part: string;
  status: "pending" | "confirmed" | "declined";
  scheduled_time: string | null;
  staff_note: string | null;
};

const day = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC",
  });

const clock = (time: string) =>
  new Date(`1970-01-01T${time}Z`).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" });

function page(title: string, body: Html, signedIn = false): string {
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} | Maple Street Clinic</title>
<link rel="stylesheet" href="/style.css">
</head>
<body>
<p class="demo">Demo app. Don't enter real patient information.</p>
<header>
<a class="brand" href="/">Maple Street Clinic</a>
${signedIn
  ? html`<form method="post" action="/logout"><button class="link">Sign out</button></form>`
  : html`<a href="/staff">Staff sign in</a>`}
</header>
<main>
<h1>${title}</h1>
${body}
</main>
</body>
</html>`.value;
}

const alert = (message?: string) => message && html`<p class="error" role="alert">${message}</p>`;

export function requestPage(range: { min: string; max: string }, values: Record<string, string> = {}, error?: string) {
  const option = (value: string, label: string, chosen?: string) =>
    html`<option value="${value}"${chosen === value && html` selected`}>${label}</option>`;
  return page("Request an appointment", html`
<p>Tell us when you'd like to come in. We'll confirm a time.</p>
${alert(error)}
<form method="post" action="/appointments">
<label>Full name <input name="name" required maxlength="100" autocomplete="name" value="${values.name}"></label>
<label>Email <input name="email" type="email" required maxlength="200" autocomplete="email" value="${values.email}"></label>
<label>Type of visit <select name="visit_type">${visitTypes.map((v) => option(v, v, values.visit_type))}</select></label>
<label>Preferred date <input name="date" type="date" required min="${range.min}" max="${range.max}" value="${values.date}"></label>
<label>Time of day <select name="part">${option("morning", "Morning", values.part)}${option("afternoon", "Afternoon", values.part)}</select></label>
<button>Send request</button>
</form>`);
}

export function statusPage(a: Appointment) {
  const message = {
    pending: "We've received your request and will confirm a time soon.",
    confirmed: `You're booked for ${day(a.preferred_date)} at ${a.scheduled_time && clock(a.scheduled_time)}.`,
    declined: "We can't offer this date. Please request another one.",
  }[a.status];
  return page("Your appointment", html`
<p><span class="status ${a.status}">${a.status}</span></p>
<p>${message}</p>
${a.staff_note && html`<p class="note"><strong>Note from the clinic:</strong> ${a.staff_note}</p>`}
<dl>
<dt>Visit</dt><dd>${a.visit_type}</dd>
<dt>Requested</dt><dd>${day(a.preferred_date)}, ${a.preferred_part}</dd>
</dl>
<p class="hint">Save this page's address to check back. Anyone with it can see this page.</p>`);
}

export function loginPage(error?: string) {
  return page("Staff sign in", html`
${alert(error)}
<form method="post" action="/login">
<label>Email <input name="email" type="email" required autocomplete="username"></label>
<label>Password <input name="password" type="password" required autocomplete="current-password"></label>
<button>Sign in</button>
</form>`);
}

export function staffPage(status: Appointment["status"], appointments: Appointment[], error?: string) {
  const tab = (value: string, label: string) =>
    html`<a href="/staff?status=${value}"${value === status && html` aria-current="page"`}>${label}</a>`;
  return page("Appointment requests", html`
<nav>${tab("pending", "Pending")}${tab("confirmed", "Confirmed")}${tab("declined", "Declined")}</nav>
${alert(error)}
${appointments.length === 0 && html`<p>No ${status} requests.</p>`}
<ul class="requests">${appointments.map((a) => html`
<li>
<div><strong>${a.patient_name}</strong><br><span class="hint">${a.patient_email}</span></div>
<div>${a.visit_type}<br>${day(a.preferred_date)}, ${a.scheduled_time ? clock(a.scheduled_time) : a.preferred_part}${a.staff_note && html`<br><span class="hint">Note: ${a.staff_note}</span>`}</div>
${status === "pending" && html`<form method="post" action="/staff/appointments/${a.id}">
<label>Time <input name="time" type="time" value="${a.preferred_part === "morning" ? "09:00" : "14:00"}"></label>
<label class="wide">Note to patient (optional) <input name="note" maxlength="300"></label>
<button name="decision" value="confirmed">Confirm</button>
<button name="decision" value="declined" class="secondary" formnovalidate>Decline</button>
</form>`}
</li>`)}</ul>`, true);
}

export const errorPage = (title: string, message: string) => page(title, html`<p>${message}</p><p><a href="/">Go to the home page</a></p>`);

export const css = `
:root { --ink: #1d2b2a; --muted: #566462; --line: #cfd8d6; --accent: #0f5f59; --paper: #fff; --back: #f4f7f6; }
* { box-sizing: border-box; }
body { margin: 0; color: var(--ink); background: var(--back); font: 1rem/1.5 system-ui, sans-serif; }
.demo { margin: 0; padding: .4rem 1rem; text-align: center; font-size: .875rem; background: #fff1c9; }
header { display: flex; justify-content: space-between; align-items: center; padding: 1rem; max-width: 52rem; margin: auto; }
main { max-width: 52rem; margin: auto; padding: 0 1rem 3rem; }
a { color: var(--accent); }
.brand { font-weight: 700; text-decoration: none; }
h1 { font-size: 1.75rem; line-height: 1.2; }
main > form { display: grid; gap: 1rem; max-width: 26rem; }
label { display: grid; gap: .25rem; font-weight: 600; }
input, select, button { font: inherit; padding: .55rem .7rem; border: 1px solid #82908e; border-radius: 6px; background: var(--paper); color: var(--ink); }
button { background: var(--accent); border-color: var(--accent); color: #fff; font-weight: 600; cursor: pointer; }
button.secondary { background: var(--paper); color: var(--accent); }
button.link { background: none; border: 0; padding: 0; color: var(--accent); font-weight: 400; text-decoration: underline; }
:focus-visible { outline: 3px solid #e0a100; outline-offset: 2px; }
.error { padding: .7rem 1rem; background: #fde8e6; border: 1px solid #b3261e; border-radius: 6px; max-width: 26rem; }
.hint { color: var(--muted); font-size: .9rem; overflow-wrap: anywhere; }
.note { max-width: 26rem; padding: .7rem 1rem; background: #e3efed; border-radius: 6px; overflow-wrap: anywhere; }
.status { padding: .2rem .7rem; border-radius: 6px; font-weight: 600; text-transform: capitalize; background: #fff1c9; }
.status.confirmed { background: #d3efdc; }
.status.declined { background: #e6e9e8; }
dl { display: grid; grid-template-columns: max-content 1fr; gap: .25rem 1rem; }
dt { color: var(--muted); } dd { margin: 0; }
nav { display: flex; gap: 1.25rem; margin-bottom: 1rem; }
nav a[aria-current] { color: var(--ink); font-weight: 700; text-decoration: none; border-bottom: 3px solid var(--accent); }
.requests { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--line); }
.requests li { display: grid; grid-template-columns: 1fr 1fr auto; gap: 1rem; align-items: center; padding: 1rem 0; border-bottom: 1px solid var(--line); }
.requests form { display: flex; flex-wrap: wrap; gap: .5rem; align-items: end; max-width: 20rem; }
.requests .wide { flex-basis: 100%; order: -1; }
.requests label { font-size: .875rem; }
@media (max-width: 44rem) { .requests li { grid-template-columns: 1fr; gap: .5rem; } }
`;
