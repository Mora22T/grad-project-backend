# ACOPS Graduation Project: Claude Code Brief

Snapshot date: 2026-12-05 (first written 2026-11-26 from the planning chat, the repos and the uploaded data files; sections 4, 6, 8, 10, 11 and 12 updated 2026-11-27; sections 6, 8, 9 and 10 updated 2026-11-28/29; sections 8-12 updated 2026-12-01 after the first real forecast run; sections 8, 9, 11 and 12 updated 2026-12-05 after the requisite fix and the behind-plan rate).
Owner: Omar (OtamaOmar). Read this first. Treat it as the current truth. Where it conflicts with `docs/*.md` in the repo, **this file wins**, except `docs/api-contract.md` and `contracts/errors.md`, which were rewritten on 2026-11-27 to match this file.

Your role: act as the thinker and reviewer. Know where we are, spot conflicts, propose the next smallest step, write or review code. Do not invent facts, dates, approvals or data. Mark every assumption.

---

## 1. What we are building

An AI-assisted **course offering system** for the Computer Science program at Nile University (Egypt). It tells a coordinator how many students will likely want each course next term, how many sections that implies, and lets the coordinator decide what to open. Students and advisors use it for planning in later phases.

**Scope: Option C (locked).**

- **Phase 1 (the prototype, graduation deliverable):** deterministic **offering forecast**. Demand comes from official study-plan sheets, prerequisite and credit-cap checks, headcount = sum of probabilities `p`, implied sections, a separate coordinator opening decision, and an AI explanation layer (RAG) that only explains.
- **Phase 2 (designed only, no routes, no tables, no payloads):** dynamic offering blocks, advising workspace, custom student plan, advising AI. Exception (Omar, 2026-11-29): read-only advisor views of assigned students (dashboard, students, transcript, remaining plan courses, offerings) and the `advisor_assignment` table are built in Phase 1. Advising cases, messages and plans stay Phase 2. Do **not** add endpoints or tables for `student_plan`, `offering_block`, `block_membership`, `block_forecast_link`, `advising_case`, `advising_message`.
- Computer Science only. No timetable, room scheduling, registration write-back, petitions or internship workflow.
- **AI in Phase 1 is the offering module only** (explanations). The AI custom plan and advising AI are Phase 2.

Graduation deliverables are defined by Dr. Noha Gamal El-din's "GRAD 1 Requirements" (charter, risk sheet, Gantt, Phase 1 report, literature survey, system analysis pack, AI dossier, methodology doc, MVP + repo, change log, thesis, manuals, deck, poster, defense). The MVP must run a real end-to-end scenario and call the AI in some form.

## 2. Team

| Person | Role | Git author |
|---|---|---|
| Omar | Fullstack and integration lead. Owns `contracts/`, approves PRs, merges. Also admin pages | Omar Tarek / OtamaOmar |
| Kamel | Backend A: database, migrations, seeds, queries, loaders | kamel1314 |
| Ayman | Backend B: rules engine and forecast, Node forecast API | ayman |
| Hamza | Frontend/AI A (inferred from branch split): student screens, RAG corpus/retrieval | kaka750117 |
| Abdelrahman | Frontend/AI B (inferred): coordinator screens, LLM generation | Abdobasha13 |

Backend B approves REST contract and error envelope changes. Omar must review every contract change.

Branch plan (assignee, from the team work packages):
- Kamel: `database-schema`, `database-integrity`, `academic-data-management`, `database-forecast-support`.
- Ayman: `forecast-rules-engine`, `demand-forecast-engine`, `section-calculation-engine`, `forecast-api`.
- Omar: `backend-application-layer`, `backend-student-workflow`, `backend-coordinator-workflow`, `frontend-architecture`, `shared-ui-system`, `frontend-auth-and-api-flow`, `ai-service-integration`, `ai-frontend-integration`.
- Hamza: `student-auth-ui`, `student-dashboard-design`, `student-academic-ui`, `student-frontend-integration`, `rag-corpus-and-retrieval`, `rag-evidence-formatter`.
- Abdelrahman: `coordinator-dashboard-ui`, `forecast-visualization-ui`, `offering-decision-ui`, `coordinator-frontend-integration`, `llm-generation-service`, `ai-response-validation`.
- Working order changed: the frontend team builds pages on mock data first; the backend team (Omar, Kamel, Ayman) builds the backend.
- Rule from Omar: do not build anything in Ayman's part until Ayman's work is done.

## 3. Stack and architecture rules

- Frontend: React + Vite + JavaScript + Tailwind. EN/AR, light/dark.
- API: Node.js (Express 5). Auth, approvals, forecast engine live here.
- AI: FastAPI (Python) for RAG explanations only. Binds `127.0.0.1`. Node calls `POST /explain` with `X-Service-Key`, 8 s timeout.
- DB: PostgreSQL (pgvector for passages).
- The browser talks **only** to Node. Node talks to FastAPI. FastAPI never computes `p`, headcount, eligibility, sections or approvals, and writes no tables.
- Identity comes from the session (`app_user`, httpOnly SameSite=Strict cookie `acops_session` with a Node JWT, 8 h). A role or user id sent by the browser is never trusted. Strict Zod schemas reject any unexpected key (so client `userId` or `approvedBy` is a 400). `requireRole` reads the role from the DB.
- One error envelope (`contracts/errors.md`). Limits: Node JSON body 16 KB, FastAPI body 64 KB, `question` 500 chars. Do not log passwords, tokens, Cookie or Authorization.
- Pass test, requisite evaluation and `deriveAttemptState` are Node functions. Business rules must live in Node, **not** in frontend mocks.

## 4. Repos and workflow

