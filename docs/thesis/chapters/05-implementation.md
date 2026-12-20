# Chapter 5: System Implementation and Evaluation

This chapter describes how the system was actually built, from the development environment to the layers of the front end, the back end and the database. It states honestly what was implemented for the intelligence components, presents the working system through screenshots of each role, and reports the tests and measurements that show that the main scenario runs end to end. Statements here describe the system as it stood on 5 December 2026.

## 5.1 Introduction

The implementation followed the dependency chain of the project plan (Appendix A): the schema and reference data first, then the import, the rules engine and the forecast, then the interfaces for the coordinator, and finally the student and advisor views. Each step was merged through a pull request and checked by continuous integration. The repository history contains 277 commits in the back-end repository and 184 in the front-end repository, and the figures in this chapter were captured from the running system, not from design mock-ups.

## 5.2 Development Environment

Development took place on developer machines running Windows, with the integration lead's environment on the Windows Subsystem for Linux, using Node.js 24, PostgreSQL 16 and Git. The source is kept in two private repositories on GitHub, one for the back end and one for the front end. Each repository has a continuous-integration workflow that runs on every pull request and on the main branch: for the back end it starts a fresh PostgreSQL 16 database, runs the migrations and the seeds twice, loads the test fixtures, and runs the linter and all test suites; for the front end it runs the linter, the tests and the production build. A change is merged only through a pull request with a merge commit, and the migrations and seeds are re-run twice on a fresh database before a merge, so that they are known to be repeatable.

## 5.3 Technologies and Tools Used

{tbl:tech} lists the main technologies. The choices follow from the requirements: a relational database for rules that depend on constraints and joins, a single typed boundary for validation, and a component framework for the role-based interface.

Table: {tbl:tech} Technologies and tools

| Layer | Technology | Version | Purpose |
|---|---|---|---|
| Front end | React [@react] | 19 | Component-based interface |
| Front end | Vite [@vite] | 8 | Development server and build |
| Front end | React Router, TanStack Query, i18next, Tailwind CSS | 8, 5, 26, 4 | Routing, server state, English and Arabic text, styling |
| Back end | Node.js and Express [@express5] | 24 and 5.2 | HTTP API |
| Back end | Zod [@zod] | 4 | Strict validation of every body and query |
| Back end | argon2, jsonwebtoken | 0.45, 9 | Password hashing [@rfc9106]; signed session token [@rfc7519] |
| Back end | pino | 10 | Structured request log with redaction |
| Database | PostgreSQL [@postgresql] and node-pg-migrate | 16 and 9 | Data and versioned migrations |
| Testing | Node test runner, Vitest, Testing Library | 24, 5, 16 | Back-end and front-end tests |

## 5.4 Frontend Implementation

The front end is a single-page application in JavaScript. It has 46 page components grouped by role (public, shared, student, advisor, coordinator, administrator and error pages), a shared set of 25 interface components, and a service layer that is the only place where HTTP calls are made. Server state is held by TanStack Query, so lists reload and refresh consistently, and text is held in 41 translation files per language for English and Arabic, with the layout mirrored for right-to-left. The application contains no mock data: every call goes to the back end, and the calls whose routes do not exist, such as the explanation route, fail with a clear "Not connected yet" message instead of showing invented content. Test fixtures live in a separate folder used only by the tests. Motion is limited to short transitions and respects the user's reduced-motion setting.

## 5.5 Backend Implementation

The back end is a Node.js application of 63 source files, organized in layers: routes declare about 120 endpoints and attach the guards, controllers validate input with strict schemas and call services, 26 services hold the business rules, and parameterised SQL files in a queries folder serve the forecast engine. Four rules apply to every route. The session cookie is httpOnly and SameSite=Strict and holds a signed token with a session version, so a sign-out or a password change ends the session on the server. The role and the active flag are read from the database on every request, never from the token or the browser. Every body and query is validated by a strict schema, so an unexpected key such as a user identifier is refused with HTTP 400. And every error uses one envelope, defined in the project's error contract, with a stable code. Sign-in routes are rate limited. Request bodies are limited to 16 kilobytes. The log records the method, path, status, duration and user, marks slow and failed database queries, and redacts cookies, tokens and passwords.

The main business logic is the forecast engine. It loads the students, their attempts, the plan sheets, the requisites, the credit limits and the class sizes, evaluates the ordered rules for each student and course, walks the credit cap, aggregates the probabilities and stores the run in a single transaction. The same functions for eligibility, credit caps and the best attempt per course are reused by the student and advisor views, so the rules exist in one place. The coordinator's decision is stored in its own table and written to the audit log in the same transaction. The administrator's routes cover every reference table, and each change is audited with the before and after values.

## 5.6 Database Implementation

