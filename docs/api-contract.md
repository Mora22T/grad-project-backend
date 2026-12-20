# API contract

Phase 1 HTTP surface: who may call what, how identity is taken, and how errors and explanations behave.

Updated 2026-11-27. Owner: Omar. Every change needs Omar's review; REST and error-envelope changes also need Backend B (Ayman).
Related: [errors.md](../contracts/errors.md), [forecast-io.md](forecast-io.md), [evidence-format.md](evidence-format.md), [database-design.md](database-design.md), [frontend-api-inventory.md](frontend-api-inventory.md) (every call the frontend makes and its status).

Each route below is marked **Built** (code and tests exist on the branch named) or **Planned** (agreed, not built yet, with its owner).

## Whole system

The browser talks only to the Node API. Node talks to FastAPI for the AI assistant ([contracts/ai-assistant.md](../contracts/ai-assistant.md), draft). FastAPI has no headcount, eligibility, or approval authority, and writes no tables. A role or user id sent by the browser is never the identity of the request; the server reads `app_user` for the session.

Roles on `app_user.role`:

| Role | Phase 1 use | How the account is made |
|---|---|---|
| `student` | Own academic record | Self-signup with a university ID that exists in `student` |
| `coordinator` | Opening decisions, forecast review | `npm run user:create -- --role coordinator ...` |
| `advisor` | Reserved for Phase 2. No Phase 1 routes | `npm run user:create -- --role advisor ...` |
| `admin` | The five team members. Admin pages | `npm run user:create -- --role admin ...`, each person for themselves |

A lost staff password is replaced with `npm run user:reset-password -- --username <name>` (typed at a hidden prompt). It signs out every session of that account and is audited as `auth.password_reset`. Students change theirs from the profile page.

**Phase 2 has no API contract.** Advising, dynamic offering blocks and the student plan workspace have no routes, no request bodies and no response samples. Do not add endpoints for `student_plan`, `offering_block`, `block_membership`, `block_forecast_link`, `advising_case` or `advising_message`.

## Session identity

