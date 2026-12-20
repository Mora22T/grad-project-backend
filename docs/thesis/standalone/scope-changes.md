# Scope Changes and Realized Risks

This document is the updated risk and change log required at the end of the implementation phase. It records what changed in the scope since the project plan, which features were dropped or delayed, which risks actually happened and how they were handled. It is followed by the full list of merged pull requests of both repositories, which is the factual record of what changed and when. The reasons given here are the ones recorded in the project decisions; where a reason was not recorded, the document says so.

## Changes Since the Plan

- **Schema.** The plan agreed a schema of 22 core tables. The database has 39 tables: 31 at the first delivery and eight added after it (chat messages, add/drop requests and their items, saved student plans and their slots, next-term intents, expected intake, and pool lines of a forecast run). Seven of the first 31 were added during implementation: the audit log, advisor assignment, notifications, import batches, import issues, data snapshots and class sizes. One table in the design, the bylaw passages for the explanation service, was not built.
- **Explanation service.** The plan kept a language-model support layer off the critical path. It was not completed: the interface entry points exist and say "Not connected yet", and the design is documented. This is the main promise that was not met.
- **Student sign-up.** The plan allowed an optional thin student sign-up. It was replaced on 29 and 30 November 2026 by sign-in with the university ID alone, a decision of the project lead who accepted the risk that anyone who knows an ID can open that student's record. The password reset pages were dropped on 1 December 2026, because an administrator resets a staff password with a command.
- **Advisor views.** The advising module was reserved for Phase 2. On 29 November 2026 the read-only advisor views of assigned students were moved into Phase 1; advising cases, messages and plans stayed in Phase 2.
- **Import.** The plan listed an import pipeline with a validation report. It was delivered as a command-line import that records batches, issues and snapshots. Upload from the browser was not built.
- **Accuracy measurement.** The plan deferred an error measurement on a hidden semester until the university provides registration history. It was replaced by a comparison with the registrations of Fall 2026 in the same extract, which is reported as a first measurement and not as accuracy.
- **Front end first on mock data.** The front end was built first on mock data and then moved to the real API; on 30 November 2026 all mock data was removed from the application so that a missing route is visible.
- **Additions to Phase 1.** Student status (graduated or transferred), notifications, a planning term and an editable class-size table were added late because the workflows needed them.
- **The 2025 bylaw.** Its rules are implemented, but no student on that bylaw is present in the extract, so it is tested on synthetic data only.

## Rules That Changed

The number of passed credits for the senior project was lowered from 100 to 99 on 28 November 2026, because every intensive plan sheet reaches the fourth year with 99. The first year was defined on 28 November 2026 as the first two regular semesters. One course was changed from three to four credits on 29 November 2026, because at three credits every old plan totalled 134 credits instead of 135. Each change was made in the seeds and the tests together.

## Features Delayed or Dropped

Delayed: the explanation service, the summer form for the 2025 bylaw (no scenario is defined), an editing screen for the class sizes and the planning term in the administrator pages, and the faculty roster (no source file). Dropped from the application: the student password sign-up and the password reset pages.

## Risks That Happened and How They Were Handled

The risks that occurred, with their handling, are in the risk register of the risk and ethics sheet of this package: disagreeing rules between sources were handled with an order of authority and a data-gap register; the limited data led to a rule-based forecast with honest metrics; the unfinished explanation service was reported as a limitation; and front-end and back-end drift was handled by a written contract and the removal of mock data. One finding is still open: the registrations of the senior project show that students register with fewer passed credits than the rule we coded, and the program has to say which rule it applies.

## Pull Request Record

Generated on 5 December 2026 from the merged pull requests of both repositories, by week (the Monday that starts the week), newest first. The titles are the pull request titles, not an edited summary.

### Backend (grad-project-backend), 82 merged pull requests

**Week of 2026-11-30**