The database has 39 tables created by 33 reversible migrations and filled by 21 seed files. The seeds hold the reference data transcribed from the bylaws and the study-plan sheets: 146 courses, 132 prerequisite rows, 16 plan templates with 732 slots, and the credit limits, grade scales and standing bands of both bylaws. A seed run ends with an audit of the reference data that checks, for example, that the expected plan templates exist with the expected number of slots and that each requisite points at a course of the same bylaw. Constraints and triggers protect the data, with more than 80 check clauses and triggers that refuse a link between courses of different bylaws. The registration extract is loaded by a command-line script with two loaders; it records each run as a batch with its row counts and issues, and creates a snapshot whose hash is that of the file. Open questions about the data are kept in a data-gap register of 68 entries, of which 60 are resolved and 8 are open, instead of being filled with guesses.

## 5.7 AI Module Implementation

The explanation service is not implemented. What exists is the design in Chapter 4, a fixed interface contract (the routes, the size limits, the service key and the timeout), and the interface entry points: the header contains an AI chat button and the coordinator pages have an Explain page, and both call a route that does not exist yet and show "Not connected yet". The Python service folder contains only its list of intended dependencies. The forecast, which is the intelligent part of the system, is implemented in full in the Node.js server as described in Chapter 4.

## 5.8 System Integration

The browser talks only to the Node API over JSON with the session cookie. The API talks to PostgreSQL through a connection pool and runs the forecast engine in the same process. Command-line scripts for migrations, seeds, imports and account maintenance connect to the same database directly. The planned integration with the explanation service, a call with a service key and a short timeout, is part of the design and is not wired. Between the two repositories the contract is the API document in the back-end repository, which lists every route, its role, its body and its errors, and which is summarized in Appendix E.

## 5.9 Deployment

The system has not been deployed to a server. It runs locally for development, with the Vite development server for the front end, the Node server for the API and a local PostgreSQL database, and Appendix H gives the commands. The continuous-integration workflows prove that a fresh database can be migrated, seeded and tested, which is the main step of a deployment. A deployment would need a production database, secret management for the session key, an HTTPS terminator in front of the API and a decision about where the registration extract is stored, none of which was in the scope of the prototype.

## 5.10 System Screenshots and Walkthrough

The screenshots below were captured from the running system on a copy of the real database. The student identifier shown is anonymized by the data owner. {fig:shot-login} shows the sign-in page, where students enter their university ID and staff use a username and password.

![{fig:shot-login} Sign-in page](figures/shot-login.png)

A student lands on the dashboard, shown in {fig:shot-student-dashboard}, which presents the cumulative GPA, the credits passed against the 135 required, the academic standing, the credit limit for the coming term, the plan position and the count of courses left on the official sheet, with the opening decisions for the term summarized as open, not open and not decided. {fig:shot-student-offerings} shows the expected offerings: the courses the student is expected to need in the coming term and their offering status.

![{fig:shot-student-dashboard} Student dashboard](figures/shot-student-dashboard.png)

![{fig:shot-student-offerings} Student expected offerings](figures/shot-student-offerings.png)

The coordinator's main scenario starts at the list of forecast runs, shown in {fig:shot-coordinator-runs}, from which a new run is started with a target and a cutoff term. The run details, shown in {fig:shot-coordinator-run-details}, give the number of courses, how many are incomplete, the implied lecture, tutorial and lab sections, how many courses have a decision, and the headcount for each bylaw, which are never added together. From there the coordinator reviews the course forecasts and records decisions, listed in {fig:shot-coordinator-decisions} with the projected headcount, the implied sections and the approver. The saved decision is stored apart from the forecast, so the projected headcount and implied sections remain read-only.

![{fig:shot-coordinator-runs} Forecast runs](figures/shot-coordinator-runs.png)

![{fig:shot-coordinator-run-details} Details of a forecast run](figures/shot-coordinator-run-details.png)

![{fig:shot-coordinator-decisions} Offering decisions](figures/shot-coordinator-decisions.png)

An advisor sees only the assigned students, as {fig:shot-advisor-students} shows, with their progress, CGPA and standing and flags for those who need attention. An administrator reviews the recorded imports, shown in {fig:shot-admin-imports}, with the row counts of each batch and its issues. {fig:shot-coordinator-arabic-dark} shows the same run details in Arabic with the right-to-left layout and the dark theme, which every page supports.

![{fig:shot-advisor-students} Advisor: assigned students](figures/shot-advisor-students.png)

![{fig:shot-admin-imports} Administrator: recorded imports](figures/shot-admin-imports.png)

![{fig:shot-coordinator-arabic-dark} Run details in Arabic with the dark theme](figures/shot-coordinator-arabic-dark.png)

The main flow, step by step, is: the coordinator starts a run and the system stores it and shows the details; the coordinator opens the course forecasts and the implied sections; the coordinator saves a decision, which the system records and announces to the coordinators, to the affected students who have signed in and to their advisors; the student opens the expected offerings and sees the status. Each of these steps is part of the end-to-end scenario in Appendix F.

