# Appendix H: Installation and Run Guide

This guide explains how to run ACOPS on one computer for development or a demonstration. It covers the database, the back end, the front end and the tests. The explanation service is not implemented, so there is nothing to run for it. No secret value is given here: each person chooses their own.

## H.1 Requirements

The requirements are Node.js 24, PostgreSQL 16 with the psql command on the path, and Git. The back-end and front-end source are in two repositories, which are cloned side by side.

## H.2 Database

Create a PostgreSQL role and a database that it owns, for example a role named grad_app and a database named grad_project. For tests, create a second database whose name ends in _test; the test commands refuse to run against any other name, so the real data is never touched by a test.

## H.3 Back End

1. In the back-end folder, install the dependencies with npm ci.
2. Copy the file .env.example to .env and set the values: PORT (3000), DATABASE_URL (the connection string of the database), JWT_SECRET (at least 32 random characters, for example from openssl rand -hex 32), CORS_ORIGIN (http://localhost:5173) and, for the import, IMPORT_CSV (the path of the registration extract, kept outside the repository). The .env file stays on the computer and is never committed.
3. Create the tables with npm run migrate:up, then load the reference data with npm run db:seed. The seed ends with an audit of the reference data. Both commands can be run again safely.
4. To load the registration extract, prepare the CSV as described in the header of db/import/load_students.sql, set IMPORT_CSV and run npm run db:import. Use npm run db:import -- --again to load a newer file over existing rows. The import records a batch, its issues and a snapshot, which the administrator pages show.
5. Create the first accounts with npm run user:create -- --role coordinator --username name --name "Full Name" (also for the roles advisor and admin). The password is typed at a hidden prompt. A lost staff password is reset with npm run user:reset-password -- --username name.
6. Start the API with npm run dev (restarts on change) or npm start. The health check is http://localhost:3000/health. Requests are logged to the terminal and to the logs folder.

## H.4 Front End

In the front-end folder, install with npm ci, copy .env.example to .env and set VITE_API_URL to the API address (http://localhost:3000/api), then start the application with npm run dev. Open http://localhost:5173 in the browser, using the name localhost. The application contains no mock data and needs the API to be running.

## H.5 Tests

For the back end, create a test database, point TEST_DATABASE_URL at it, run the migrations and seeds on it, load the synthetic students from db/fixtures/test (only into a database ending in _test or _dev), and run npm run lint, npm run test:db-audit, npm run test:db-credits, npm run test:db-hours, npm run test:forecast-utils and npm run test:app. For the front end, run npm run lint, npm test and npm run build. The continuous-integration workflow of each repository runs the same commands on every pull request.

## H.6 First Run for a Demonstration

After the steps above, sign in as the coordinator, open **Forecast runs**, start a new run for the term of the extract with the previous term as the cutoff, open the run details, and save an opening decision for one course. Sign in as a student with a university ID from the extract to see the student views. Chapter 5 and Appendix F describe the expected results.
