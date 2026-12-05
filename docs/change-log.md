# Change log (draft)

Generated on 2026-12-05 from the merged pull requests of both repositories (backend 78, frontend 70). It lists what was merged and when, by week (the Monday that starts the week), newest first. The titles are the pull request titles, not an edited summary; the pull request itself has the detail and the tests. Not included: commits that never went through a pull request, and the closed pull requests.

This is a draft for the GRAD 1 change-log deliverable. A reviewer should add the reason for each change where the title does not say it.

## Backend (grad-project-backend)

### Week of 2026-11-30

- #80 Brief: state of 2026-12-05 after the plan work and the final check (merged 2026-12-05, by OtamaOmar)
- #79 Docs: refresh database-design.md for what was built (merged 2026-12-05, by OtamaOmar)
- #78 Class sizes: move from a constant to a table (merged 2026-12-05, by OtamaOmar)
- #77 Import pipeline: record imports, issues and snapshots (merged 2026-12-05, by OtamaOmar)
- #76 Notifications: table, routes and the first three events (merged 2026-12-05, by OtamaOmar)
- #75 Coordinator surface: planning term, default cutoff data, course rules (merged 2026-12-05, by OtamaOmar)
- #74 Student status: graduated and transferred students (soft delete backend) (merged 2026-12-05, by OtamaOmar)
- #70 db: General track uses 3 elective boxes (merged 2026-12-05, by kamel1314)
- #69 Brief: first real forecast run, engine decisions (merged 2026-12-05, by OtamaOmar)
- #72 Forecast: summer terms read the sheet of the year they follow (merged 2026-12-05, by OtamaOmar)
- #73 Forecast: summer position fix and carry-over of failed or withdrawn courses (merged 2026-12-05, by OtamaOmar)
- #71 Forecast: students with no track use the General template (merged 2026-12-05, by OtamaOmar)
- #68 Loader infers bylaw, track and English/math paths (merged 2026-12-01, by OtamaOmar)
- #67 Docs: 2026-12-01 decisions, owners and API inventory (merged 2026-12-01, by OtamaOmar)
- #66 Name the student's assigned advisor in the academic record (merged 2026-12-01, by OtamaOmar)
- #65 Kamel's seed stack: general track, credits, rules, prerequisites, gen-ed pool (merged 2026-12-01, by OtamaOmar)
- #62 db: credits and rules team decisions (merged 2026-12-01, by kamel1314)
- #64 db: old_cs prerequisite decisions (merged 2026-12-01, by kamel1314)
- #63 db: old_cs gen-ed pool, NSCI 102 fix and 15 decided gaps (merged 2026-12-01, by kamel1314)

### Week of 2026-11-23