- #84 Docs: change log draft and the forecast gap diagnosis (merged 2026-12-05)
- #83 Admin API to read and edit the class sizes (merged 2026-12-05)
- #82 Audit: a student with no track matches the General template (merged 2026-12-05)
- #81 Notifications: offering decisions reach affected students and advisors (merged 2026-12-05)
- #80 Brief: state of 2026-12-05 after the plan work and the final check (merged 2026-12-05)
- #79 Docs: refresh database-design.md for what was built (merged 2026-12-05)
- #78 Class sizes: move from a constant to a table (merged 2026-12-05)
- #77 Import pipeline: record imports, issues and snapshots (merged 2026-12-05)
- #76 Notifications: table, routes and the first three events (merged 2026-12-05)
- #75 Coordinator surface: planning term, default cutoff data, course rules (merged 2026-12-05)
- #74 Student status: graduated and transferred students (soft delete backend) (merged 2026-12-05)
- #70 db: General track uses 3 elective boxes (merged 2026-12-05)
- #69 Brief: first real forecast run, engine decisions (merged 2026-12-05)
- #72 Forecast: summer terms read the sheet of the year they follow (merged 2026-12-05)
- #73 Forecast: summer position fix and carry-over of failed or withdrawn courses (merged 2026-12-05)
- #71 Forecast: students with no track use the General template (merged 2026-12-05)
- #68 Loader infers bylaw, track and English/math paths (merged 2026-12-01)
- #67 Docs: 2026-12-01 decisions, owners and API inventory (merged 2026-12-01)
- #66 Name the student's assigned advisor in the academic record (merged 2026-12-01)
- #65 Kamel's seed stack: general track, credits, rules, prerequisites, gen-ed pool (merged 2026-12-01)
- #62 db: credits and rules team decisions (merged 2026-12-01)
- #64 db: old_cs prerequisite decisions (merged 2026-12-01)
- #63 db: old_cs gen-ed pool, NSCI 102 fix and 15 decided gaps (merged 2026-12-01)

**Week of 2026-11-23**

- #61 Land #59 and #60 on main (student plan routes, advisor reads) (merged 2026-11-29)
- #60 Advisor reads over assigned students (merged 2026-11-29)
- #59 Student plan views: my courses, expected offerings, dashboard (merged 2026-11-29)
- #58 Student sign-in by university ID, advisor signup, advisor assignment (merged 2026-11-29)
- #57 Docs: forecast pages wired (inventory, brief) (merged 2026-11-29)
- #56 Forecast engine (Ayman) on current main, running the Table 8 rules (merged 2026-11-29)
- #55 Update the brief (2026-11-29, second pass) (merged 2026-11-29)
- #54 Backend lint: add the ESLint config and run it in CI (merged 2026-11-29)
- #53 Seed the team admin accounts (locked) (merged 2026-11-29)
- #52 Coordinator reads: terms, bylaw reference, study-plan baseline, decision history (merged 2026-11-29)
- #39 Proposal: read-only coordinator routes and decision history (needs Backend B approval) (merged 2026-11-29)
- #51 Update the brief and the API inventory (2026-11-29) (merged 2026-11-29)
- #50 Update the brief (2026-11-29) (merged 2026-11-28)
- #48 Request and database logging (merged 2026-11-28)
- #47 Add the ordered rules (Table 8) to the forecast docs (merged 2026-11-28)
- #46 Run the API test files one at a time (merged 2026-11-28)
- #45 Add the project brief to docs (merged 2026-11-28)
- #44 feat(db): add the old_cs general track row and log the general template gap (merged 2026-11-28)
- #43 Command to reset a lost staff password (merged 2026-11-28)
- #42 docs(db): admin in the app_user role check (merged 2026-11-28)
- #41 fix(db): seed the team decisions (caps, standing bands, credit rules, counts_in_gpa) (merged 2026-11-28)
- #40 Audit offering-decision saves (merged 2026-11-27)
- #38 Coordinators can read the data-gap register (merged 2026-11-27)
- #37 Frontend API inventory (merged 2026-11-27)
- #35 Let a signed-in user change their password (merged 2026-11-27)
- #34 Run the PR checks on GitHub for every pull request (merged 2026-11-27)
- #33 Admin Dashboard and the full admin contract (merged 2026-11-27)
- #32 Admin University data and Imports pages (merged 2026-11-27)
- #31 Admin Audit log and sign-in logging (merged 2026-11-27)
- #30 Admin Study plans page (merged 2026-11-27)
- #29 Admin Programs and tracks page (merged 2026-11-27)
- #28 Admin Grade scales page (merged 2026-11-27)
- #27 Admin Courses page (merged 2026-11-27)
- #26 Admins record and resolve data gaps (merged 2026-11-27)
- #25 Admins edit credit limits (merged 2026-11-27)
- #24 Admins create and edit staff accounts (merged 2026-11-27)
- #23 Admin Terms page (merged 2026-11-27)
- #22 Admin Bylaws page and the audit log (merged 2026-11-27)
- #21 Admin reads for credit limits and data gaps (merged 2026-11-27)
- #20 Revoke the session on the server at logout (merged 2026-11-27)
- #19 Bring forecast-io and evidence-format up to the locked rules (merged 2026-11-27)
- #18 Bring the stacked PRs #14-#17 into main (merged 2026-11-26)
- #17 Rewrite the API contract to match what is built (merged 2026-11-26)
- #16 Admin role and admin Users reads (merged 2026-11-26)
- #15 Coordinator offering decisions (merged 2026-11-26)
- #14 Student signup, onboarding and academic record (merged 2026-11-26)
- #13 Node application layer: server, errors, cookie sessions (merged 2026-11-26)
- #12 fix(db): Logic Design labs are physics_circuits (CSCI 221 old, CSC 211 2025) (merged 2026-11-26)