- Backend: `OtamaOmar/grad-project-backend` (private). Frontend: `OtamaOmar/grad-project-frontend` (private). Pushing needs the gh account `OtamaOmar` active (`gh auth switch -u OtamaOmar`).
- Local (WSL): `~/github/grad/backend`, `~/github/grad/frontend`. DB role: `grad_app` (never commit credentials; `.env` stays local). Databases: `grad_project` (real data loaded: 1,005 students, 31,107 enrollments), `grad_project_dev`, `grad_project_test` (migrated, seeded, SYN fixtures loaded). The OS user `mora` has a Postgres role that can create databases, so `createdb -O grad_app <name>` works without sudo.
- Backend layout: `migrations/` (node-pg-migrate, SQL), `seeds/` (001-016, `npm run db:seed`, ends with a reference-data audit), `db/queries/` (parameterised SQL for the engine), `db/import/` (loaders, `npm run db:import`), `db/fixtures/test/` (SYN-0001... fixtures, only for `_test`/`_dev`), `src/` (Express app), `contracts/`, `scripts/`, `docs/`, `ai/requirements.txt`.
- Backend tests: `TEST_DATABASE_URL=<..._test> npm run test:app` (API, refuses non-`_test` DBs), plus `test:db-audit`, `test:db-credits`, `test:db-hours`.
- Team admin accounts: seeded locked by `seeds/018_team-admin-accounts.sql`; set your password once with `npm run user:reset-password -- --username <name>` (PowerShell: `node src/cli/reset-staff-password.js --username <name>`).
- **Shared dev accounts (2026-12-05, Omar):** `seeds/020_shared-dev-accounts.sql` gives every database the 5 team admins, coordinator `dramira` and advisors `engsalmahammouda`, `engomarayman` with the same passwords (only Argon2id hashes are in the repo; Omar shares the passwords with the team). It runs only on `grad_project`, `*_dev`, `*_test`, and re-seeding resets these 8 accounts. Not for production. For these usernames it replaces the "locked, set your own password" line above.
- Staff accounts: `npm run user:create -- --role coordinator|advisor|admin --username <name> --name "<full name>"`. The password is typed at a hidden prompt. Usernames are stored lowercase. A lost staff password: `npm run user:reset-password -- --username <name>` (hidden prompt, signs out that account's sessions, audited).
- Frontend layout: `src/pages/{admin,coordinator,advisor,student,public,shared}`, `src/services/api`, `src/mocks`, i18n locales. `VITE_USE_MOCKS=true` today. `VITE_REAL_API_PATHS` (branch `feature/admin-frontend-integration`) sends chosen path prefixes to the real backend while the rest stays on mocks.
- **PR rules:** one feature per branch cut from current `main` (stacked branches are allowed when a branch needs unmerged work; merge them in order). Merge with a **merge commit** (never squash or rebase-merge). Before merging: confirm `git merge-base --is-ancestor origin/main origin/<branch>`, and run `npm ci && npm run migrate:up && npm run db:seed` twice on a fresh DB owned by `grad_app`.
- Commits: realistic size, plain human messages, no Claude attribution lines (Omar's rule).
- **Never commit the student extract, any CSV or any .xlsx.** Keep it in `source-files/`, which is git-ignored on branch `feature/backend-admin`.

## 5. Data we have

Uploaded files (not in repo): `ActiveStudentsAllProg_Anonymized.xlsx`, `CS-StudyPlan_Sep 24.xlsx` (8 old plan sheets), `CS_Old_Bylaws.pdf`, `CS_New_Bylaws_-_25.pdf`, two track images (Media, Big Data), `team_work_packages.xlsx`, thesis template and notes, `GRAD_1_REQUIREMENTS.pdf`, and the four contract docs.

**Active student sheet (verified):** 70,357 rows, 1,005 students, years 2016-2026, terms FALL / SPRG / SUMMER. Student IDs are 9-digit and **encrypted by the doctor for privacy**, so the ID year means nothing. Grades are **letters only**, no percentages. The doctor confirmed the letters are unchanged from the source.

| Curriculum | Students |
|---|---|
| Computer Science | 725 |
| CS-BigData&DataScience | 1 |
| Artificial Intelligence | 187 |
| Biomedical Informatics | 92 |

CS = 726 students. AI and BMI are loaded but excluded from the forecast. There is no `-25` curriculum label in the file.

Letters present: A+, A, A-, B+, B, B-, C+, C, C-, D+, D, F, P, TR, W, WP, WF, I, and blank (no grade).

Bylaw sources: old CS bylaw (credit system, 135 credits, 3 tracks incl. general) and the 2025 bylaw (Art. 36 courses, 4 tracks: data engineering and analytics, media informatics, software engineering, quantum computing). Track images (Media, Big Data) are **the most accurate course/prerequisite source** and win over bylaw tables.

## 6. Locked business rules (decision log)

**Bylaw and cohort**
- The two bylaws are independent. No equivalences. Headcounts of the two bylaws are **never added**.
- Cohort year = Year of the student's **earliest semester in the file** (SPRG < SUMMER < FALL within a year).
- Bylaw: cohort year <= 2024 -> `old_cs`; first semester in 2025 or later -> `bylaw_2025`. (Parked: 9 students whose first term is Spring 2025 take only old `CSCI` codes. Doctor to confirm. Until then the loader keeps them `old_cs`.)
- Old-bylaw students who took 2025 `CSC101/102/103/111` courses: those courses fill **no old slot** for now (logged as a data gap). 11 students.

**Credit caps (per term)**
- Old bylaw: first semester 19 (no overload). After the first year, CGPA above 3.0 -> up to 21. "First year" = the student's first 2 regular semesters (Omar, 2026-11-28). CGPA below 2.0 -> 13.
- 2025 bylaw: normal 18, first semester 18. CGPA 3.0 up to below 3.3 -> 21 after the first semester (**replaces the old NULL band**). CGPA below 2.0 -> 12. CGPA exactly 3.00 counts as eligible for 21.
- Graduating student takes **exactly the credits he needs**, even above his normal cap and even below 2.0 CGPA. "Graduating" = remaining credits fit in this term and it is his last term (computed from credits).
- Summer: 9 credits for graduating (per planning chat; verify the seed).
- Internship/training courses count toward the semester maximum for the old bylaw; 2025 training also counts (both decided). Internships are inside the degree total.
- Verify exact numbers against `seeds/001_bylaw-layer.sql` and the PDFs before coding. `credit_limit` rows are the source of truth.

**Standing and prerequisites**
- Standing bands (old bylaw): freshman 0-35, sophomore 36-70, junior 71-105, **senior 106+** passed credits.
- Senior Project I and II (`CSCI 495`, `CSCI 496`) need **99 passed credits** (decided; was 100 until 2026-11-28, lowered because every Intensive sheet reaches Year 4 Fall with 99; the bylaw says "8 core courses", the team overrides).
- Internships `CSCI 490` and `COMM 401` need **67 passed credits** (no senior standing). Doctor to confirm.
- `CSC 493` (2025) needs 87 passed credits: `requisite_type = 'credits'` with `min_credits_passed`.
- `CSCI 207` requires `CSCI 112` (track image). `SSCI 301` and `SSCI 105` are one course (loader maps 301 -> 105). `CSCI 459` and `CSCI 469` are in the elective lists. `NSCI 102` is seeded once, in one plan slot (the second slot on the two Media ENGL1 sheets is a sheet error, Omar 2026-11-28). An elective is **one box of 3 credits**, no per-course headcount (`choose_count = 1`).
- `CSCI 221` Logic Design lab = `physics_circuits` (15 seats); the 2025 twin `CSC 211` should match (proposed).
- `CSCI 467` prerequisite is `CSCI 322` (track image) not `MATH 301`/`CSCI 417` (bylaw text); the Big Data image also draws `CSCI 305` -> `CSCI 467`. `CSCI 221` prereq `PHYS 101` (track image, no "or concurrent"; changed 2026-11-28).

**Grades and attempts**
- Letter mapping (until percentages exist): `A+..D`, `P`, `TR` -> passed (TR credits count toward standing); `F` -> failed; `W`, `WP`, `WF` -> withdrawn (not a pass, retake next term); `I` -> unresolved; blank in the latest term (Fall 2026) -> active; blank earlier -> unresolved.
- No max-attempt rule. A repeat of a passed course is a new enrollment row in a later term.
- **Highest grade counts** for CGPA. **Confirmed by the doctor on 2026-11-27** (replaces old Art. 22 "latest grade" and the Art. 30 cap). Code: `bestAttemptPerCourse` in backend `src/services/student.service.js`; the forecast engine must reuse it.
- Pass test (bylaws): old >= 50%; 2025 >= 60% and final exam >= 30%. Cannot run on letters-only data, so `attempt_state` comes from the letter mapping above.
- Repeat demand (students retaking a passed course) uses the **past repeat rate per course** from history, not 0.

**Student paths and track (inferred from course history, no official source)**
- Track: only Media-track electives taken -> `media`; only Big Data -> `big_data`; **both -> `general`**; none -> NULL. `CSCI 451` counts as Media. General has no sheet: shared slots until Year 3 Fall, then track slots become elective boxes. Media and Big Data sheets are identical until Year 3 Fall except the Math_Intensive pair (cells H5, B16, B17 hold the same 3 courses in a different order; Kamel, PR #44), so a NULL track costs almost nothing before then. The general template copies the Big Data sheets (decided 2026-11-28).
- English path (proposed): took `ENGL001/001A/002/003` -> `intensive`, else `ENGL101` -> `english_1`. Math path (proposed): took `MATH100` or `MATH001` -> `precalculus`, else `MATH111` -> `calculus_1`. No evidence -> NULL, no sheet demand, counted in the run response. Unknown: what `MATH111I`/`MATH112I` mean (267 students). Ask doctor/registrar.
- Measured in the sheet: 37 Media only, 268 Big Data only, 53 both, 368 none.

**Sections and class sizes (provisional, doctor to confirm)**
- Lecture 60 (75 only when the advisor requests it), tutorial 30, computing lab 30, physics lab 15, circuits lab 15. Implied sections = `ceil(headcount / class size)`. No minimum to open, no section maximum. The coordinator decides openings. Class sizes are config, not bylaw, and not read from `course_component.max_students`.
- Courses offered every summer = those appearing in every summer of the history (derived from data).

**Roles and lifecycle**
- Roles: `student`, `coordinator`, `advisor`, `admin`. Admin accounts are for the five team members. Since 2026-11-29 seed 018 creates them in every database, locked (no password stored): `mora22t`, `hamzasalah`, `kamelwalid`, `aymanessam`, `abdelrahmanbassem`. Each person sets their own password once with `npm run user:reset-password -- --username <name>`. An account that already exists is left as it is. Admin duties: the 13 frontend admin pages.
- Student signup: university ID must exist in `student`, then username + Argon2id password, then onboarding.
- **Student sign-in by university ID alone (Omar, 2026-11-29):** `POST /api/auth/student-login` with the ID only, no password. The first sign-in creates the account (username = the ID in lowercase, no usable password). Risk accepted by Omar: anyone who knows a student's ID can open that student's record; the auth rate limit (20 per 15 min per IP) only slows guessing.
- **Advisor accounts (Omar, 2026-11-29):** created by an admin (CLI or admin Users page) or by self-signup (`POST /api/auth/signup/advisor`). A new advisor sees no student until assigned.
- **Advisor assignment (Omar, 2026-11-29):** table `advisor_assignment`, one advisor per student, many students per advisor. Coordinators and admins add, move and remove students (`/api/advisor-assignments`), audited. An advisor sees only their assigned students; any other student is 403. Coordinator/advisor/admin accounts are created by CLI (not self-signup).
- **Decisions 2026-12-01 (Omar):**
  - No password reset: the forgot/reset pages are removed. An admin resets a staff password with `npm run user:reset-password`.
  - No student password signup (2026-11-30): students only sign in with the university ID.
  - **All 1,005 students may sign in** for now, not only the 726 CS students.
  - Sign-out lands on the landing page.
  - **Owners:**
    - notifications and help pages (backend and frontend): Hamza;
    - soft delete for graduates and the summer form: Hamza;
    - the real import pipeline: Omar.
- Transferred and graduated students are **soft-deleted** and excluded from calculations (exact graduate cases unresolved). Added Phase 1 features: soft delete, course update, summer form. (Per-student custom plan: Phase 2.)
- Advisors will later be assigned a share of students. Not defined yet.
- AI recommends, a human approves. Each module and phase will have its own agents.

**Data-gap decisions (2026-11-28, Omar unless marked; source for each in brackets)**
- Prerequisite conflicts (table vs description): the **track images** win where they show the course [images]. Same as the table for CSCI 205, 217, 208/304, 311, 322, 451, 452, 455-459, 462-465, 469, ECEN 101; PHYS 101 has no course prerequisite. Different from the table: `CSCI 313` <- `CSCI 217`, `CSCI 305`/`404` <- `CSCI 217`, `CSCI 415` <- `CSCI 419` + `CSCI 311` [images]. Not on the images: `CSCI 471` <- 208/304, `CSCI 475` <- 315, `CSCI 479` <- 102/201 (table reading) [Omar].
- Table/sheet code pairs are the same course: 304/208, 201/102, 404/305, PHYS 101/101C, ECEN 101/101C; `CSCI 105` = `CSCI 201` too [Omar "I think so" + matching titles on the images; not confirmed by the doctor]. Workbook-only codes are official.
- Credits: `CSCI 221` = **one 4-credit course**, lab included, no separate 221L (Omar first said 3; changed 2026-11-29 because at 3 every old plan totals 134 < 135 and Intensive students reach Year 4 Fall with 98 < 99; students register one CSCI 221) [Omar, Kamel]. `CSCI 322` = 3, `CSCI 490` = 2, `MATH 001` = 0 (billed as 3; does not count toward the cap) and is the same course as the workbook's `MATH 100` (stored as MATH 100; lecture 2 + tutorial 2) [Omar]. MATH 111's 2 extra hours are a tutorial [Omar]. 2025 training/project block = 4 x 3 = 12 (heading "10" is a typo; Art. 11 and Art. 36 give 6 + 6) [bylaw].
- Old gen-ed elective "NSCI, SSCI or HUMA": any course from those three groups [Omar].
- Graduating student allowance wins over the low-CGPA cap (2025 Art. 10), with advisor approval; the forecast assumes approval [Omar; assumption marked].
- W/INC and F: the course is retaken; first attempt passed = done [Omar]. ENGL 001/002 follow the English placement test [Omar]. School-certificate prerequisites are always met [Omar]. No old/2025 equivalences (unchanged).
- Same-course pairs are stored as **one course under the sheet code** (102, 208, 305, PHYS 101C, ECEN 101C): the loader maps 201->102, 304->208, 404->305, PHYS 101->101C, ECEN 101->101C (like SSCI 301 -> 105) and requisites point at the sheet codes. `course_equivalence` stays old -> 2025 only. Reason: students and plan slots use the sheet codes (CSCI 102: 1,186 enrollments vs CSCI 201: 58), while 8 requisites pointed at CSCI 304 (5 enrollments) [Omar].
- `CSCI 495`: only the 99-credit rule; no "or concurrent" schema change (gap closed) [Omar + Kamel]. `CSCI 112` and the 6 workbook-only codes (CSCI 102, 208, 305, ECEN 101C, PHYS 101C, SSCI 105): `counts_toward_degree` and `counts_toward_registration_cap` true, like their table twins [Omar].
- The graduating allowance applies in fall and spring too (locked rule above). old_cs gets a fall/spring graduating `credit_limit` row with a null maximum and a note; the engine (Ayman) computes the remaining credits [Omar].
**Forecast engine decisions (2026-12-01, proposed by Ayman, accepted by Omar)**
- **Run completed:** a run is `completed` when every target course was processed, all rows were stored and the one transaction committed. Incomplete course data does not fail the run; the reasons are stored in the four incomplete counts. No separate run table (this is the current behaviour).
- **Planning term:** chosen by the coordinator; when none is chosen, the newest run's target term is the fallback (today's behaviour). Proposed storage (not built): an `is_planning_term` flag on `academic_term` (Kamel) and a coordinator route to set it (Omar).
- **Default information cutoff:** the latest term before the target with finalised results, i.e. with no `active` (blank-grade) enrollments; the coordinator can override it (the cutoff is already a required field of `POST /api/forecast-runs`). Only the New run dialog default is missing.
- **Class sizes:** now in the `class_size` table (2026-12-05, seed 019, defaults per component and per-course overrides, all `is_provisional` until the doctor confirms). `FORECAST_CLASS_SIZES` is the built-in fallback. No admin screen edits them yet.
- **Summer position:** a summer term belongs to the study year whose spring it follows (the summer after Year 1 Spring is Year 1 Summer). `studentPlan.service.js` (`planningPosition`) already does this; the engine's `slotForStudent` does not (it computes summer as the next year), so summer runs read the wrong sheet year. Fix (Ayman): move `planningPosition` into the engine utils and use it in both services.
- **Known Phase 1 limitation (question to Ayman):** rule 7 gives p = 0 to an eligible course that is not on the target term's sheet, so students behind their plan add no demand for earlier courses (part of why `CSCI 463` and `SSCI 105` show 0 against ~250 Fall 2026 registrations).
- **Carry-over (2026-12-05, Omar accepted, backend #73 merged; Ayman to review):** a failed or withdrawn course of the previous study year, same term type, joins a student's candidates (p = 1 when eligible; cap walk and rule 1 still apply). Measured on Fall 2026 against the extract's registrations: weighted error 0.561 -> 0.495 (forecast 1,535 -> 1,796 vs 2,274 registered). Not an accuracy claim: registrations also include students off their plan. See `docs/forecast-io.md`.
- Parked: which term holds 2025 "Track Compulsory 1/2" and the other 2025 entry paths (no 2025 student reaches semester 6 before 2027).

## 7. Forecast engine (Phase 1, Ayman)

Reads `docs/forecast-io.md` and `docs/evidence-format.md` (stale in places, see section 10). Summary:
- `POST /api/forecast-runs` body: `targetTermId`, `informationCutoffTermId` (must precede target). A spring run never reads the preceding fall's grades.
- Demand comes from `plan_template` / `plan_slot` (official sheets), not from "all courses whose prerequisites a student meets".
- Rules 0-7 in order, first match wins. Rules 4 and 6 only for the old bylaw with >= 30 prior attempts; otherwise `method = simple_count`. Rule 1 only fires with a term-type history pattern. Lines stored only for rules 1-6 and unresolved pairs. Rules 0 and 7 (`p = 0`) are not stored.
- Cap walk in official sheet order against the matched `credit_limit` maximum; `trimmed_by_cap` when exceeded. Null maximum trims nothing (counted). Null `counts_toward_registration_cap` is neither added nor dropped (counted). Unresolved pairs are not trim candidates and not in the sum.
- Headcount = unrounded sum of remaining `p` (`numeric(10,2)`). `is_incomplete` is generated from four counts. Show null as "-", never 0.
- Fixture check (Table 10): `1.00 + 0.80 + 0.25 = 2.05` headcount -> 1 lecture section. A second run must reproduce all columns except ids and timestamps.
- `PUT /api/offering-decisions` is separate and **built** (Omar, `feature/backend-coordinator-workflow`). The explanation service writes nothing and never stores answers.
- No MAE or accuracy figure in Phase 1 (waiting on Nile registration history). `is_evaluation_replay` stays false. When serving the synthetic set, show `SyntheticDataBanner`.

## 8. Current state (2026-11-27)

| Layer | State |
|---|---|
| Database schema (24 tables, 13 migrations on `main`) | Done, including the `admin` role |
| Reference seeds | Done on `main` (PRs #11 and #12 merged), with 64 open `data_gap` rows |
| Student and enrollment loaders | Both on `main` (`load_enrollments.sql` + `npm run db:import` in commit `01194f7`). No track/path inference yet |
| Node API, Omar | **On `main`** (PRs #13-#18, 2026-11-27): server, error envelope, cookie session, login/logout/me, `user:create`, signup, onboarding, `GET /api/student/academic-data`, `PUT/GET /api/offering-decisions`, admin role migration, `GET /api/admin/users[/summary]`, `contracts/errors.md`, rewritten `docs/api-contract.md`. 30 API tests pass. The old stacked branches are kept on GitHub (do not delete). Omar's admin account `mora22t` exists in his local `grad_project` |
| Forecast engine and API, Ayman | **Built** (2026-11-29, backend `feature/forecast-engine`): Ayman's engine (commit 3aadba4, authored by him) moved from his snapshot branch `feature/empirical-forecast-rules` (an unrelated copy of main at #43) onto current main, then fixed by Omar: runs use the Table 8 rules (`evaluateForecastPair`; his empirical model stored rule-0 lines the DB refuses and used an assumed 0.25 rate, so it stays in the utils as an experiment, not used), queries run one at a time in the transaction, one shared `bestAttemptPerCourse`, run/course shapes the coordinator pages read. `POST/GET /api/forecast-runs`, `/:runId/courses[/:courseId]`. Tests: 21 rule unit tests, 4 DB tests on the SYN fixtures (only rules 1-6 stored, headcount = sum of p, a second run reproduces every course row). On the real data a run takes 0.3 s but every headcount is 0: no student has a template until Kamel's track/path inference is merged. Old `feature/forecast-sections` (student extract in its history) is superseded; do not merge it |
| Coordinator forecast pages (2026-11-29, frontend #64) | Forecast runs (real runs, New run dialog with target and cutoff terms), Run details, Dashboard (from the run's course rows and the gap register), Course forecasts, course details and Section calculation (from the run's course rows) read the real engine when `/forecast-runs` and the coordinator paths are in `VITE_REAL_API_PATHS`. Sample data and invented figures (accuracy 94.8%, cohort 1,482) removed. Still mocks: course rules (Backend B) and AI explanations (FastAPI). Checked in headless Chromium on the SYN fixtures; real data still has headcount 0 until track inference |
| FastAPI + RAG | Not started (`ai/requirements.txt` only). Embedding model not chosen |
| Frontend | 47 page files, none a placeholder (2026-11-29). Reset password is an intentional redirect to forgot-password (email delivery not decided). Admin pages always use the real API (`BUILT_ON_BACKEND` in `src/services/http.js`); every other page uses mocks unless its path prefix is in `VITE_REAL_API_PATHS`. EN/AR, light/dark. 57 frontend tests |
| Frontend <-> backend | **On `main`** (PRs #22, #23): `VITE_REAL_API_PATHS` per-path switch, mock-session bridge after a real login, login form accepts a username, contract copy. Admin Users page runs on the real API (tested in headless Chromium). Everything else on mocks |
| Admin reference pages, Omar | **Merged** (`feature/backend-admin-reference`, `feature/admin-reference-pages`): real reads for Credit limits and Data gaps (`/api/admin/credit-limits[/summary]`, `/api/admin/data-gaps[/summary|/:id]`). Fields with no source in the DB stay null (gap severity, import links, credit-limit gap link). Both pages tested in headless Chromium on real seeded data. 34 API tests pass |
| Logout, skeletons, Bylaws (2026-11-27, **merged**) | Backend `fix/logout` (session_version revocation, logout always 204, `Cache-Control: no-store`) and `feature/backend-admin-bylaws` (audit_event table, bylaw status/effective_from_cohort, real Bylaws reads + writes, all audited; 36 tests). Frontend `fix/logout` (logout -> landing page, clears cache/remembered username/session storage), `feature/skeleton-loading`, `feature/admin-bylaws-page` (BUILT_ON_BACKEND list in http.js, field-error mapping, Users/Credit limits/Data gaps/Bylaws mock handlers deleted). Next page: Terms. Note: `npm run db:seed` overwrites seeded reference columns, so admin edits to them are reset; columns the seeds do not write keep admin values (ask Kamel) |
| All admin pages (2026-11-27, **merged**: backend PRs #19-#33, frontend #24-#36; migrations and seeds applied to `grad_project`) | Backend stack `feature/backend-admin-reference` -> `-bylaws` -> `-terms` -> `-users-writes` -> `-credit-limits-writes` -> `-data-gaps-writes` -> `-courses` -> `-grade-scales` -> `-programs` -> `-study-plans` -> `-audit` -> `-university-data` -> `-dashboard` (real reads + writes for all 13 admin pages, every write audited, sign-ins logged; 9 migrations incl. the `academic_term_calendar` view; 50 API tests pass on a fresh DB). Frontend stack `feature/admin-reference-pages` -> `-bylaws-page` -> ... -> `feature/admin-all-real` (all admin mocks removed, real-path list is `/admin`). Docs branch `docs/forecast-locked-rules`. Fields with no source stay null (department, degree, credit split, import links); imports/snapshots answer 501 NOT_AVAILABLE |
| Change password and CI (2026-11-27, merged) | `PATCH /api/me/password` (ends other sessions, keeps this one; audited) with a real dialog on the profile page (backend #35, frontend #38). GitHub Actions CI on every PR and on main: backend = fresh Postgres 16, migrate + seed twice, SYN fixtures, all 4 test suites; frontend = lint + build (backend #34, frontend #37) |
| Logout hardening (2026-11-27, merged, frontend #39) | Sign out does a full page load to /login; signed-in pages recheck `/me` on every page change; back/forward-cache pages reload; clearing user data keeps the session entry (set to null) so the screen cannot stay on the old user. Checked in headless Chromium: Back, typed URL and a second tab all end on /login, old token gets 401 |
| Error pages (2026-11-27, merged, frontend #40) | Errors shown as course-catalogue entries ("ERR 404" + address + a "Prerequisite" line). One page for 404, 403 (in shell) and the router error boundary (400, 401, 429, 500, offline, page crash); the shared in-page `ErrorState` uses the same card, keeps the server reason for 4xx and offers retry only where it helps. EN/AR, light/dark, phone width checked in headless Chromium. The two error pages are no longer placeholders |
| Session-expired page (2026-11-27, merged, frontend #41) | A session that ends inside the app (expired cookie, sign-out in another tab, password changed elsewhere) shows `/session-expired`: the 401 card with the page the user was on and Sign in back to it. The page clears the user once shown. Deliberate sign-out and signed-out visits still go to /login |
| Frontend tests and API inventory (2026-11-27, merged: frontend #42, backend #37) | Vitest + Testing Library: 20 tests for sign-in/sign-out/ended session and error kinds, run in CI (`npm test`); they found and fixed a wrong Sign-in target after a 401 on page change. Backend `docs/frontend-api-inventory.md` lists every frontend call and its status |
| Coordinator data gaps and route proposal (2026-11-27) | `GET /api/data-gaps` for coordinators built and merged (backend #38, 55 API tests). Draft PR #39 proposes four read-only coordinator routes (terms, bylaw reference, study-plan baseline list/detail) for Ayman to approve, with 4 questions (run status, planning term, default cutoff, class sizes). Student `my-courses`/`dashboard` not built: need Ayman (eligibility, forecast) and Kamel (track inference) |
| Decision saves audited (2026-11-27, merged, backend #40) | `PUT /api/offering-decisions` writes `offering_decision.saved` to the audit log in the same transaction (before/after of flags, notes, forecast row). 56 API tests. A later decision-history route can read from it without a new table |
| Motion system (2026-11-27, **merged**, frontend #43, 11 commits) | Adds `motion`, `gsap`, `@gsap/react`. `src/motion/` (tokens, GSAP setup, modal presence, `ModalSlot`, variants). CSS page entrance on every signed-in page; Motion for dialogs/drawers (exit keeps content frozen, Escape instant), menus, toasts, tab/nav indicators, Help accordion; GSAP for landing/sign-in/password intros, scroll reveals and run-details charts. Reduced motion honoured. 13 admin pages mount form dialogs through `ModalSlot`. Every commit lints and builds; 20 tests pass; all 13 admin pages checked with real test-DB data (no errors, no failed calls). Not measured: real-device frame rates, 1024 px tablet. Seen while checking, not caused by motion: admin dashboard gap meters show the raw key `severity.null` |
| Kamel seed fixes and password reset (2026-11-28, merged: backend #41, #42, #43) | #41 seeds the team decisions (2025 3.0-3.3 band 21, old summer graduating 9, old standing bands 0/36/71/106, CSCI 490/COMM 401 at 67 credits, CSCI 495/496 at 100, CSCI 467 -> CSCI 322, counts_in_gpa for 7 old courses); upgrade path tested on an already-seeded DB; applied to `grad_project`. #42 docs only (replaces the closed #36). #43 adds `npm run user:reset-password` for staff |
| Data gaps settled (2026-11-28) | All 58 open gaps answered except the parked 2025 Track Compulsory placement; decisions in §6 "Data-gap decisions". Seed work handed to Kamel (4 stacked PRs, started 2026-11-28), engine rules to Ayman. Frontend PR #45 (`fix/gap-severity-null`, merged): dashboard gap meters no longer print the raw key `severity.null`; 22 tests pass. Not done: CORS for `127.0.0.1:5173` would not help, because the `SameSite=Strict` cookie from `localhost:3000` is cross-site from `127.0.0.1`; open the app at `localhost:5173` |
| ACOPS logo (2026-11-28, frontend PR #44, `feature/acops-logo`, **merged**) | The ACOPS mark (navy `#001060`) is now the tab icon (`public/favicon.svg`, was the Vite default) and replaces the generic school glyph on the Login and Forgot-password brand panels (`src/components/common/AcopsMark.jsx`, draws in currentColor). Nile University logos unchanged. Lint, build and 20 tests pass; Login checked in headless Chromium |
| Dev setup fixes (2026-11-28, frontend PR #46, `fix/dev-localhost`, merged) | Dev server redirects `127.0.0.1` to `localhost` (the session cookie only works there); `jsconfig.json` drops the deprecated `baseUrl`. Lint, build, 22 tests pass |
| Docs (2026-11-28/29, merged: backend #45, #46, #47) | `docs/BRIEF.md` is now in the backend repo; the local `~/github/grad/BRIEF.md` is a link to it. `forecast-io.md` has the ordered rules (report Table 8) and the Table 10 example; locked-decision tables updated (99 credits, first year, graduating row, same-course pairs). `test:app` runs its files one at a time (#46; they share one database) |
| Logging (2026-11-29) | Backend #48 **merged**: pino request log (method, path, status, time, user id, `X-Request-Id`), errors with stack, slow (> `SLOW_QUERY_MS`, 200 ms) and failed database queries without parameters; terminal + `logs/app.log` (daily, 14 kept, git-ignored); cookies, tokens and passwords redacted. Backend #49 (draft, **needs Ayman's approval**): `POST /api/client-logs`. Frontend #47 (draft, waits for #49): browser logger for crashes, unhandled errors and 5xx/unreachable API calls |
| Language and theme (2026-11-29, frontend PR #48, `fix/preference-sync`, merged) | The browser's choice (login page, header, profile) stays after sign-in; the account's saved choice only fills in a setting the browser has never chosen. Profile save sends light/dark, not `system` (was refused). 24 tests. Header toggles save to the account too (frontend #62, 2026-11-29) |
| Empty branches | Backend: the 18 branches with no own commits and no PR (all at `eda0bba`) were deleted on 2026-11-29; every branch with work is kept. Frontend: the 5 branches with no own commits and no PR (`advisor-ui`, `coordinator-frontend-integration`, `offering-decision-ui`, `student-auth-ui`, `student-frontend-integration`) were deleted on 2026-11-29 |
| Coordinator and advisor pages, Abdelrahman (2026-11-29, frontend PRs #49-#56, merged) | Coordinator: data gaps, offering decisions, rule reference, study-plan baseline, course forecasts, forecast details, section calculation, offering-decision history, AI explanation; navigation keeps the chosen term and run between pages. Advisor (Phase 2, mocks only): dashboard, students, student overview, student courses, offering information, offering forecast. #56 was reworked before merging: its second copies of the forecast pages and its rewrites of the dashboard and run pages were dropped (main kept #53-#55), a missing helper restored, one flaky advisor test fixed. All on mocks: offering decisions stay on mocks until real terms (#39) and forecast rows (Ayman) exist, because mock course/term ids would save wrong rows; data gaps always uses the real API (frontend PR #58, `/data-gaps` in `BUILT_ON_BACKEND`). Proposal reads (bylaw reference, study-plan baseline, decision history, advisor) refuse the real API with `501` until a route is in the contract. 57 tests, lint and build pass |
| Coordinator reads (2026-11-29, backend #39, #52, frontend #58, #60, merged) | `GET /api/coordinator/terms`, `/bylaw-reference`, `/study-plan-baseline[/:templateId]`, `/decision-history` (one row per `offering_decision.saved` audit event, values replayed; no new table). Read only, coordinator only, reuse the admin reads. **Merged on Omar's decision before Backend B's review; Ayman still to review** (he may change shapes). Null until Ayman answers #39's 4 questions: planning term, default cutoff, latest completed run, class sizes; study-plan student counts wait on Kamel's track inference. 62 API tests. Frontend: data gaps always real (#58); rule reference, study-plan baseline, offering decisions and decision history call the backend only when their paths are in `VITE_REAL_API_PATHS` (#60), because the forecast pages are still on mocks and link mock course ids. Checked in headless Chromium against the test database |
| Advisor and student backend (2026-11-29, backend `feature/advisor-accounts` -> `feature/student-plan-routes` -> `feature/advisor-routes`, stacked, not merged) | Student sign-in by university ID, advisor signup, `advisor_assignment` migration and assignment routes (coordinator and admin). One shared plan service (`studentPlan.service.js`): plan sheet, position, remaining courses, requisite eligibility and credit cap through the forecast engine's functions, newest run and decision per course. On it: `GET /api/student/dashboard`, `/my-courses`, `/expected-offerings[/:courseId]` and the six `/api/advisor/*` reads. 84 API tests pass on a fresh database (14 new). Frontend not wired yet: login page, advisor signup page, assignment page, student and advisor pages still on mocks. Seen while testing: requisites still point at `CSCI 304` instead of the sheet code 208 until Kamel's seed branches merge. Planning term is an assumption (the newest run's target term) until Ayman answers |
| No mock data, student pages real (2026-11-30/12-01, merged: backend #58-#61, #65, #66; frontend #65-#72, landed by #67 and #71) | Advisor and student backend merged (§6). Kamel's seed stack merged (#65): General track, credits, rules, prerequisites, gen-ed pool, 60 gaps resolved. Frontend has **no mock data**: every call goes to the backend; calls with no route (notifications, help, course rules, explanations) fail with `NOT_WIRED` and the page shows "Not connected yet". Test fixtures live in `src/test/mockApi`. Student pages (Hamza #68 + fixes #69) read only real data, with dark-mode-safe colours. No student signup, password reset dropped (#72). Open: the General sheets total 138 instead of 135 (one extra box; Kamel to fix, doctor to confirm the bylaw's 12 credits). Stacked PRs twice landed on their base branches instead of `main` (#59, #60, #66, #69, #70); merge stacks bottom-up and retarget each PR to `main` first |
| Track inference and first real forecast (2026-12-01, backend #68 merged) | Kamel's `feature/db-loader-track-paths` landed on `main` (doc conflicts resolved; 85 API tests + DB suites pass, CI green). `grad_project` reseeded (the `general` track row was missing) and `load_students.sql` run on the real extract: tracks **268 Big Data, 53 General, 37 Media, 368 none** (= §6 measurements); 692 of 726 CS students have both paths. First real run, target Fall 2026, cutoff Summer 2026 (0.7 s): 50 courses, 14 non-zero, total headcount 499.6. Compared with the Fall 2026 registrations already in the extract it is far too low for Year 3 courses (CSCI 313: 1 vs 229 registered; 311: 1 vs 228; 322: 1 vs 221) and closer for Year 4 (CSCI 415: 164 vs 250; COMM 401: 142 vs 104). Cause (measured): **407 of 726 CS students have no plan template**; cohort 2024 (Year 3 now) has 5 of 290 with a template, because track courses start in Year 3 Spring, so their track is still null. The engine reads only rows up to the cutoff (checked). Also 0 forecast vs ~250 registered for CSCI 463 and SSCI 105: not yet investigated. The run stays in `grad_project` for the coordinator pages |
| Team accounts, lint, tests, manual (2026-11-29, merged: backend #53, #54, frontend #61, #62; #63 open) | Seed 018 creates the 5 team admin accounts locked (`!locked`, no password stored); each owner sets a password with `user:reset-password`. Backend `eslint.config.js` added, two findings fixed, CI runs lint. Flaky frontend auth test fixed (cleanup before clearing the shared query client). Header toggles save language/theme. Frontend `docs/admin-user-manual.md` (#63). Kamel's 3 unmerged branches checked: only `forecast-io.md`/`evidence-format.md` conflict (Track row); on main + his branches, seeds twice and all suites pass (63 API tests) |
| Plan work of 2026-12-05 (backend #71-#79, frontend #74-#75, all merged; AI excluded) | **Forecast:** null-track students use the General template (322 -> 661 of 726 with a template); summer terms read the right sheet year; **carry-over** of failed or withdrawn courses of the previous study year (Fall 2026 weighted error 0.561 -> 0.495; Ayman to review). **Student status** (graduated / transferred): admin route with evidence, audited, ends sessions, blocks sign-in, leaves the forecast, advisors see history only (frontend #74). **Coordinator surface:** planning-term flag and route, `is_finalised` and default cutoff, `GET /courses/:id/rules`; the New run dialog defaults to the newest finalised cutoff. **Notifications** table, routes and three events (assignment, forecast ready, decision saved). **Recorded imports:** `db:import` records batches, issues and snapshots, `--again` re-imports; admin Imports and University data pages read them (upload stays 501, faculty empty). **Class sizes** in a `class_size` table (all provisional). `database-design.md` refreshed (§19a). Drafts #49 and #47 closed. **Final check:** `main` lint, 4 DB suites, `test:app` 103 and frontend 90 tests pass on a fresh database; a 25-step end-to-end scenario on a copy of the real data passes (sign-in by all roles, forecast, decision, assignment, notifications, status change, import records, second run identical). **Applied to the real `grad_project` (2026-12-05):** after a backup, migrations student-status, planning-term, notification, import-batches, class-size (27 in all), `db:seed` (no admin edits existed in the audit log), and `db:import -- --again` (31,125 enrollments, 2 batches, snapshot `registration-v1`); Fall 2026 run `9a327ade` stored (forecast 1,790 vs 2,274 registered, weighted error 0.496). |
| Requisite fix and behind-plan rate (2026-12-05, **open PRs, not merged**: backend #87 and #88, independent) | **#87 `fix/requisites-sheet-codes` (Kamel's area, needs his review):** seed 009 still pointed ten old-bylaw requisites at table codes (CSCI 304, 404, 201, PHYS 101, ECEN 101) although students and plan slots use the sheet codes (§6, 2026-11-28), so those prerequisites were never met. CSCI 221, 315, 417, 419, 451, 461, 464, 472 and 205 got almost no demand (Spring 2026: CSCI 221 forecast 0 vs 235 registered). Seed 009 now writes the sheet codes and relinks existing rows (delete if the sheet-code row exists, else update in place; old_cs requisites stay 55); audit policy and `test-credit-requisite.js` updated. Reseeded on `grad_project` (backup `~/db-backups/grad_project_20261205_2015.dump`, 0 table-code requisites left). **#88 `feature/forecast-behind-plan` (needs Ayman's review and Omar's decision):** rule 7 no longer gives p = 0 to every eligible course off the target sheet. A course from an earlier study year of the same term type, never attempted, gets p = the **behind-plan rate** (per course, past terms of that type before the cutoff, among students enrolled the previous regular term: owed pairs that registered / owed pairs, at least 30 owed pairs; stored as rule 5, reason `behind_plan_rate`, method `rates`). Replay of past terms, mean weighted error: baseline 0.527, with the rate 0.518, with the seed fix as well 0.399 (Spring 2026 0.730 -> 0.440). Replays are slightly optimistic (track and paths inferred from the whole history) and are regression measures, not accuracy claims. **New Fall 2026 run `eb266249` on `grad_project`** (seed fix only, #88 not merged): 50 courses, 9 incomplete, 78 students without template, forecast 1,863 (previous run 1,790); against all 2,497 Fall 2026 registrations in the extract the weighted error is 0.505 (previous run 0.523 on the same basis; the 0.496 above uses CS students only). Test database `grad_project_test` rebuilt like CI (fresh, migrate, seed twice, SYN fixtures; `test:app` 107 of 107); throwaway databases `grad_backtest` and `grad_project_chk_test` dropped. |
| Thesis and deliverables (2026-12-05, branch `docs/thesis`) | Thesis (6 chapters, 8 appendices, 27 figures, 26 tables, 24 verified references) as Markdown in `docs/thesis/`, built into Word with `docs/thesis/tools` (checks every citation, figure and table). Standalone documents built from the same sources: Phase 1 report, literature survey, system analysis pack, AI dossier, methodology document, manual, charter with risk sheet and plan, updated change log with weekly logs. A 12-slide pitch deck (`build-deck.mjs`) and an A3 poster. Screenshots captured from the running system on a copy of the real data. Back-end README rewritten. Outputs go to `deliverables/` next to the repos, not into git. **Not checked:** the Word, deck and poster files were validated structurally but never opened in Word or PowerPoint here (no renderer); the deck was not rendered. |

## 9. Known mismatches and risks

1. **Contract vs frontend:** the frontend makes 116 API calls: 83 built, 6 planned in the contract, 21 mock only (no contract entry, no backend owner), 6 advisor (Phase 2). Full list in backend `docs/frontend-api-inventory.md` (rechecked 2026-11-29 after frontend #49-#56; same 116 calls).
2. **Rules in mocks:** eligibility, CGPA and cap checks are in frontend mocks. The mock CGPA counts every attempt (not highest) and hardcodes standing numbers; numbers change when pages switch to the real API.
3. **Real data vs forecast:** after the null-track rule and carry-over, Fall 2026 forecasts 1,790 against 2,274 registered (weighted error 0.496, CS students, same extract). Large gaps remain for some courses (CSCI 495: 56 vs 256, CSCI 417: 1 vs 55). After the requisite fix (#87) the newest run is 1,863 (§8). **Data limit, not a code bug:** the extract has no `bylaw_2025` student and no cohort after Fall 2024 (the 2024 cohort is the newest), so the engine, which forecasts only students in the `student` table, gives 2025-bylaw courses 0 and cannot forecast new intake. No intake number may be invented; state this as a limitation. Registrations also include students off their plan, so this is not an accuracy claim.
4. **Skipped course codes (enrollment import):** `HUMA001` (570), `ARTS201` (478), `ARTS205` (388), `PSCI201` (119), `ENGL001A` (60), `CSCI482` (34), `PSYC201` (34), plus remedial and 2025 codes.
5. **Letter data is suspiciously even** (each grade ~1,600-1,800 rows). The doctor says it is unchanged.
6. **Admin page mocks invent fields** with no DB column (bylaw `status`/`effective_from_cohort`, term `status`/dates, course `is_active`, gap `severity`, `verified_against_pdf`, ...). Audit, imports and university-data pages need new tables. Only Users is wired.
7. **Seed gaps found:** `counts_in_gpa` is NULL for 7 old courses including `CSCI 102`, `CSCI 112`, `CSCI 208` (left out of CGPA); old standing bands not seeded (old-bylaw standing shows null).
8. **Profile page sends `phone`**; there is no column, so the real API answers 400.
9. **Shared header** logs "No queryFn was passed" for the notifications unread count on every signed-in page (Hamza's area; may be fixed in his unpushed work).

## 10. Stale docs and pending changes

Rewritten (on `main`): `docs/api-contract.md`, new `contracts/errors.md`. Updated on `main` (backend #45, #47, 2026-11-28/29): `forecast-io.md` and `evidence-format.md` (locked-decision tables, ordered rules, Table 10).

Still stale: `database-design.md` (Kamel's doc). His unmerged branches `feature/db-seed-fixes-pools-cap`, `feature/db-general-track-template` and `feature/db-loader-track-paths` already edit it, so it is left to him. On `main` it still says:
- Old "first year" undefined and `first_year_undefined_student_count` -> now the first 2 regular semesters.
- `CSCI 495`/`496` need 100 credits -> now 99.
- Training/internship `counts_toward_registration_cap` null -> now true.
- Pass test from percentages only -> the data has letters only; `attempt_state` comes from the letter mapping (§6).
- No mention of the same-course pairs stored under the sheet code, or `CSCI 221` as one 4-credit course (§6).

Code and seed changes still to make (Kamel unless noted):
- Seed: 2025 3.0-3.3 band at 21; old standing bands (0, 36, 71, 106); old summer 9 graduating row; `CSCI 490`/`COMM 401` credits 67; `CSCI 495`/`496` credits 99 (was 100); prerequisites from the 2026-11-28 data-gap decisions (313, 305, 415, 467, 221, 471, 475, 479; pairs 304/208, 201/102, 404/305, 101/101C as one course); `CSCI 221` stays 4 credits; `CSCI 459`/`469` into their track pools; `counts_toward_registration_cap = true` for `CSCI 490`, `COMM 401`, `CSC 291`, `CSC 391`; graduating allowance over the low-CGPA cap; one `NSCI 102` slot on the Media ENGL1 sheets; close the answered gaps in seed 017; `CSC 211` lab kind; `general` track row and template; gen-ed course seeds; `counts_in_gpa` for the 7 NULL old courses.
- `load_students.sql`: done (backend #68, run on `grad_project` 2026-12-01). The 9 Spring-2025 starters stay `old_cs` until the doctor answers. 34 CS students still have no English or math path (Kamel to check).
- Ayman: forecast engine merged (see §8). Summer-position fix done (#73, 2026-12-05); the Table 10 unit test exists. Still open: review of carry-over, review of the behind-plan rate (#88, changes what rule 7 excludes), the Table 10 DB fixture rows if wanted (`1.00 + 0.80 + 0.25 = 2.05`), the section-calculation reads (`/coordinator/forecast-runs/:runId/sections`), and deleting the superseded `feature/forecast-sections` branch (it holds the student extract).
- Hamza: drop `phone` from the profile save (or Kamel adds a column).

## 11. Open questions

**Doctor / registrar**
1. Are the 9 Spring-2025 starters (taking old codes) new bylaw?
2. Are 67 passed credits correct for `CSCI 490` and `COMM 401`?
3. What are `MATH111I`, `MATH112I`? Is `HUMA001` the same as `HUMA 101`? What is `CSCI482`?
4. Which old course does each of `CSC101/102/103/111` replace?
5. Confirm class sizes (60, 75 on request, 30, 30, 15), the 2025 cap numbers, and the old summer rule.

6. Old bylaw pp.21-22 and p.30 list 12 credit hours of General track electives, but the official Media and Big Data sheets give each track 9 within 135. General plans use 3 boxes until confirmed.

Answered: highest grade counts for CGPA (doctor, 2026-11-27).

**Team**
12. **Students with no track (decided 2026-12-05, Omar; merged, backend #71):** until the track electives (Year 3 Spring or Year 4 Fall) all students share one sheet, so a student with a null track matches the General template of their bylaw (picked by English and math path). Students who chose a track keep theirs. Non-normal students are Phase 2. On `grad_project`, students with a template went 322 -> 661 of 726; 65 still have none (missing English or math path, or no General track).
13. **Summer form (owner Hamza):** no scenario is defined (the 2025 bylaw summer case); nothing is built. Needs the rule.
14. **Ayman:** review carry-over (a locked Table 8 rule changed), the merged coordinator routes, and the new planning-term route.
15. **Real database (done 2026-12-05, see §8):** migrations, seeds and the re-import are applied.
16. **Notifications not produced yet:** offering-decision notices for students and advisors, account, import and data-gap events.
17. **Graduation paperwork (everyone):** charter, risk sheet, Gantt, Phase 1 report, literature survey, analysis pack, methodology, change log, thesis, manuals (only the admin manual exists), deck, poster, defense.
19. **Placeholders in the documents (Omar):** student IDs and the supervisor's family name on the title pages, the roles of Hamza and Abdelrahman (taken from the branch split, inferred), and the date. User testing is stated as not done; no usability findings exist.
20. **Dead routes (Omar decides):** `POST /api/auth/signup/lookup` and `POST /api/auth/signup` (student password sign-up) are still in the back end although the front end dropped sign-up (decision 2026-11-30). They look removable; a student who never signed in could set their own password through them.
21. **Kamel (#87):** review the requisite fix; check other places that may still use the twin codes (elective pool members, `course_equivalence`; not checked); decide whether the table-code course rows (CSCI 304, 404, 201, ECEN 101, PHYS 101: 5, 3, 58, 13, 17 enrollments) stay separate; 65 CS students still match no template (no English or math path); the skipped codes in item 18(b). After merging, everyone runs `npm run db:seed`.
22. **Omar (#88):** decide whether the behind-plan rate becomes a stated change to Table 8 rule 7 (needs Ayman's review first). A permanent backtest script does not exist yet (only a scratch copy); forecasting elective and general-education pools as totals is not built.
18. **Forecast gaps, diagnosis (2026-12-05, needs Omar and the doctor):** (a) **CSCI 495 (54 forecast vs 256 registered):** its registrants (224 of 256 are cohort 2023) have a median of 93 passed credits in our data (98 if each skipped course code such as ARTS201 and ARTS205 counted 3 credits), against the 99-credit rule we coded; the bylaw's own wording is "8 core courses". Real students register below our rule, so either the rule or the credits we count are wrong. The same check on COMM 401 (67 credits): 19 of 104 registrants are below 67. Decide with the registrar how the rule is applied before changing it. (b) **Skipped codes** `ARTS201` (498 rows), `ARTS205` (407), `PSCI201` (120), `CSCI482`, `PSYC201`: they carry credits we do not count; they need course rows (doctor/Kamel). (c) **Electives and general education** (CSCI 417 1 vs 55, SSCI 101 134 vs 37, HUMA 103 72 vs 0): an elective is one box with no per-course headcount by decision, and general-education slots name one course while students pick any course of the pool, so per-course numbers cannot match; only totals can.
6. New-bylaw summer form scenario and exact soft-delete cases for graduates (owner Hamza); owners of AI A and B and the FastAPI skeleton.
7. 2025 "graduating" definition in code (old and 2025 "first year" = first 2 regular semesters, decided 2026-11-28).
8. Admin pages: decided "real data only" (2026-11-27). Open: should Kamel add real columns later for values the team can source (gap severity, bylaw status, term dates)?
9. Decision history: answered 2026-11-29, no new table; `GET /api/coordinator/decision-history` reads the audit log (backend #52).
10. May admins save offering decisions?
11. For Ayman: the four #39 questions (run completed, planning term, default cutoff, class sizes) and the summer position were **answered 2026-12-01** (§6). Still open: review the merged coordinator routes; say whether `GET /courses/:id/rules` (a plain requisite read) can move to Omar; approve backend #49; whether rule 7's zero for students behind their plan stays a stated Phase 1 limitation; review the null-track template change (question 12).

Parked: doctor items 1 and 4 do not block Phase 1 work.

## 12. Next steps (in order)

1. Everyone pulls `main` in both repos, runs `npm install`, `npm run migrate:up`, `npm run db:seed`, and signs in again.
2. Omar applies the new migrations and seeds to the real `grad_project` and re-imports with `--again` (§11 q15), then reruns Fall 2026.
3. Merge #87 (after Kamel's review) and #88 (after Ayman's review and Omar's decision), then reseed and rerun Fall 2026. Then the remaining gaps (CSCI 495, pools), then Ayman's review (§11 q14).
4. Doctor and registrar answers (§11, doctor list), then confirm the class sizes and clear `is_provisional`.
5. Summer form rule (§11 q13), then Hamza builds it.
6. AI (excluded so far): FastAPI skeleton (owners to be named), then `POST /api/explanations`; it slots in once forecast rows are credible.
7. Thesis, risk log, manuals and the other graduation deliverables in parallel (§11 q17).

## 13. Working agreement for Claude Code

- Start every session by reading this file, then `git status`, `git log --oneline -15` and the open PRs in both repos.
- Keep changes to the smallest thing that solves the task. One concern per branch and per PR.
- Never invent a business rule. If a rule is not in section 6, check the bylaw seed or ask Omar, and list the question.
- Mark each statement you give as confirmed fact, assumption, proposal or approved decision.
- Do not add Phase 2 routes or tables. Do not put business rules in frontend code or in FastAPI.
- Do not run destructive DB commands against anything but a throwaway `_test`/`_dev` database. Never commit credentials, CSVs, xlsx files or the student extract. Never write passwords into files or memory.
- When the repo and this file disagree, report the difference before changing anything.
- After finishing a task, update section 8 (current state) and section 11 (open questions) of this file.
