# ACOPS back end

The Node.js API and the PostgreSQL database of ACOPS, the Academic Course Offering Planning System for the Computer Science program at Nile University. It forecasts the demand for each course from the official study plans, prerequisites and credit limits, derives implied sections, and stores the coordinator's opening decisions apart from the forecast.

The front end is a separate repository (`grad-project-frontend`). The explanation service (FastAPI) is designed but **not implemented**; `ai/requirements.txt` only lists its intended dependencies.

## Requirements

Node.js 24, PostgreSQL 16 (with `psql` on the path), Git.

## Quick start

```bash
npm ci
cp .env.example .env        # then set the values below
npm run migrate:up          # create the tables
npm run db:seed             # reference data (bylaws, courses, plans, rules); safe on a new database, see "Re-seeding" below
npm run user:create -- --role coordinator --username <name> --name "<full name>"
npm run dev                 # API on http://localhost:3000, health check at /health
```

Create a PostgreSQL role and a database it owns first. `.env` settings (see `.env.example`; never commit `.env`):

| Variable | Meaning |
|---|---|
| `PORT` | API port (3000) |
| `DATABASE_URL` | Connection string of the database |
| `JWT_SECRET` | Signs the session cookie, at least 32 random characters |
| `CORS_ORIGIN` | Browser origin allowed to call the API (`http://localhost:5173`) |
| `IMPORT_CSV` | Path of the registration extract CSV, kept outside the repository |
| `LOG_LEVEL`, `LOG_FILE`, `SLOW_QUERY_MS` | Logging |

Open the front end at `http://localhost:5173` (use `localhost`, not `127.0.0.1`: the session cookie works only for `localhost`).

## Loading the registration extract

Prepare the CSV as described in the header of `db/import/load_students.sql`, set `IMPORT_CSV`, then:

```bash
npm run db:import               # once, when the database has no enrollments
npm run db:import -- --again    # a newer extract over existing rows
```

Each run is recorded as a batch with its row counts, one issue per skipped or flagged row, and (for a new file) a snapshot. The administrator pages Imports and University data show them. **Never commit the extract, any CSV or any .xlsx file.**

## Commands

| Command | Purpose |
|---|---|
| `npm run dev` / `npm start` | Run the API with or without restart on change |
| `npm run migrate:up` / `migrate:down` | Apply or undo migrations |
| `npm run db:seed` | Load the reference data and audit it |
| `npm run db:import` | Load the registration extract |
| `npm run user:create` / `user:reset-password` | Create a staff account / reset a staff password (hidden prompt) |
| `npm run lint` | ESLint |
| `npm run test:app` | API tests (need `TEST_DATABASE_URL`) |
| `npm run test:db-audit`, `test:db-credits`, `test:db-hours` | Database and reference-data tests |
| `npm run test:forecast-utils` | Forecast rule functions (no database) |

## Re-seeding a database that was edited in the app

`db:seed` writes the reference tables again. On a database where rules were edited on the admin pages or by the credit-limit CSV, it behaves as follows (checked on a copy, 2026-12-21):

- **Kept:** credit limits (once any edit is in the audit log, the seed does not touch them), class sizes, academic terms.
- **Reset to the seed values:** bylaws, courses, requisites (including the 99 and 67 credit thresholds), grade scales, standing bands, programs, tracks, study-plan slots, accepted-course mappings.

`db:seed` prints a warning when the audit log records edits to the tables it will reset. Back up first (`pg_dump`) or do not run it. Planned after the demo: seeds only add missing rows and never update existing ones.

## Tests

Tests refuse to run unless the database name ends in `_test`. Create one, point `TEST_DATABASE_URL` at it, run `migrate:up` and `db:seed` on it, load the synthetic students from `db/fixtures/test/` (only into a `_test` or `_dev` database), then run the test commands above. Continuous integration runs the same steps on a fresh PostgreSQL 16 on every pull request.

## Layout

```text
migrations/   node-pg-migrate, SQL (27 migrations)
seeds/        reference data (18 files) and the audit at the end
db/queries/   parameterised SQL for the forecast engine
db/import/    loaders for the registration extract
db/fixtures/  synthetic test students (test and dev databases only)
src/          routes, middleware, controllers, services (forecast engine in services/), cli
scripts/      seed, import, audit and the test files
contracts/    the error envelope
docs/         API contract, database design, forecast rules, brief, thesis sources
```

## Documents

- `docs/api-contract.md`: every route, its role, body and errors.
- `docs/database-design.md`: the database design and the tables added since.
- `docs/forecast-io.md`: the forecast rules, inputs and outputs.
- `docs/BRIEF.md`: the project brief, decisions and current state.
- `docs/thesis/`: the thesis and the other deliverables as Markdown, with the tools that build the Word files (see `docs/thesis/README.md`).