**Week of 2026-11-02**

- #11 fix(db): 2025 CS study plans, CSC 493 credit prerequisite, old-bylaw contact hours (merged 2026-11-05)

**Week of 2026-10-19**

- #10 feat(db): SYN-0001 test fixtures for test and dev databases (merged 2026-10-22)
- #7 feat(db): integrity follow-up — rule_number check and immutable bylaw_id (merged 2026-10-22)
- #9 feat(db): forecast_students returns CS students only (merged 2026-10-22)
- #8 feat(db): student roster loader for the ActiveStudentsAllProg file (merged 2026-10-22)

**Week of 2026-10-12**

- #6 fix(db): audit cleanup — PDF citations, real 2025 program names, 2 new data gaps (merged 2026-10-17)
- #5 feat(db): forecast data-access queries (Backend A, feature #4) (merged 2026-10-17)
- #4 feat(db): seed old plan slots, the 8 sheet-only courses, and plan-slot data gaps (merged 2026-10-15)
- #3 feat(db): seed reference data (bylaw layer, courses, requisites, elective pools, data gaps) (merged 2026-10-15)

**Week of 2026-10-05**

- #2 Feature/database integrity (merged 2026-10-09)
- #1 Database schema: 23 tables via SQL migrations (Phase 1) (merged 2026-10-08)

### Frontend (grad-project-frontend), 71 merged pull requests

**Week of 2026-11-30**

- #76 Forecast runs: control to set the planning term (merged 2026-12-05)
- #75 New run dialog: default cutoff is the newest finalised term (merged 2026-12-05)
- #74 Enforce student status access policies (merged 2026-12-05)
- #73 Integrate notifications API and localize help (merged 2026-12-01)
- #72 Drop the password reset pages (merged 2026-12-01)
- #71 Land #69 and #70 on main (student pages on real data, mock data removed) (merged 2026-12-01)
- #70 Remove mock data from the app; show what is not wired (merged 2026-12-01)
- #69 Student pages on real data only (fixes for #68) (merged 2026-12-01)
- #68 Integrate student academic pages with backend data (merged 2026-12-01)

**Week of 2026-11-23**