- #61 Land #59 and #60 on main (student plan routes, advisor reads) (merged 2026-11-29, by OtamaOmar)
- #60 Advisor reads over assigned students (merged 2026-11-29, by OtamaOmar)
- #59 Student plan views: my courses, expected offerings, dashboard (merged 2026-11-29, by OtamaOmar)
- #58 Student sign-in by university ID, advisor signup, advisor assignment (merged 2026-11-29, by OtamaOmar)
- #57 Docs: forecast pages wired (inventory, brief) (merged 2026-11-29, by OtamaOmar)
- #56 Forecast engine (Ayman) on current main, running the Table 8 rules (merged 2026-11-29, by OtamaOmar)
- #55 Update the brief (2026-11-29, second pass) (merged 2026-11-29, by OtamaOmar)
- #54 Backend lint: add the ESLint config and run it in CI (merged 2026-11-29, by OtamaOmar)
- #53 Seed the team admin accounts (locked) (merged 2026-11-29, by OtamaOmar)
- #52 Coordinator reads: terms, bylaw reference, study-plan baseline, decision history (merged 2026-11-29, by OtamaOmar)
- #39 Proposal: read-only coordinator routes and decision history (needs Backend B approval) (merged 2026-11-29, by OtamaOmar)
- #51 Update the brief and the API inventory (2026-11-29) (merged 2026-11-29, by OtamaOmar)
- #50 Update the brief (2026-11-29) (merged 2026-11-28, by OtamaOmar)
- #48 Request and database logging (merged 2026-11-28, by OtamaOmar)
- #47 Add the ordered rules (Table 8) to the forecast docs (merged 2026-11-28, by OtamaOmar)
- #46 Run the API test files one at a time (merged 2026-11-28, by OtamaOmar)
- #45 Add the project brief to docs (merged 2026-11-28, by OtamaOmar)
- #44 feat(db): add the old_cs general track row and log the general template gap (merged 2026-11-28, by kamel1314)
- #43 Command to reset a lost staff password (merged 2026-11-28, by OtamaOmar)
- #42 docs(db): admin in the app_user role check (merged 2026-11-28, by kamel1314)
- #41 fix(db): seed the team decisions (caps, standing bands, credit rules, counts_in_gpa) (merged 2026-11-28, by kamel1314)
- #40 Audit offering-decision saves (merged 2026-11-27, by OtamaOmar)
- #38 Coordinators can read the data-gap register (merged 2026-11-27, by OtamaOmar)
- #37 Frontend API inventory (merged 2026-11-27, by OtamaOmar)
- #35 Let a signed-in user change their password (merged 2026-11-27, by OtamaOmar)
- #34 Run the PR checks on GitHub for every pull request (merged 2026-11-27, by OtamaOmar)
- #33 Admin Dashboard and the full admin contract (merged 2026-11-27, by OtamaOmar)
- #32 Admin University data and Imports pages (merged 2026-11-27, by OtamaOmar)
- #31 Admin Audit log and sign-in logging (merged 2026-11-27, by OtamaOmar)
- #30 Admin Study plans page (merged 2026-11-27, by OtamaOmar)
- #29 Admin Programs and tracks page (merged 2026-11-27, by OtamaOmar)
- #28 Admin Grade scales page (merged 2026-11-27, by OtamaOmar)
- #27 Admin Courses page (merged 2026-11-27, by OtamaOmar)
- #26 Admins record and resolve data gaps (merged 2026-11-27, by OtamaOmar)
- #25 Admins edit credit limits (merged 2026-11-27, by OtamaOmar)
- #24 Admins create and edit staff accounts (merged 2026-11-27, by OtamaOmar)
- #23 Admin Terms page (merged 2026-11-27, by OtamaOmar)
- #22 Admin Bylaws page and the audit log (merged 2026-11-27, by OtamaOmar)
- #21 Admin reads for credit limits and data gaps (merged 2026-11-27, by OtamaOmar)
- #20 Revoke the session on the server at logout (merged 2026-11-27, by OtamaOmar)
- #19 Bring forecast-io and evidence-format up to the locked rules (merged 2026-11-27, by OtamaOmar)
- #18 Bring the stacked PRs #14-#17 into main (merged 2026-11-26, by OtamaOmar)
- #17 Rewrite the API contract to match what is built (merged 2026-11-26, by OtamaOmar)
- #16 Admin role and admin Users reads (merged 2026-11-26, by OtamaOmar)
- #15 Coordinator offering decisions (merged 2026-11-26, by OtamaOmar)
- #14 Student signup, onboarding and academic record (merged 2026-11-26, by OtamaOmar)
- #13 Node application layer: server, errors, cookie sessions (merged 2026-11-26, by OtamaOmar)
- #12 fix(db): Logic Design labs are physics_circuits (CSCI 221 old, CSC 211 2025) (merged 2026-11-26, by kamel1314)

### Week of 2026-11-02

- #11 fix(db): 2025 CS study plans, CSC 493 credit prerequisite, old-bylaw contact hours (merged 2026-11-05, by kamel1314)

### Week of 2026-10-19

- #10 feat(db): SYN-0001 test fixtures for test and dev databases (merged 2026-10-22, by kamel1314)
- #7 feat(db): integrity follow-up — rule_number check and immutable bylaw_id (merged 2026-10-22, by kamel1314)
- #9 feat(db): forecast_students returns CS students only (merged 2026-10-22, by kamel1314)
- #8 feat(db): student roster loader for the ActiveStudentsAllProg file (merged 2026-10-22, by kamel1314)

