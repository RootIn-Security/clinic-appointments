# Clinic Appointments

A small web app for a clinic: patients request an appointment, and staff confirm or decline it.

**This is a demo. Don't put real patient information in it.** It was built to try out the [RootIn AWS Golden Path](https://github.com/RootIn-Security/rootin-aws-golden-path) with an app that wasn't made for it.

## Run it locally

You need Node.js 24 or later and Docker.

```
npm ci
docker compose up -d --wait
cp .env.example .env
node --env-file=.env src/migrate.ts
node --env-file=.env src/server.ts
```

On Windows, if PowerShell blocks `npm`, type `npm.cmd` instead.

Open http://localhost:8080 to request an appointment. Staff sign in at http://localhost:8080/staff with the email and password from `.env`.

## Settings

| Variable | Needed | What it is |
|---|---|---|
| `DATABASE_URL` | Yes, or `DB_*` | PostgreSQL connection address |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Instead of `DATABASE_URL` | Always connects with TLS and checks the server's certificate |
| `DB_CA_FILE` | No | Certificate authorities to trust with `DB_*`. Defaults to the Amazon RDS ones in the image |
| `MIGRATE_ON_START` | No | `true` updates the database before the app starts serving |
| `SESSION_SECRET` | Yes | Signs login cookies. At least 32 characters, and the same for every copy of the app |
| `STAFF_EMAIL`, `STAFF_PASSWORD` | First migration only | Creates the first staff account, if there is none |
| `PORT` | No | Default `8080` |
| `CLINIC_TIME_ZONE` | No | Decides which day is "tomorrow". Default `America/New_York` |

`GET /healthz` returns 200 while the app is running. It doesn't check the database.

Run `node src/migrate.ts` before each release that changes the database (the container image has it too). It applies new files from `migrations/` in order, and is safe to run twice. Where you can't run a command before a release, set `MIGRATE_ON_START=true`. During a release the old version keeps running against the updated database, so a migration must not break it: add columns first, remove them in a later release.

## Test

```
npm run typecheck
npm test
```

The tests use a separate `clinic_test` database, which they create in the same local PostgreSQL.

## Limits

- No email is sent. Patients check their status page, and anyone with its address can see it.
- Staff accounts can't be added or changed in the app, and signing out doesn't cancel a copied login cookie, which lasts 8 hours.
- Limits on login attempts and requests are counted by each copy of the app separately.