- Login sets a Node-signed JWT (HS256, user id and the user's `session_version`) in the httpOnly, `SameSite=Strict` cookie `acops_session`. It lasts 8 hours. There are no refresh tokens; the user signs in again. The cookie is `Secure` in production.
- Logout increments `app_user.session_version`, so every token issued before it stops working at once (on every device), even if it was copied. Then the cookie is cleared.
- Every `/api` response is sent with `Cache-Control: no-store`, so the browser keeps no copy of user data.
- `authenticate` runs on every route except `GET /health`, `POST /api/auth/signup/lookup`, `POST /api/auth/signup`, `POST /api/auth/login` and `POST /api/auth/logout`. It loads the active `app_user` row on every request and checks the token's `session_version` against it, so a role change, deactivation or logout applies at once.
- `requireRole` checks the role from that row, never from the token or the client.
- Bodies and queries are parsed with strict Zod schemas: any key the route does not expect is a `400`. This is how a client-sent `userId` or `approvedBy` is refused.
- The browser origin allowed to send the cookie is `CORS_ORIGIN` (default `http://localhost:5173`).

## Errors

One envelope, defined in [contracts/errors.md](../contracts/errors.md):

```json
{ "error": { "code": "SOME_CODE", "message": "Human text", "details": [] } }
```

| Situation | HTTP status |
|---|---|
| Missing, forged or expired session; deactivated account | 401 |
| Signed in, wrong role | 403 |
| Validation failure, unexpected key, bad JSON, or JSON body over 16 KB (64 KB on `POST /api/assistant/messages`) | 400 |
| Unknown university ID at signup / unknown route | 404 |
| University ID already has an account, or username taken | 409 |
| Too many auth requests | 429 |
| FastAPI `POST /agent` or Node `/internal/ai/tools/*` without a valid `X-Service-Key` or capability token | 401 or 403 |
| Assistant `message` over 500 characters, or body over 64 KB | 400 |
| Assistant unreachable / busy / timed out | 503 / 503 / 504 |

## Conventions

| Topic | Rule |
|---|---|
| Ids | JSON numbers |
| Decimals from `numeric` columns (headcount, grade points) | Strings, for example `"2.05"`, so no precision is lost |
| Dates | `YYYY-MM-DD`; timestamps are ISO 8601 |
| Null | Means unknown or not stated. The UI shows "-", never 0 |
| List endpoints | Query: `q` (search text), exact-match filters (`all` or empty = no filter), `sort` (a listed column, `-` prefix = descending), `page` (from 1), `page_size` (default 10, max 100). Response: `{ items, total, page, page_size }`, where `total` counts every match. An unknown `sort` or a `page_size` over 100 is a `400` |

## Size limits

| Boundary | Limit |
|---|---|
| Node `express.json` | 16 KB; 64 KB on `POST /api/assistant/messages` only (pending decision 6) |
| FastAPI request body | 64 KB |
| Assistant `message` | 500 characters |
| Assistant timeout | 30 seconds, answer streamed over SSE (pending decision 5) |
| Auth rate limit | 20 requests per IP per 15 minutes, in memory |
| Forecast-run rate limit | In memory, per user. Planned |
| Assistant rate limit | 10 requests per user per minute, in memory (proposal) |

## Route table

| Method and path | Who | Status | Behaviour |
|---|---|---|---|
| `GET /health` | Public | Built (`feature/backend-application-layer`) | `{ "status": "ok" }` |
| `POST /api/auth/login` | Public | Built (`feature/backend-application-layer`) | Body `{ username, password }`. Username ignores case and spaces. Sets the session cookie, returns `{ user }`. `401 INVALID_CREDENTIALS`, `403 ACCOUNT_INACTIVE` A student whose status is not `active` gets `403 STUDENT_STATUS_RESTRICTED`. |
| `POST /api/auth/logout` | Public | Built (`fix/logout`) | Revokes the session on the server (if the cookie holds a valid token) and clears the cookie. Always `204`, also without a session |
| `GET /api/me` | Session | Built (`feature/backend-application-layer`) | `{ user }`. Role comes from the database |
| `POST /api/auth/signup/lookup` | Public | Built (`feature/backend-student-workflow`) | Body `{ university_id }`. Returns `{ university_id, cohort_year }`. `404 STUDENT_NOT_FOUND`, `409 ALREADY_LINKED` |
| `POST /api/auth/signup` | Public | Built (`feature/backend-student-workflow`) | Body `{ university_id, username, password }`. Username 3-64 of `a-z 0-9 . _ -`; password 8-128. Creates the student account, signs in, `201 { user }`. `404`, `409 ALREADY_LINKED`, `409 USERNAME_TAKEN` |
| `POST /api/auth/student-login` | Public | Built, Omar (2026-11-29; password added 2026-12-07) | Body `{ university_id, password }`. Each student has their own password (Omar, 2026-12-21; replaces the one shared password of 2026-12-07). Until they change it, it is the server's `STUDENT_PASSWORD_PREFIX` plus the last 4 characters of their university ID (for example a prefix `<prefix>` and ID `123456789` give `<prefix>6789`); the prefix is a setting, never in the repo, and the first password is never stored. After `PATCH /api/me/password` (current password = the first password, the first time) only the student's own password works. Case and spaces of the ID are ignored. Uses the student's account, or creates one the first time (username = the ID in lowercase, no password of its own). Sets the session cookie, returns `{ user }`. Unknown ID or wrong password: the same `401 INVALID_CREDENTIALS`, checked before the student's status; deactivated `403 ACCOUNT_INACTIVE`; `STUDENT_PASSWORD_PREFIX` unset (or shorter than 4 characters) `503 STUDENT_LOGIN_NOT_CONFIGURED`. Rate limited like login; audited as `auth.login` / `auth.login_failed`. A graduated or transferred student with the right password gets `403 STUDENT_STATUS_RESTRICTED`. |
| `POST /api/auth/signup/advisor` | Public | Built, Omar (2026-11-29) | Body `{ username, password, full_name }` (username and password rules as student signup). Creates an advisor account and signs in, `201 { user }`. `409 USERNAME_TAKEN`. The new advisor sees no student until assigned. Audited as `user.created` |
| `PATCH /api/me/onboarding` | Session | Built (`feature/backend-student-workflow`) | Body: any of `full_name`, `birthdate` (`YYYY-MM-DD`), `preferred_language` (`en`/`ar`), `preferred_theme` (`light`/`dark`). Saves only what is sent; the first save sets `onboarded_at`. Returns `{ user }` |
| `PATCH /api/me/password` | Session | Built | Body `{ current_password, new_password }` (8-128, must differ). A wrong current password is `400` on `current_password` (code `incorrect`), never 401. Ends every other session of the user and sets a fresh cookie for this one. Returns `{ user }`. Audited as `auth.password_changed` |
| `GET /api/notifications` | Session | Built, Omar (2026-12-05) | The signed-in user's notifications, newest first, dismissed ones left out. Query (strict): `q`, `type`, `severity` (one value or a comma list), `is_read` (`true`/`false`), `page`, `page_size` (default 20, max 100). Returns `items` (`id`, `user_id`, `type`, `severity`, `title`, `body`, `link`, `params`, `is_read`, `read_at`, `created_at`), `total`, `page`, `page_size`, `unread_count`, `action_required_count` (unread `warning` or `action_required`), `conflict_count` (unread `conflict` type; there is no producer yet), `counts_by_type`, `types`. The counts ignore the filters |
| `POST /api/notifications/:id/read` | Session | Built, Omar (2026-12-05) | Idempotent. Returns the notification. Another user's id: `404 NOT_FOUND` |
| `POST /api/notifications/read-all` | Session | Built, Omar (2026-12-05) | `{ updated, unread_count }` |
| `POST /api/notifications/:id/dismiss` | Session | Built, Omar (2026-12-05) | Hides the user's own notification; another user's: `404` |
| `GET /api/chat/contacts` | Session | Built, Omar (2026-12-07), Ayman to review | Accounts the caller may message: student to their assigned advisor; advisor to coordinators, admins and assigned students; coordinator to advisors and admins; admin to advisors and coordinators. Items `id`, `role`, `name`. A student appears only after their first sign-in (accounts are created then) |
| `GET /api/chat/conversations` | Session | Built, Omar (2026-12-07), Ayman to review | Everyone the caller has exchanged messages with, newest first: `user`, `last_message`, `unread_count`; plus `unread_total` |
| `GET /api/chat/messages?with=<userId>&before=<id>&limit=` | Session | Built, Omar (2026-12-07), Ayman to review | The last `limit` (default 50, max 100) messages with that user, oldest first; `before` pages back; `has_more`. Readable after a pair stops being allowed (reassigned student) |
| `POST /api/chat/messages` | Session | Built, Omar (2026-12-07), Ayman to review | Body `{ to, body }` (body 1-2000 characters). `201` with the message. Not an allowed pair: `403 CHAT_NOT_ALLOWED`. Not audited, no notification or email per message |
| `POST /api/chat/read` | Session | Built, Omar (2026-12-07), Ayman to review | Body `{ with }`: marks that user's messages to the caller as read; returns `{ updated }` |
| `GET /api/chat/stream` | Session | Built, Omar (2026-12-07), Ayman to review | Server-Sent Events, one stream per tab, same cookie auth. Events: `message` (`{ id, body, created_at, from, to }`, sent to the recipient and to the sender's other tabs) and `read` (`{ by }`, to the sender when the recipient reads). A `: ping` comment every 25 s keeps it open. The browser's `EventSource` reconnects by itself; after a reconnect, reload `GET /api/chat/conversations` to catch up. In-memory, one Node process: a second process would need a shared bus |
| `GET /api/student/academic-data` | Student | Built (`feature/backend-student-workflow`) | The signed-in student's record. See below |
| `GET /api/student/my-courses` | Student | Built, Omar (2026-11-29) | Plan courses not yet passed, from the student's plan sheet (bylaw + track + English and math path). `{ term, run, planning_position: { study_year, term_type, ordinal }, has_template, source_sheet, summary, credit_limit, items, total, page, page_size }`. Item: `course_id`, `code`, `title`, `credits`, hours, `plan_order`, `plan_study_year`, `plan_term_type`, `plan_status` (`behind`/`this_term`/`later`), `attempts`, `last_attempt`, `eligibility` (`eligible`/`not_eligible`/`unresolved`), `requisite_groups` (each requirement with `met` true/false/null), `blocked_by`, `projection`, `expected_for_me`, `offering` (newest run + decision; `decision_status` `open`/`not_open`/`not_decided`/`not_forecast`). Query `academic_term_id` (default: the newest run's target term), `q`, `plan_status`, `eligibility`, `decision_status`, `expected_for_me`, `sort` (`plan_order` default, `code`, `title`, `credits`, `plan_status`, `eligibility`), paging. No plan sheet: `has_template: false`, no items. Elective boxes are counted (`summary.open_elective_slots`), not listed |
| `GET /api/student/plan` | Student | Built, Omar (2026-12-07), Ayman to review | The student's whole plan sheet with progress, in the admin plan grid shape (`terms[].slots[]`, `extra_slots`) plus `slots[].progress` = `{ status, attempts, letter }`, status `passed`/`registered`/`failed`/`withdrawn`/`unresolved`/`not_taken`. An elective box is `passed` when `choose_count` pool courses are passed; `progress.taken` lists the pool courses tried. Also `has_template`, `source_sheet`, `graduation_credits`, `credits_passed`, `credits_passed_on_sheet`, `credits_registered_on_sheet`, `counts` per status. Reads the whole record, no cutoff term |
| `GET /api/student/custom-plan` | Student | Built, Omar (2026-12-07), Ayman to review | The student's own term-by-term plan, computed on request (no table, nothing stored). Starts after the term the student is registered in. Returns `needs_custom_plan` and `reasons` (`probation` = CGPA under 2.00, `ahead_of_plan` = more credits passed than the sheet expects by now), `credits_passed`, `credits_expected_by_sheet`, `terms[]` (`academic_year`, `term_type`, `max_credits`, `credits`, `courses[]` with `kind` `course`/`elective`), `projected_graduation` (null when something cannot be placed or a cap is unknown), `unplaced[]`, `warnings[]` and the `assumptions` it used. Each term stays inside the credit limit the student would match, requisites are met by courses passed or planned earlier, and a course runs only in its sheet season |
| `GET /api/student/saved-plan` | Student | Built, Omar (2026-12-07), Ayman to review | The plan the advisor saved for this student (`{ saved: false }` when none): `source` (`engine`, `advisor`), `reasons`, `terms[]` (academic_year, term_type, credits, courses[] with kind, course_id, code, title, credits), `projected_graduation`. Tables `student_plan` and `student_plan_slot`, shaped like `plan_template` and `plan_slot` but by calendar term (Omar approved the table, 2026-12-07) |
| `POST /api/student/add-drop/check` | Student | Built, Omar (2026-12-07), Ayman to review | Read-only. Body `{ add: [courseId], drop: [courseId] }` (strict, up to 10 each). Checks the change against the student's registered term (newest term with blank grades, else the planning term). Returns `registered_credits`, `registered[] and addable[] (course_id, course_code, title, credits; addable adds eligibility), credits_after`, `credit_limit` (the matched row), `allowed` (`true`/`false`, `null` when the limit is unknown) and `problems[]` / `warnings[]` with `code` `EXCEEDS_CREDIT_LIMIT`, `BELOW_MINIMUM_LOAD`, `NOT_REGISTERED`, `ALREADY_REGISTERED`, `ALREADY_PASSED`, `UNKNOWN_COURSE`, `REQUISITES_NOT_MET`, `REQUISITES_UNRESOLVED`, `CREDIT_LIMIT_UNKNOWN`. Writes nothing |
| `GET/POST /api/student/add-drop/requests`, `POST /api/student/add-drop/requests/:id/cancel` | Student | Built, Omar (2026-12-07), Ayman to review | The student asks for an add/drop. Body `{ add, drop, note? }` (strict; at least one course; the same check runs first, `allowed: false` is `409 ADD_DROP_NOT_ALLOWED`; one open request at a time, `409 ADD_DROP_PENDING`). Returns the request with `status` (`pending`, `approved`, `rejected`, `cancelled`), `add[]`, `drop[]`, credits before and after, the limit. Tables `add_drop_request` and `add_drop_request_item`. Notifies the assigned advisor |
| `GET /api/advisor/add-drop/requests?status=`, `POST /api/advisor/add-drop/requests/:id/decision` | Advisor | Built, Omar (2026-12-07), Ayman to review | Requests of the advisor's assigned students (others `403`). Decision body `{ decision: "approved" or "rejected", note? }`; the check is repeated on approval. Approval is a record only: there is no registration write-back. Audited (`add_drop.*`); the student is notified |
| `GET /api/student/expected-offerings` | Student | Built, Omar (2026-11-29) | The term's forecast or decided courses in the student's bylaw, each with `on_my_plan`, `plan_status`, `eligibility` (`passed` too), `blocked_by`, `expected_for_me`. Query as my-courses plus `on_my_plan`; sorts `code` (default), `title`, `credits`, `decision_status`. Student offering objects (here, in my-courses, the course detail and the dashboard) carry the decision but no forecast numbers: no `predicted_headcount`, implied sections, `method`, `is_incomplete` or `unresolved_pair_count` (decided 2026-12-05) |
| `GET /api/student/expected-offerings/:courseId` | Student | Built, Omar (2026-11-29) | One course: `course`, `components`, `offering`, `eligibility`, `requisite_groups`, `blocked_by`, `plan`, `planning_position`, `expected_for_me`, `reasons` (4 checks), `same_plan_term_courses`, `offering_history`. `404` outside the student's bylaw |
| `GET /api/student/dashboard` | Student | Built, Omar (2026-11-29) | `profile`, `summary` (as academic-data), `planning_term`, `planning_position`, `has_template`, `run`, `decision_counts`, `credit_limit`, `expected_this_term`, `remaining_counts`. No notifications or credits-by-area (no source) |
| `PUT /api/offering-decisions` | Coordinator | Built (`feature/backend-coordinator-workflow`) | Opening flags for one course and term. Every save is audited as `offering_decision.saved` (before/after of the flags, notes and forecast row). See below |
| `GET /api/offering-decisions?termId=` | Coordinator | Built (`feature/backend-coordinator-workflow`) | One page of the term's decisions. List query plus `bylaw_code`, `course_id`. Sorts: `course_code` (default), `course_title`, `bylaw_code`, `predicted_headcount`, `approved_by_name`, `approved_at`, `updated_at`, `created_at` |
| `GET /api/admin/users/summary` | Admin | Built (`feature/backend-admin`) | `{ total_active, total, students, students_on_2025, advisors, coordinators, admins }` (active accounts, except `total`) |
| `GET /api/admin/users` | Admin | Built (`feature/backend-admin`) | One page of accounts. List query plus `role`, `status` (`active`/`inactive`). Sorts: `display_id` (default), `full_name`, `username`, `role`, `status`, `created_at`. Row below Student rows also carry `student_id`, `student_status` and `student_status_changed_at` (null for staff). |
| `GET /api/admin/credit-limits/summary` | Admin, Coordinator (2026-12-07) | Built (`feature/backend-admin-reference`) | `{ total, stated_count, unstated_count, bylaw_count, highest_max_credits, open_gaps, by_bylaw }`. `open_gaps` are the open `data_gap` rows whose `affected_entity` starts with `credit_limit` |
| `GET /api/admin/credit-limits` | Admin, Coordinator (2026-12-07) | Built (`feature/backend-admin-reference`) | `credit_limit` rows plus `bylaw_code`, `rule_kind` (`maximum`/`minimum`/`floor_waived`/`unstated`), `category` (display group), `is_unstated`, `data_gap_id` (always null: no link column). List query plus `bylaw_id`, `bylaw_code`, `term_type`, `population`, `category`, `rule_kind`; 100 per page by default; default order is bylaw, then priority |
| `GET /api/admin/data-gaps/summary` | Admin | Built (`feature/backend-admin-reference`) | `{ total, open, resolved, open_by_severity, by_category, affected_bylaws, linked_import_issues, last_updated_at }`. `open_by_severity` and `linked_import_issues` are null |
| `GET /api/admin/data-gaps` | Admin | Built (`feature/backend-admin-reference`) | `data_gap` rows plus `gap_code` (`GAP-001`), `severity` (null), `bylaw_scope`, `import_issue_count` (null). List query plus `status`, `category`, `severity`, `affected_entity`; default sort `id` |
| `GET /api/admin/data-gaps/:id` | Admin | Built (`feature/backend-admin-reference`) | One gap plus `import_issues: []`. `404 NOT_FOUND` for an unknown id |
| `GET /api/admin/bylaws/summary` | Admin | Built (`feature/backend-admin-bylaws`) | `{ total, active, cross_bylaw_merge_allowed: false, by_bylaw: [{ bylaw_id, code, course_count, program_count, track_count, credit_limit_count, grade_scale_id, grade_letter_count, standing_band_count, plan_template_count, student_count }] }` |
| `GET /api/admin/bylaws` | Admin | Built (`feature/backend-admin-bylaws`) | Bylaw rows plus `cohort_from`, `cohort_to` (until the next dated bylaw starts), `pass_grade` (the letter whose band starts at the pass percentage), `credit_caps`, `counts`. List query plus `status`; default sort `effective_from_cohort` |
| `GET /api/admin/bylaws/:id` | Admin | Built (`feature/backend-admin-bylaws`) | List row plus `programs`, `tracks`, `standing_bands` |
| `POST /api/admin/bylaws` | Admin | Built (`feature/backend-admin-bylaws`) | Body: `code` (2-32 of `a-z 0-9 _`), `name`, `description?`, `graduation_credits`, `training_credits_excluded_from_gpa?`, `pass_percentage` (0-100), `final_exam_min_percentage?`, `status?` (`draft` default, `active`, `retired`), `effective_from_cohort` (1990-2100), `source_reference`. `201` with the detail. `409 BYLAW_CODE_TAKEN`. Audited |
| `PATCH /api/admin/bylaws/:id` | Admin | Built (`feature/backend-admin-bylaws`) | Any create field. The `code` cannot change (400). Returns the detail. Audited with the before/after of each changed field |
| `DELETE /api/admin/bylaws/:id` | Admin | Built (`feature/backend-admin-bylaws`) | `204`. `409 BYLAW_IN_USE` with `details.related` while any row refers to the bylaw (retire it instead). Audited |
| `GET /api/admin/dashboard` | Admin | Built | Users by role, courses by bylaw, open gaps by severity and category, a status row per reference area. `last_import` is null |
| `GET/POST /api/admin/users`, `PATCH /api/admin/users/:id` | Admin | Built | Staff accounts only. Create returns a one-time `temporary_password` (only its hash is stored). No self-deactivation or own role change (409). Deactivation ends that user's sessions |
| `PATCH /api/admin/students/:id/status` | Admin | Built, Omar (2026-12-05) | `:id` is `student.id` (the Users row's `student_id`). Body `{ status: "active" \| "graduated" \| "transferred", evidence_reference }`, strict, evidence 1-200 chars and required for every change. Returns `{ student_id, status, status_changed_at, unchanged }`; the same status again changes and audits nothing (`unchanged: true`). Audited as `student.status_changed` with the evidence. A non-active status ends the student's sessions and blocks sign-in. The forecast query and the advisor roster, dashboard and offerings leave the student out. `404 NOT_FOUND` for an unknown student |
| `GET /api/admin/terms[/summary\|/:id]`, `POST`, `PATCH /:id` | Admin | Built | Calendar fields `status`, `starts_on`, `ends_on`, `registration_locked`. One active term; closed means locked; a used term keeps its year and type (409 `TERM_IN_USE`) |
| `POST/PATCH/DELETE /api/admin/credit-limits[/:id]`, `POST /reorder` | Admin, Coordinator (Omar, 2026-12-07: the coordinator may write rules; Ayman to review) | Built | One priority per bylaw (409 `PRIORITY_TAKEN`); reorder lists every rule once; a rule a stored forecast used cannot be removed |
| `POST /api/admin/data-gaps`, `PATCH /:id` | Admin | Built | `severity` and `bylaw_scope` are admin-set; resolving needs notes |
| `GET /api/admin/courses[/summary\|/requisites\|/:id]`, `POST`, `PATCH /:id`, `POST/DELETE /:id/requisites[/:requisiteId]` | Admin | Built | Components replaced as a list; codes upper case and unique per bylaw; a course never changes bylaw; a rule must point inside the course's bylaw. `department` is null, the catalog freeze is not enforced |
| `GET /api/admin/grade-scales[/summary\|/:id]`, `PATCH /:id`, `PUT /:id/entries` | Admin | Built | Replacing letters checks points 0-4, bands 0-100, no duplicates, no overlaps. Audited as a warning (grade points feed the CGPA) |
| `GET /api/admin/programs[/summary\|/:id]`, `POST`, `PATCH /:id`, `POST /:id/tracks`, `GET /api/admin/tracks`, `PATCH /api/admin/tracks/:id` | Admin | Built | Track `status` (active/inactive/planned) and `description`. `degree` and the credit split are null |
| `GET /api/admin/study-plans[/summary\|/:id]`, `POST/PATCH/DELETE /:id/slots[/:slotId]`, `GET /api/admin/elective-pools` | Admin | Built | One course or one pool per slot, from the plan's bylaw; positions unique per term (409 `SLOT_POSITION_TAKEN`). Status comes from the gap register |
| `GET /api/admin/audit[/summary\|/:id\|/export]` | Admin | Built | The audit log, filters, related events, CSV export (formula-safe, itself logged) |
| `GET /api/admin/university-data/summary`, `/registrations[/:id]` | Admin | Built | Registrations are the real enrollments with a data check (`unresolved_result`, `label_mismatch`) |
| `GET /api/admin/university-data/snapshots` | Admin | Built, Omar (2026-12-05) | One row per distinct registration file loaded with `npm run db:import` (`version_label`, `file_name`, `imported_at`, counts, `snapshot_hash` = sha256 of the file, `is_current`). Query (strict): `q`, `kind`, `is_current`, `sort` (default `-imported_at`), `page`, `page_size`. `imported_by` is null (the CLI has no user) |
| `GET /api/admin/university-data/faculty[/:id]` | Admin | Built | No faculty file exists: empty list, `404` for an id |
| `GET /api/admin/imports`, `/summary`, `/:id`, `/:id/issues` | Admin | Built, Omar (2026-12-05) | Batches recorded by `npm run db:import` (one per loader: `student_roster`, `registration_export`), with row counts, the issues (skipped or flagged rows) and per-check status. Counts cover every file row; unmatched courses are listed for Computer Science students only. `bylaw_id` and `academic_term_id` are null |
| `PATCH /api/admin/imports/:id/issues/:issueId` | Admin | Built, Omar (2026-12-05) | Body `{ review_status: "open" \| "acknowledged" }`, strict. Audited as `import_issue.reviewed`; the same status again writes nothing |
| `GET /api/admin/class-sizes` | Admin | Built, Omar (2026-12-05) | `{ defaults, overrides }` from the `class_size` table: each default has `component`, `size`, `is_provisional`; each override has `course_id`, `course_code`, `component`, `size` |
| `PUT /api/admin/class-sizes/defaults/:component` | Admin | Built, Omar (2026-12-05) | `component`: `lecture`, `tutorial`, `computing_lab`, `physics_circuits_lab`. Body (strict) `{ size (1-500), is_provisional? }`; `is_provisional: false` records a size the doctor confirmed. Audited as `class_size.updated`; the same values change and audit nothing (`unchanged: true`) |
| `PUT` and `DELETE /api/admin/class-sizes/courses/:courseId/:component` | Admin | Built, Omar (2026-12-05) | Sets, changes (`{ size }`, strict) or removes one course's override. Audited as `class_size.override_set` / `class_size.override_removed`. `404` for an unknown course or a missing override. A new run uses the new sizes; stored runs keep the sizes they used |
| `POST /api/admin/imports`, `POST /api/admin/university-data/snapshots` | Admin | `501 NOT_AVAILABLE` | Files are loaded with `npm run db:import`, not uploaded. A browser upload is not built |
| `POST /api/forecast-runs` | Coordinator | Built, Ayman (backend `feature/forecast-engine`) | Body `{ targetTermId, informationCutoffTermId, expectedIntake? }` (strict; `expectedIntake`: up to 12 `{ termId, count (1-5000), bylaw? ('old_cs'|'bylaw_2025') }`, the starters the coordinator expects after the newest starter in the data, an assumption; each term must be fall or spring, after the newest starter and not after the target, else `400 INVALID_EXPECTED_INTAKE`; the bylaw defaults to `old_cs` (the data holds no 2025-bylaw student, Omar 2026-12-20); their demand is added to the course rows as headcount, no student lines; the cutoff must come before the target, else `400 FORECAST_CUTOFF_NOT_BEFORE_TARGET`; unknown term `400 UNKNOWN_TARGET_TERM` / `UNKNOWN_CUTOFF_TERM`). Runs the Table 8 baseline in one transaction. The target may be a future term with no registrations (seed 021 creates 2027 and 2028); the run then reads only results up to the cutoff, so grades after it are not seen `201` with one run row (below) plus `students_without_template` (only known during the run). Approved by Omar 2026-12-20; Ayman to review |
| `GET /api/forecast-runs?termId=` | Coordinator | Built, Ayman | Runs for one target term, newest first, `page`/`page_size` (default 20). Run row: `id` (= `forecast_run_id`), `academic_term_id`, `information_cutoff_term_id`, `status` (`completed`), `method_label` (`phase1-baseline v1`), `started_at`, `finished_at`, `course_count`, `incomplete_course_count`, `term_type`, `academic_year`, `cutoff_term_type`, `cutoff_academic_year`; `started_by_name`, `students_without_template`, `error_message` null (not stored); `latest_starter_term` (newest first term of any CS student in the data) and `expected_intake` (`academic_year`, `term_type`, `student_count`, `bylaw_code`) |
| `GET /api/forecast-runs/export?termId=&runId=` | Coordinator | Built (doctor meeting 2026-12-07; Ayman to review) | CSV download `forecast-runs.csv`: every course row of the term's runs (or of one run with `runId`), newest run first. Columns: run id and time, target and cutoff term, course, bylaw, method, headcount, class sizes, implied sections, the four incomplete counts, `is_incomplete`, line counts per rule 1-6, unresolved and trimmed-by-cap, `source_reference`. No student ids. `400` without `termId` |
| `GET /api/forecast-runs/:runId/pools` | Coordinator | Built (2026-12-20; Ayman to review) | `{ forecast_run_id, items: [{ elective_pool_id, pool_name, predicted_headcount }] }`: students on each elective / general-education pool box this term (a box has no per-course demand). `forecast_pool_line` table |
| `GET /api/forecast-runs/:runId/accuracy` | Coordinator | Built (2026-12-20; Ayman to review) | The run against the seats CS students hold in the target term: `{ forecast_run_id, academic_term_id, available, total_forecast, total_registered, weighted_error, bias, within_range_share, items: [{ course_id, course_code, course_title, forecast, registered, difference, within_range }] }`. `available` false (and the ratios null) until the term has registrations; `within_range` null when the forecast is under 1. 404 `FORECAST_RUN_NOT_FOUND`. Read only, no table |
| `GET/PUT /api/student/intents`, `GET/PUT /api/advisor/students/:studentId/intents` | Student; advisor (assigned students only, else 403) | Built (2026-12-20; Ayman to review) | Next-term intent. `GET ?academic_term_id=` (default: the planning term) returns `{ term, open, max_courses, selected: [{ course_id, source, created_at }], options: [{ course_id, code, title, credits, plan_status, eligibility }] }`; options are the remaining courses of the student's plan sheet (elective-box picks not offered yet). `PUT { academic_term_id, course_ids }` replaces the set for that term (at most 12; a course outside `options`, or a term that already has results, is 400 `VALIDATION_FAILED`; a graduated or transferred student is 403 `HISTORICAL_RECORDS_ONLY`). Audited (`course_intent.saved`). Table `student_course_intent`. Not a registration and not read by the forecast |
| `GET /api/coordinator/intents?academic_term_id=` | Coordinator | Built (2026-12-20) | `{ academic_term_id, students_with_intent, active_cs_students, items: [{ course_id, course_code, course_title, intent_count }] }` (active students only). Shown beside the forecast, never added to it: no realization rate exists until a term with intents has registrations |
| `GET /api/forecast-runs/:runId/courses` | Coordinator | Built, Ayman | `offering_forecast` rows of the run plus `course_title`, `credits`, `bylaw_code`, `rule_numbers` (stored rules), `headcount_low`, `headcount_high`, `lecture_sections_low`, `lecture_sections_high` (forecast -37 / +42 seats from past errors, null when the forecast is under 1; also on the course detail and in the CSV), `decision` and `decision_status` (`decided`/`pending`). Query: `q`, `bylaw_code`, `method`, `is_incomplete`, `decision_status`, `has_unresolved`, `sort` (`course_code` default, `course_title`, `bylaw_code`, `predicted_headcount`, `unresolved_pair_count`), `page`, `page_size` (default 100). `404 FORECAST_RUN_NOT_FOUND` |
| `GET /api/forecast-runs/:runId/courses/:courseId` | Coordinator | Built, Ayman | One course row plus `course`, `components`, `by_rule` (`rule_number`, `line_count`, `trimmed_by_cap_count`), `unresolved_reasons`, `line_count_total`, `trimmed_by_cap_total`, `decision`. No student ids ([evidence-format.md](evidence-format.md)). `404 FORECAST_COURSE_NOT_FOUND` |
| `GET /api/courses/:courseId/rules` | Coordinator | Planned, Ayman | Stored requisite groups for that course |
| `GET /api/data-gaps` | Coordinator | Built | The data-gap register, read only. Same rows, filters (`q`, `status`, `category`, `severity`, `affected_entity`), sorts and paging as `GET /api/admin/data-gaps`, plus `open_count` and `resolved_count`. Status is `open` or `resolved`. Writes stay admin-only |
| `GET /api/coordinator/terms` | Coordinator | Built, Omar (merged 2026-11-29 before Backend B's review) | Term picker for the forecast and decision screens. See [Proposed coordinator reads](#proposed-coordinator-reads) |
| `GET /api/coordinator/bylaw-reference` | Coordinator | Built, Omar (merged 2026-11-29 before Backend B's review) | Both bylaws' stored rules, read only. See below |
| `GET /api/coordinator/study-plan-baseline` | Coordinator | Built, Omar (merged 2026-11-29 before Backend B's review) | The official plan sheets, read only. See below |
| `GET /api/coordinator/study-plan-baseline/:templateId` | Coordinator | Built, Omar (merged 2026-11-29 before Backend B's review) | One sheet with its slots. See below |
| `GET /api/coordinator/decision-history` | Coordinator | Built, Omar (merged 2026-11-29 before Backend B's review) | Every saved opening decision, newest first, read from the audit log. See below |
| `GET /api/advisor/dashboard` | Advisor | Built, Omar (2026-11-29) | Over the advisor's assigned students only: `advisor`, `planning_term`, `forecast_run`, `caseload` (`total`, `by_bylaw`, `flagged_count`, `unresolved_attempt_count`, `without_template_count`, `not_scored_standing_count`), `progress` (one page of students, lowest progress first; query `page`, `page_size` default 10 max 50; `progress_page` = `{ page, page_size, total }`), `attention` (the first 5 flagged students; the count is `caseload.flagged_count`, the rest via `/advisor/students?flag=`), `offering_overview` (courses in an advisee's remaining plan by decision status) |
| `GET /api/advisor/students` | Advisor | Built, Omar (2026-11-29) | Assigned students: `id`, `university_id`, `full_name`, `cohort_year`, `bylaw_code`, `program_code`, `track_code`, `has_template`, `credits_passed`, `graduation_credits`, `progress_percent`, `cgpa`, `standing`, `standing_status`, `unresolved_count`, `flags` (`low_cgpa`, `unresolved_attempt`, `failed_outstanding`, `no_template`, `null_credit_cap`). Query `q`, `bylaw`, `standing` (a level or `not_scored`), `flag`, `sort` (`university_id` default, `full_name`, `cohort_year`, `bylaw_code`, `credits_passed`, `progress_percent`, `cgpa`), paging |
| `GET /api/advisor/students/:studentId` | Advisor | Built, Omar (2026-11-29) | `profile`, `summary` (+ `standing_status`), `flags`, `planning_term`, `information_cutoff_term`, `transcript` (by term, each course with `attempt_number`), `credit_limit`. A student not assigned to this advisor: `403 FORBIDDEN` A student who graduated or transferred (`student_status` is not `active`) returns `student_status`, `profile`, `summary` and `transcript` only. |
| `GET /api/advisor/students/:studentId/courses` | Advisor | Built, Omar (2026-11-29) | The student's plan view (as `GET /api/student/my-courses`, items also carry `plan_year`, `plan_term`) plus `next_standing`. Query `academic_term_id`, `eligibility`, `projection` (`expected`/`unresolved`/`later`). Not assigned: `403` `403 HISTORICAL_RECORDS_ONLY` for a student who graduated or transferred. |
| `GET /api/advisor/students/:studentId/plan` | Advisor | Built, Omar (2026-12-07), Ayman to review | The assigned student's plan sheet with progress, same body as `GET /api/student/plan`. Not assigned: `403`; graduated or transferred: `403 HISTORICAL_RECORDS_ONLY` |
| `GET /api/advisor/students/:studentId/custom-plan` | Advisor | Built, Omar (2026-12-07), Ayman to review | Same body as `GET /api/student/custom-plan` for an assigned student. Not assigned: `403`; graduated or transferred: `403 HISTORICAL_RECORDS_ONLY` |
| `GET /api/advisor/students/:studentId/expected-graduation` | Advisor | Built, Omar (2026-12-07), Ayman to review | Expected graduation of an assigned student, read from the custom plan: the plan's last term. Returns `status` (`PROJECTED`, `COURSES_UNPLACED`, `CREDIT_LIMIT_UNKNOWN`, `NO_PLAN`), `expected` (`academic_year`, `term_type`, `graduation_year`, null unless projected), `terms_remaining`, `credits_remaining`, `credits_passed`, `cgpa`, `needs_custom_plan`, `reasons`, `warnings`, `assumptions`. A prediction under those assumptions, not a promise. Not assigned: `403`; graduated or transferred: `403 HISTORICAL_RECORDS_ONLY` |
| `GET/POST/PUT/DELETE /api/advisor/students/:studentId/saved-plan` | Advisor | Built, Omar (2026-12-07), Ayman to review | Assigned students only (`403` otherwise; writes also `403 HISTORICAL_RECORDS_ONLY` for graduated or transferred). `POST` stores the engine's current custom plan (`409 NO_PLAN` without a sheet); `PUT { terms: [{ academic_year, term_type, courses: [{ course_id or null for an elective box }] }] }` replaces it (a course once, courses of the student's bylaw; credit caps are not enforced on an advisor's edit); `DELETE` removes it. Writes are audited (`student_plan.*`) and notify the student |
| `POST /api/advisor/students/:studentId/add-drop/check` | Advisor | Built, Omar (2026-12-07), Ayman to review | Same body and response as `POST /api/student/add-drop/check`, for an assigned student. Not assigned: `403`; graduated or transferred: `403 HISTORICAL_RECORDS_ONLY` |
| `GET /api/rules/credit-limits/template` | Coordinator, Admin | Built, Omar (2026-12-07), Ayman to review | The current credit-limit rules of every bylaw as a CSV download (`text/csv`), to edit and import. Columns: `bylaw, priority, term_type, population, min_cgpa, max_cgpa, min_cgpa_inclusive, max_cgpa_inclusive, max_credits, min_credits, source_reference` |
| `POST /api/rules/credit-limits/import` | Coordinator, Admin | Built, Omar (2026-12-07), Ayman to review | Body `{ csv, apply }` (strict, `csv` up to 14,000 chars, up to 200 rows). `apply: false` (default) validates and returns the changes only. `apply: true` saves them in one transaction and writes one `credit_limit.imported` audit event per bylaw. The file is the whole rule set of each bylaw it names: rows match by `(bylaw, priority)`, are changed in place, added, or removed when missing from the file. Bad file: `400 VALIDATION_FAILED`, one `details` entry per cell with `path` `row N: column` (row 1 is the header). A row that a stored forecast used cannot be removed: `409 CREDIT_LIMIT_IN_USE`. Response `{ applied, rows, created[], updated[] (with fields), deleted[], unchanged }` |
| `GET /api/advisor/offerings` | Advisor | Built, Omar (2026-11-29) | The term's forecast or decided courses (both bylaws) plus courses in an advisee's remaining plan, each with the offering and `advisee_count`, `advisee_eligible_count`. `totals.headcount_by_bylaw` is per bylaw; there is no combined headcount. Query `academic_term_id`, `q`, `bylaw`, `method`, `decision_status`, `is_incomplete`, `relevant`, `sort` (`code` default, `title`, `bylaw_code`, `predicted_headcount`, `unresolved_pair_count`, `advisee_count`), paging |
| `GET /api/advisor/offerings/:courseId` | Advisor | Built, Omar (2026-11-29) | `course`, `components`, `requisites`, `planning_term`, `forecast_run`, `offering`, `forecast` (class sizes, counts, aggregate evidence by rule; no student ids), `decision`, `advisees` (only this advisor's students with the course remaining). `404` unknown course |
| `GET /api/advisor/rules` | Advisor | Built, Omar (2026-12-07) | Read only, for the advisor rules panel: `bylaws[]` (as `GET /api/coordinator/bylaw-reference`: stored credit limits, standing bands, grade scale), `comparison[]`, and `credit_requirements[]` (`course_id`, `code`, `title`, `bylaw_code`, `min_credits_passed`, `source_reference`) from the credit-count requisites. No add/drop rule exists in the data yet |
| `GET /api/advisor-assignments/advisors` | Coordinator, admin | Built, Omar (2026-11-29) | Active advisors `{ items: [{ id, username, full_name, staff_code, student_count }], unassigned_student_count }` |
| `GET /api/advisor-assignments/students` | Coordinator, admin | Built, Omar (2026-11-29) | One page of CS students with their advisor: `student_id`, `university_id`, `student_name`, `cohort_year`, `bylaw_code`, `track_code`, `advisor_id`, `advisor_username`, `advisor_name`, `assigned_at`. Query `q` (ID or name), `advisor_id`, `unassigned=true`, `assigned=true`, `bylaw_code`, `sort` (`university_id` default, `cohort_year`, `bylaw_code`, `advisor_name`, `assigned_at`), `page`, `page_size` (default 25) |
| `PUT /api/advisor-assignments` | Coordinator, admin | Built, Omar (2026-11-29) | Body `{ advisor_id, student_ids: [1-500] }`. Gives the students to that advisor; a student with another advisor moves (one advisor per student). Returns `{ advisor_id, added, moved, unchanged }`. `400` on `advisor_id` (not an active advisor) or `student_ids` (not CS students). Audited as `advisor.assigned` |
| `POST /api/advisor-assignments/unassign` | Coordinator, admin | Built, Omar (2026-11-29) | Body `{ student_ids }`. Returns `{ removed, not_assigned }`. Audited as `advisor.unassigned` |
| `POST /api/assistant/messages` | Student (pending decision 1), advisor, coordinator, admin | Planned, draft contract | Role-scoped answer with reasoning, citations, links and coordinator drafts. Writes nothing, stores no answer. See [contracts/ai-assistant.md](../contracts/ai-assistant.md) |
| `POST /api/assistant/feedback` | Same as messages | Planned, draft contract | Helpful / not helpful, one log line, no text stored. `204` |
| `GET /health` (FastAPI) | Public on FastAPI | Planned, AI team | No service key. FastAPI binds `127.0.0.1` |
| `POST /agent` (FastAPI) | Node only | Planned, AI team | `X-Service-Key` and capability token |
| `POST /internal/ai/tools/:name` | FastAPI only (loopback) | Planned, draft contract | Read-only tools; every scope check of the matching user route runs again |

### `user` object

Returned by login, signup, `/api/me` and onboarding. Never contains password data.

```json
{
  "id": 7, "role": "student", "username": "mora22t", "full_name": "Omar Tarek",
  "student_id": 412, "birthdate": "2005-03-14",
  "preferred_language": "en", "preferred_theme": "light", "onboarded_at": "2026-11-27T10:00:00.000Z"
}
```

`student_id` is null for staff. There is no `phone`, `email`, `staff_code` or `last_login_at`: `app_user` has no such columns, and sending `phone` to onboarding is a `400`.

### `GET /api/student/academic-data`

```json
{
  "profile": { "university_id", "cohort_year", "bylaw_code", "program_code", "program_name", "track_code", "track_name", "english_path", "math_path", "advisor_name" },
  "summary": { "credits_passed", "cgpa", "standing", "standing_band", "attempts", "unresolved_count", "graduation_credits", "credits_remaining", "progress_percent" },
  "terms": [{ "term": { "id", "academic_year", "term_type" }, "courses": [], "credits_attempted", "credits_passed", "term_gpa" }],
  "in_progress": []
}
```

- The student is always the session's `app_user.student_id`. `403 FORBIDDEN` if the account has no student link.
- `advisor_name` is the assigned advisor (`advisor_assignment`), or null when none is assigned. Students have no stored name of their own in Phase 1 data.
- Passed or not comes from the stored `enrollment.attempt_state`; nothing is recalculated.
- `credits_passed` counts each course once, even if it was passed twice.
- `cgpa`: the highest grade per course counts (confirmed by the doctor on 2026-11-27). Only courses with `counts_in_gpa = true` and letters that have grade points take part. String such as `"2.91"`, or null.
- `term_gpa`: every graded attempt in that term.
- `standing`: the highest `standing_band` whose minimum the passed credits reach. Both bylaws have numbered bands (old: 0, 36, 71, 106 since the team decision of 2026-11-27), so it is null only when a bylaw has none.
- Terms are oldest first (spring, summer, fall within a year). `in_progress` lists attempts whose `attempt_state` is `unresolved`.
- Not included yet: `credit_limit`, `planning_term` (need the forecast engine) and `credits_by_area` (no area column).

### `PUT /api/offering-decisions`

Body:

```json
{
  "course_id": 31, "academic_term_id": 9, "offering_forecast_id": 120,
  "lecture_open": true, "tutorial_open": false, "lab_open": null,
  "decision_notes": "Optional reason"
}
```

- Send `offering_forecast_id`, or both `course_id` and `academic_term_id`. With only the forecast row id, the row supplies the course and term. If both are sent they must match the row.
- Flags are `true` (open), `false` (do not open) or `null` (not decided). A non-null flag for a component the course does not have is a `400`. A course with no component rows may set all three.
- Notes are required when a flag goes against the implied sections of the compared forecast row: opened while it implies 0, or closed while it implies 1 or more. A null flag or a null implied count is not compared.
- The compared row is the one sent, or else the newest stored `offering_forecast` row for the course and term. With none, nothing is compared.
- One decision per course and term: saving again replaces it.
- The approver (`approved_by_user_id`, `approved_by_name`, `approved_at`) comes from the session when any flag is set, and is cleared when all three flags are null.
- No section counts are accepted or stored.

Response (same shape as a list item):

```json
{
  "id": 3, "academic_term_id": 9, "course_id": 31, "offering_forecast_id": 120,
  "lecture_open": true, "tutorial_open": false, "lab_open": null, "decision_notes": null,
  "approved_by_user_id": 2, "approved_by_name": "Dr. Coordinator", "approved_at": "...",
  "created_at": "...", "updated_at": "...",
  "course_code": "CSC 211", "course_title": "...", "bylaw_code": "bylaw_2025",
  "components": ["lab", "lecture"], "predicted_headcount": "2.05",
  "implied_lecture_sections": 1, "implied_tutorial_sections": 0, "implied_lab_sections": null,
  "differs_from_implied": false
}
```

### Admin user row

```json
{
  "id": 1, "full_name": "Omar Tarek", "username": "mora22t", "role": "admin",
  "display_id": null, "bylaw_scope": "systemwide", "status": "active",
  "last_login_at": null, "created_at": "..."
}
```

`full_name` falls back to the username. `display_id` is the student's university ID (null for staff). `bylaw_scope` is the student's bylaw code, `systemwide` for admins, `both` for other staff.

### Admin changes are audited

Every admin write is saved in the same transaction as an `audit_event` row. Sign-ins, failed sign-ins (with the username typed, as warnings) and sign-outs are logged too. Each entry has: who (user id, username, name and role copied in), what (`action` such as `bylaw.updated`, `category`), which record (`entity_type`, `entity_id`, `entity_label`), the before/after of each changed field (`details`), the masked IP (`10.20.x.x`) and a request id. Nothing is written without its audit entry.

Re-running `npm run db:seed` overwrites the seeded columns of reference tables (for example a bylaw's name or pass percentage) with the seed values. Columns the seeds do not write (`bylaw.status`, `bylaw.effective_from_cohort`) keep their admin values.

### Proposed coordinator reads

Proposed 2026-11-27 for Backend B (Ayman); built and merged 2026-11-29 (backend #39, #52) on Omar's decision, before Backend B's review. Ayman may still change them; the frontend reaches them only through `VITE_REAL_API_PATHS` until then. All four are read only, coordinator only, and reuse the admin reads that already exist (terms, bylaws, credit limits, grade scales, study plans), so they add no tables and no writes. They replace four calls the coordinator screens make to mocks today. Every value comes from the database; a field with no source is null, never filled in.

**`GET /api/coordinator/terms`**: `{ items, total, planning_term_id, default_cutoff_term_id }`, newest first.

| Field | Source |
|---|---|
| `id`, `academic_year`, `term_type`, `status`, `starts_on`, `ends_on`, `registration_locked` | `academic_term_calendar` view, the same values as `GET /api/admin/terms` |
| `decision_count` | Rows in `offering_decision` for the term |
| `run_count` | Distinct `forecast_run_id` in `offering_forecast` for the term |
| `latest_completed_run_id` | The newest run for the term (a run exists only once its transaction committed). Null when the term has none |
| `is_planning_term`, `planning_term_id`, `planning_term_is_set` | The term the coordinator set with `PUT /api/coordinator/planning-term`; with none set, the target term of the newest run (`planning_term_is_set` false) |
| `is_finalised` | The term has enrollments and none with a blank grade (`active`) |
| `default_cutoff_term_id` | The newest finalised term before the planning term (the coordinator can override it in `POST /api/forecast-runs`) |

**`PUT /api/coordinator/planning-term`** (coordinator, 2026-12-05): body `{ term_id }`, strict. One term holds the flag. Returns `{ planning_term_id, unchanged }`; the same term again writes nothing. Audited as `planning_term.set`. `404 NOT_FOUND` for an unknown term.

**`GET /api/courses/:courseId/rules`** (coordinator, 2026-12-05): `{ course_id, course, groups }`. `groups[]` is `{ group_number, requisites }` (same group number = AND, different groups = OR); each requisite has `id`, `requisite_type`, `min_credits_passed`, `required_course`, `standing_band`, `placement`, `source_reference`. The same stored rows as `GET /api/admin/courses/:id`. `404 NOT_FOUND` for an unknown course.

**`GET /api/coordinator/bylaw-reference`**: `{ bylaws, class_sizes, comparison }`.

| Field | Source |
|---|---|
| `bylaws[]` | Each bylaw as in `GET /api/admin/bylaws/:id`, plus its `credit_limits`, `standing_bands`, `grade_scale` (with letters), `course_count`, `requisite_count` and `rule_count` (credit-limit rows) |
| `comparison[]` | One row per stored bylaw field (`graduation_credits`, `pass_percentage`, `final_exam_min_percentage`, `training_credits_excluded_from_gpa`), with each bylaw's value and its `source_reference` |
| `class_sizes` | `{ defaults, override_count }` from the `class_size` table: each default has `component`, `size`, `is_provisional`, `source_reference` |

**`GET /api/coordinator/study-plan-baseline`**: `{ items, total, templates_2025, students_without_template, students_2025_without_sheet, data_gaps }`.

| Field | Source |
|---|---|
| `items[]` | Each `plan_template` from the admin study-plan read: ids, `bylaw_code`, `track_code`, `track_name`, `english_path`, `math_path`, `source_sheet`, `source_reference`, `slot_count`. Renamed for the coordinator screen: `elective_slot_count` is the admin `pool_slot_count`, `total_credits` is `credits_total` (null when a pool's courses differ in credits). `term_types_used` lists the term types the slots use. `status` is `complete`, or `partial` where the admin read says `has_gaps` |
| `templates_2025` | The 2025 bylaw's templates. Empty today: none are seeded |
| `data_gaps` | The open gaps the admin read links to these templates (by bylaw scope) |
| `matched_student_count`, `students_without_template`, `students_2025_without_sheet` | null. They need each student's track and paths, which the student loader does not infer yet (Kamel) |
| `unreadable_regions` | `[]`. Nothing in the database records them |

**`GET /api/coordinator/study-plan-baseline/:templateId`**: one `items[]` row plus `slots`: `id`, `study_year`, `term_type`, `position`, `course_id`, `elective_pool_id`, `source_reference`, `course` (code, title, credits) or `elective_pool` (`name`, `choose_count`, `courses`). The same data as `GET /api/admin/study-plans/:id`. `404 NOT_FOUND` for an unknown id.

**`GET /api/coordinator/decision-history`** (added 2026-11-29): `{ items, total, page, page_size, approvers }`. One row per `offering_decision.saved` audit event, so no new table. Query: `termId`, `course_id`, `action` (`created`|`updated`), `actor_name`, `bylaw_code`, `q` (course code or title, notes, actor), `sort` (`occurred_at`, `course_code`, `actor_name`, `action`; default `-occurred_at`), `page`, `page_size`.

| Field | Source |
|---|---|
| `id`, `occurred_at`, `actor_name` | The audit event |
| `decision_id`, `academic_term_id`, `course_id` | The decision the event names, joined to `offering_decision` |
| `action` | `created` for the decision's first event, `updated` after |
| `lecture_open`, `tutorial_open`, `lab_open`, `decision_notes` | The decision as it stood after that save: the event's changes replayed in order from an empty decision |
| `course_code`, `course_title`, `bylaw_code`, `term_type`, `academic_year` | `course`, `bylaw`, `academic_term` |
| `approvers` | Distinct `actor_name` across the events |

Limit: a decision saved before saves were audited (backend #40) has no first event, so its replayed values start from empty. No real decision existed then.

**Questions for Backend B**

1. Runs have no status column today (a run is a `forecast_run_id` on `offering_forecast` rows). What makes a run "completed", so `latest_completed_run_id` can be filled?
2. Which term is the planning term: the term after the active one, or something the coordinator picks?
3. Should `default_cutoff_term_id` be the latest closed term before the planning term? It feeds `informationCutoffTermId` in `POST /api/forecast-runs`, so it is your call.
4. Class sizes (lecture 60, tutorial 30, labs 30/15/15, provisional) are config in the forecast code. Should this route read the same config, or leave `class_sizes` out?

### Admin reference reads: what is real and what is null

Every value comes from the database. A field the database has no source for is null or empty, never filled in:

| Field | Value | Why |
|---|---|---|
| Credit limit `data_gap_id` | null | No column links a `credit_limit` row to a gap. The summary's `open_gaps` lists them instead |
| Data gap `severity`, summary `open_by_severity` | null | `data_gap` has no severity. Filtering by severity returns no rows |
| Data gap `import_issue_count`, `import_issues`, summary `linked_import_issues` | null / `[]` | There are no import tables |
| Data gap `bylaw_scope` | Read from the gap itself | `old_cs` when the category starts with `old_` or the source cites the old bylaw PDF or the old study-plan sheets; `bylaw_2025` when the category starts with `new_` or the source cites the 2025 bylaw PDF. Empty when it cites neither |

## AI assistant

Replaced by [contracts/ai-assistant.md](../contracts/ai-assistant.md) (draft, 2026-12-05): `POST /api/assistant/messages`, FastAPI `POST /agent`, Node `/internal/ai/tools/*`, agents per role, grounding rules and refusal codes. The old `POST /explain` with `kind` `rule` / `forecast` is dropped. Python still computes no `p`, headcount, eligibility, sections or approval, and the assistant writes nothing.

## Not in the contract

- Any Phase 2 advising-case, messaging, plan-workspace or dynamic-block route or payload. (The read-only advisor routes above were added on Omar's decision, 2026-11-29.)
- A general chatbot. The assistant answers only the topics of its agents (pending decision 1 for students).
- Hidden-semester MAE, an accuracy field, or an evaluation run.
- Client `userId` or `approvedBy` on any body; section counts on `PUT /api/offering-decisions`.
- Stored assistant conversations or answers.
- Decision history: needs a table that keeps every save.
- SSO, password-reset email, refresh tokens.
- API versioning, GraphQL, WebSockets, a message queue, Redis.
- Registration write-back, timetable, room scheduling, petitions, internship workflow.
- A second error envelope for FastAPI.


### Notifications (2026-12-05)

Written in the transaction of the change they announce. Types and audiences (the frontend localises these):

| Type | Who gets it | Params |
|---|---|---|
| `advisor_assignment` | The student (only if they have signed in once), the new advisor, and the previous advisor when the student moved or was removed | `audience` (`student` / `advisor` / `previous_advisor`), `action` (`assigned` / `transferred` / `unassigned`), `student_id`, `student_name`, `university_id`, `advisor_name` |
| `forecast_ready` | Every active coordinator, when a run is stored | `run_id`, `term_type`, `academic_year`; link to the run |
| `offering_decision` | Every active coordinator, when a decision is saved. When the decision changed and a forecast row backs it: the signed-in students with a positive p in that row (`audience: "student"`), and each advisor with assigned students among them (`audience: "advisor"`, `student_count`) | `audience`, `course_code`, `term` (`student_count` for advisors) |

Not produced yet: account, import and data-gap events, and `conflict` (no timetable in Phase 1).