### Week of 2026-10-12

- #6 fix(db): audit cleanup — PDF citations, real 2025 program names, 2 new data gaps (merged 2026-10-17, by kamel1314)
- #5 feat(db): forecast data-access queries (Backend A, feature #4) (merged 2026-10-17, by kamel1314)
- #4 feat(db): seed old plan slots, the 8 sheet-only courses, and plan-slot data gaps (merged 2026-10-15, by kamel1314)
- #3 feat(db): seed reference data (bylaw layer, courses, requisites, elective pools, data gaps) (merged 2026-10-15, by kamel1314)

### Week of 2026-10-05

- #2 Feature/database integrity (merged 2026-10-09, by OtamaOmar)
- #1 Database schema: 23 tables via SQL migrations (Phase 1) (merged 2026-10-08, by kamel1314)

## Frontend (grad-project-frontend)

### Week of 2026-11-30

- #75 New run dialog: default cutoff is the newest finalised term (merged 2026-12-05, by OtamaOmar)
- #74 Enforce student status access policies (merged 2026-12-05, by kaka750117)
- #73 Integrate notifications API and localize help (merged 2026-12-01, by kaka750117)
- #72 Drop the password reset pages (merged 2026-12-01, by OtamaOmar)
- #71 Land #69 and #70 on main (student pages on real data, mock data removed) (merged 2026-12-01, by OtamaOmar)
- #70 Remove mock data from the app; show what is not wired (merged 2026-12-01, by OtamaOmar)
- #69 Student pages on real data only (fixes for #68) (merged 2026-12-01, by OtamaOmar)
- #68 Integrate student academic pages with backend data (merged 2026-12-01, by kaka750117)

### Week of 2026-11-23