- #67 Land #66 on main (sign-in by ID, advisor signup, assignments, advisor wiring) (merged 2026-11-29)
- #66 Wire sign-in by university ID, advisor signup, assignments and advisor pages (merged 2026-11-29)
- #65 Advisor pages: design pass (merged 2026-11-29)
- #64 Coordinator forecast pages on the real engine (merged 2026-11-29)
- #63 Admin user manual (merged 2026-11-29)
- #62 Header language and theme toggles save to the account (merged 2026-11-29)
- #61 Fix a flaky auth test (merged 2026-11-29)
- #60 Coordinator reads on the real backend (opt-in) (merged 2026-11-29)
- #57 Add student signup entry from landing page (merged 2026-11-29)
- #59 Sync the doc copies and update the README (merged 2026-11-29)
- #58 Coordinator data gaps on the real backend (merged 2026-11-29)
- #56 Advisor module, offering decision history and AI explanation pages (merged 2026-11-29)
- #55 feat(coordinator): complete section calculations (merged 2026-11-29)
- #54 feat(coordinator): complete course forecast details (merged 2026-11-29)
- #53 feat(coordinator): complete course forecasts (merged 2026-11-29)
- #52 feat(coordinator): align study plan baseline with backend draft (merged 2026-11-29)
- #51 Align Coordinator Rule Reference with backend draft PR #39 (merged 2026-11-29)
- #50 Integrate the Coordinator Offering Decisions API (merged 2026-11-29)
- #49 Integrate the Coordinator Unresolved Cases API (merged 2026-11-29)
- #48 Keep language and theme the same before and after sign-in (merged 2026-11-28)
- #46 Dev setup: localhost redirect and jsconfig baseUrl (merged 2026-11-28)
- #45 Hide empty severity badge on dashboard gap meters (merged 2026-11-28)
- #44 Use the ACOPS mark as the tab icon and brand logo (merged 2026-11-28)
- #43 Motion across the frontend (merged 2026-11-27)
- #42 Frontend tests for sign-in, sign-out and errors (merged 2026-11-27)
- #41 Show the 401 page when a session ends (merged 2026-11-27)
- #40 Error pages and in-page errors as catalogue entries (merged 2026-11-27)
- #39 Sign out to the login page and make sure the session is really gone (merged 2026-11-27)
- #38 Add a real change-password dialog to the profile page (merged 2026-11-27)
- #37 Run lint and build on GitHub for every pull request (merged 2026-11-27)
- #36 Every admin page on the real API, admin mocks removed (merged 2026-11-27)
- #35 Admin University data and Imports on the real API (merged 2026-11-27)
- #34 Admin Audit page on the real API (merged 2026-11-27)
- #33 Admin Study plans page on the real API (merged 2026-11-27)
- #32 Admin Programs page on the real API (merged 2026-11-27)
- #31 Admin Grade scales page on the real API (merged 2026-11-27)
- #30 Admin Courses page on the real API (merged 2026-11-27)
- #29 Show a new staff account's temporary password once (merged 2026-11-27)
- #28 Admin Terms page on the real API (merged 2026-11-27)
- #27 Admin pages on the real API: Users, Credit limits, Data gaps, Bylaws (merged 2026-11-27)
- #26 Show an unset gap severity as a dash (merged 2026-11-27)
- #25 Log out to the landing page and clear everything about the user (merged 2026-11-27)
- #24 Skeletons instead of spinners while content loads (merged 2026-11-27)
- #23 Update the API contract copy (merged 2026-11-26)
- #22 Admin Users page on the real backend (merged 2026-11-26)

**Week of 2026-11-02**

- #21 Feature/forecast visualization UI (merged 2026-11-02)
- #20 feat(coordinator): implement dashboard UI (merged 2026-11-02)
- #19 Feature/student academic UI (merged 2026-11-02)
- #18 Feature/student dashboard design (merged 2026-11-02)
- #17 Feature/shared pages UI (merged 2026-11-02)
- #13 Coordinator forecast runs and run details (merged 2026-11-02)
- #12 Coordinator dashboard UI (merged 2026-11-02)
- #11 Student academic UI (merged 2026-11-02)
- #10 Shared pages: landing, profile settings, and AI chat (merged 2026-11-02)

**Week of 2026-10-26**

- #9 Feature/student academic UI (merged 2026-11-01)
- #8 Feature/shared pages UI (merged 2026-11-01)
- #6 Add notifications feature and UI (merged 2026-10-27)

**Week of 2026-10-19**

- #1 Feature/admin UI (merged 2026-10-25)
- #5 Add frontend auth flow: session, route guards, login (merged 2026-10-25)
- #4 Feature/mock data (merged 2026-10-25)
- #3 Build shared UI system: design tokens, components, app shell (merged 2026-10-25)
- #2 Set up frontend architecture: routing, i18n, theme, API client (merged 2026-10-25)