## 5.11 Testing and Validation

### 5.11.1 Functional Testing

{tbl:suites} summarizes the automated tests. All pass on a fresh database. The API tests start the real server against a test database that has been migrated, seeded and loaded with synthetic students, and they refuse to run against any database whose name does not end in "_test".

Table: {tbl:suites} Automated tests

| Suite | Tests | What it covers |
|---|---|---|
| Reference-data audit | 16 | The seeded bylaws, plans and requisites, including deliberate corruptions that the audit must catch |
| Credit and requisite rules | 26 | Credit limits, requisite types and thresholds in the database |
| Component hours | 11 | Contact hours of course components |
| Forecast rule functions | 26 | The ordered rules, the credit cap walk, sections, positions and class sizes, with no database |
| API tests (18 files) | 146 | Sign-in and roles, student, advisor, coordinator and administrator routes, forecast runs, decisions, notifications, imports, class sizes and student status |
| Front end (31 files) | 109 | Sign-in, sign-out and ended sessions, errors, coordinator pages, advisor assignments and shared pages |
| Total | 334 | |

{fig:chart-tests} shows how the 334 tests are spread over the suites.

![{fig:chart-tests} Automated tests by suite](figures/chart-tests.png)

A worked example is checked by a unit test: three students whose probabilities are 1.00 (rule 5), 0.80 (rule 6) and 0.25 (rule 4) give a headcount of 2.05 and one lecture section.

### 5.11.2 Integration Testing

The integration test is the end-to-end scenario of 25 steps, 24 checks and one measurement, run on a copy of the real data after the real extract was loaded through the import pipeline. It signs in as all four roles, sets the planning term, runs the Fall 2026 forecast, saves a decision, reads the student and advisor views, assigns a student to an advisor, checks the notifications, marks a student graduated and checks that the session ends, sign-in is blocked and the advisor sees history only, and finally runs the forecast a second time and checks that every headcount is reproduced. All 24 checks passed. The steps are listed with their expected and actual results in Appendix F.

### 5.11.3 Performance Testing

{tbl:perf} gives the measured times on a development machine, with the database on the same machine. A forecast run for the 726 Computer Science students and 50 courses took between 1.1 and 1.3 seconds, and the read requests that the pages use answered in a median of 6 to 75 milliseconds over 25 calls each. The slowest read, the list of terms, computes the finalised flag of every term from the enrollments, and the advisor list builds the plan of every assigned student. These figures show that the prototype is fast enough for its intended use, a coordinator running a forecast a few times a term; they were not measured under concurrent load.

Table: {tbl:perf} Measured request times

| Operation | Median | 95th percentile |
|---|---|---|
| Forecast run (726 students, 50 courses), three runs | 1,256 ms | 1,313 ms |
| Course rows of a run (100 rows) | 7 ms | 8 ms |
| Terms for the coordinator | 75 ms | 79 ms |
| Student: my courses | 11 ms | 15 ms |
| Student: expected offerings | 10 ms | 12 ms |
| Advisor: assigned students (12 students) | 38 ms | 47 ms |
| Administrator: imports | 6 ms | 8 ms |

{fig:chart-perf} shows the same measurements as bars. The forecast run is the only operation above 100 ms.

![{fig:chart-perf} Measured request times](figures/chart-perf.png)

### 5.11.4 User Testing

No user testing with coordinators, advisors or students has been carried out, so no usability findings are reported. The main scenario was exercised by the team and by the automated scenario only. Appendix C and the future work in Chapter 6 propose a short walkthrough with a coordinator and an advisor, with consent, as the next step.

## 5.12 Evaluation Results

The evaluation has two parts. The delivered forecast engine was replayed over past terms through the code real runs use (Chapter 4, Section 4.10.1): on the two judged terms, Spring 2026 and Fall 2026, its weighted error is 0.296 and 0.264 against 0.841 and 0.740 for last year's seats, the implied lecture sections are within one section for 96.1% of courses, and three of the four targets are met (the bias, about 10 to 11% low, is not). The first engine's single-term measurement on Fall 2026, 1,790 forecast against 2,274 registered with a weighted error of 0.496, is reported as the baseline. The system was validated by 334 automated tests, which all pass except one known flaky front-end sign-out test that passes on rerun, and by the 25-step scenario on real data, which also passes. The requirements of Chapter 3 are met except FR-22, the explanation, which is not implemented, and FR-21, which is available through the API but not through a screen.

## 5.13 Summary

The system was built as a React front end, a Node.js API with the forecast engine and a PostgreSQL database, with tests and continuous integration at every step. It runs locally, covers the four roles, and passes its tests and its end-to-end scenario on real data; it has not been deployed and has not been tested with users, and the explanation service is not implemented. The final chapter discusses the results, the challenges and the limits of the work.