- #67 Land #66 on main (sign-in by ID, advisor signup, assignments, advisor wiring) (merged 2026-11-29, by OtamaOmar)
- #66 Wire sign-in by university ID, advisor signup, assignments and advisor pages (merged 2026-11-29, by OtamaOmar)
- #65 Advisor pages: design pass (merged 2026-11-29, by OtamaOmar)
- #64 Coordinator forecast pages on the real engine (merged 2026-11-29, by OtamaOmar)
- #63 Admin user manual (merged 2026-11-29, by OtamaOmar)
- #62 Header language and theme toggles save to the account (merged 2026-11-29, by OtamaOmar)
- #61 Fix a flaky auth test (merged 2026-11-29, by OtamaOmar)
- #60 Coordinator reads on the real backend (opt-in) (merged 2026-11-29, by OtamaOmar)
- #57 Add student signup entry from landing page (merged 2026-11-29, by kaka750117)
- #59 Sync the doc copies and update the README (merged 2026-11-29, by OtamaOmar)
- #58 Coordinator data gaps on the real backend (merged 2026-11-29, by OtamaOmar)
- #56 Advisor module, offering decision history and AI explanation pages (merged 2026-11-29, by Abdobasha13)
- #55 feat(coordinator): complete section calculations (merged 2026-11-29, by Abdobasha13)
- #54 feat(coordinator): complete course forecast details (merged 2026-11-29, by Abdobasha13)
- #53 feat(coordinator): complete course forecasts (merged 2026-11-29, by Abdobasha13)
- #52 feat(coordinator): align study plan baseline with backend draft (merged 2026-11-29, by Abdobasha13)
- #51 Align Coordinator Rule Reference with backend draft PR #39 (merged 2026-11-29, by Abdobasha13)
- #50 Integrate the Coordinator Offering Decisions API (merged 2026-11-29, by Abdobasha13)
- #49 Integrate the Coordinator Unresolved Cases API (merged 2026-11-29, by Abdobasha13)
- #48 Keep language and theme the same before and after sign-in (merged 2026-11-28, by OtamaOmar)
- #46 Dev setup: localhost redirect and jsconfig baseUrl (merged 2026-11-28, by OtamaOmar)
- #45 Hide empty severity badge on dashboard gap meters (merged 2026-11-28, by OtamaOmar)
- #44 Use the ACOPS mark as the tab icon and brand logo (merged 2026-11-28, by OtamaOmar)
- #43 Motion across the frontend (merged 2026-11-27, by OtamaOmar)
- #42 Frontend tests for sign-in, sign-out and errors (merged 2026-11-27, by OtamaOmar)
- #41 Show the 401 page when a session ends (merged 2026-11-27, by OtamaOmar)
- #40 Error pages and in-page errors as catalogue entries (merged 2026-11-27, by OtamaOmar)
- #39 Sign out to the login page and make sure the session is really gone (merged 2026-11-27, by OtamaOmar)
- #38 Add a real change-password dialog to the profile page (merged 2026-11-27, by OtamaOmar)
- #37 Run lint and build on GitHub for every pull request (merged 2026-11-27, by OtamaOmar)
- #36 Every admin page on the real API, admin mocks removed (merged 2026-11-27, by OtamaOmar)
- #35 Admin University data and Imports on the real API (merged 2026-11-27, by OtamaOmar)
- #34 Admin Audit page on the real API (merged 2026-11-27, by OtamaOmar)
- #33 Admin Study plans page on the real API (merged 2026-11-27, by OtamaOmar)
- #32 Admin Programs page on the real API (merged 2026-11-27, by OtamaOmar)
- #31 Admin Grade scales page on the real API (merged 2026-11-27, by OtamaOmar)
- #30 Admin Courses page on the real API (merged 2026-11-27, by OtamaOmar)
- #29 Show a new staff account's temporary password once (merged 2026-11-27, by OtamaOmar)
- #28 Admin Terms page on the real API (merged 2026-11-27, by OtamaOmar)
- #27 Admin pages on the real API: Users, Credit limits, Data gaps, Bylaws (merged 2026-11-27, by OtamaOmar)
- #26 Show an unset gap severity as a dash (merged 2026-11-27, by OtamaOmar)
- #25 Log out to the landing page and clear everything about the user (merged 2026-11-27, by OtamaOmar)
- #24 Skeletons instead of spinners while content loads (merged 2026-11-27, by OtamaOmar)
- #23 Update the API contract copy (merged 2026-11-26, by OtamaOmar)
- #22 Admin Users page on the real backend (merged 2026-11-26, by OtamaOmar)

### Week of 2026-11-02

- #21 Feature/forecast visualization UI (merged 2026-11-02, by OtamaOmar)
- #20 feat(coordinator): implement dashboard UI (merged 2026-11-02, by OtamaOmar)
- #19 Feature/student academic UI (merged 2026-11-02, by OtamaOmar)
- #18 Feature/student dashboard design (merged 2026-11-02, by OtamaOmar)
- #17 Feature/shared pages UI (merged 2026-11-02, by OtamaOmar)
- #13 Coordinator forecast runs and run details (merged 2026-11-02, by OtamaOmar)
- #12 Coordinator dashboard UI (merged 2026-11-02, by OtamaOmar)
- #11 Student academic UI (merged 2026-11-02, by OtamaOmar)
- #10 Shared pages: landing, profile settings, and AI chat (merged 2026-11-02, by OtamaOmar)

### Week of 2026-10-26

- #9 Feature/student academic UI (merged 2026-11-01, by kaka750117)
- #8 Feature/shared pages UI (merged 2026-11-01, by kaka750117)
- #6 Add notifications feature and UI (merged 2026-10-27, by kaka750117)

### Week of 2026-10-19

- #1 Feature/admin UI (merged 2026-10-25, by OtamaOmar)
- #5 Add frontend auth flow: session, route guards, login (merged 2026-10-25, by OtamaOmar)
- #4 Feature/mock data (merged 2026-10-25, by OtamaOmar)
- #3 Build shared UI system: design tokens, components, app shell (merged 2026-10-25, by OtamaOmar)
- #2 Set up frontend architecture: routing, i18n, theme, API client (merged 2026-10-25, by OtamaOmar)
