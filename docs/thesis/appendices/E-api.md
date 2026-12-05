# Appendix E: API Documentation

The API is a JSON interface served by the Node.js back end under the path /api. Every route except sign-in, sign-out and the health check requires the session cookie; the role listed is the role the account must have, read from the database on each request. Bodies and queries are validated by strict schemas, so any key not listed in the contract is refused with HTTP 400, and errors use one envelope with a stable code. {tbl:api} lists the routes documented in the contract on 5 December 2026, with the first sentence of each description. The complete contract, with bodies, query parameters and errors, is the file docs/api-contract.md in the back-end repository, and the error envelope is defined in contracts/errors.md. Routes marked as planned belong to the explanation service, which is not implemented. The two routes POST /api/auth/signup/lookup and POST /api/auth/signup remain in the back end, but the front end no longer uses them, because student sign-up was dropped and students sign in with the university ID.

Table: {tbl:api} Documented API routes
| Route | Role | Status | Purpose |
|---|---|---|---|
| `GET /health` | Public | Built | `{ "status": "ok" }` |
| `POST /api/auth/login` | Public | Built | Body `{ username, password }` |
| `POST /api/auth/logout` | Public | Built | Revokes the session on the server (if the cookie holds a valid token) and clears the cookie |
| `GET /api/me` | Session | Built | `{ user }` |
| `POST /api/auth/signup/lookup` | Public | Built | Body `{ university_id }` |
| `POST /api/auth/signup` | Public | Built | Body `{ university_id, username, password }` |
| `POST /api/auth/student-login` | Public | Built | Body `{ university_id }` only, no password (Omar's decision, 2026-11-29) |
| `POST /api/auth/signup/advisor` | Public | Built | Body `{ username, password, full_name }` (username and password rules as student signup) |
| `PATCH /api/me/onboarding` | Session | Built | Body: any of `full_name`, `birthdate` (`YYYY-MM-DD`), `preferred_language` (`en`/`ar`), `preferred_theme` (`light`/`dark`) |
| `PATCH /api/me/password` | Session | Built | Body `{ current_password, new_password }` (8-128, must differ) |
| `GET /api/notifications` | Session | Built | The signed-in user's notifications, newest first, dismissed ones left out |
| `POST /api/notifications/:id/read` | Session | Built | Idempotent |
| `POST /api/notifications/read-all` | Session | Built | `{ updated, unread_count }` |
| `POST /api/notifications/:id/dismiss` | Session | Built | Hides the user's own notification; another user's: `404` |
| `GET /api/student/academic-data` | Student | Built | The signed-in student's record |
| `GET /api/student/my-courses` | Student | Built | Plan courses not yet passed, from the student's plan sheet (bylaw + track + English and math path) |
| `GET /api/student/expected-offerings` | Student | Built | The term's forecast or decided courses in the student's bylaw, each with `on_my_plan`, `plan_status`, `eligibility` (`passed` too), `blocked_by`,... |
| `GET /api/student/expected-offerings/:courseId` | Student | Built | One course: `course`, `components`, `offering`, `eligibility`, `requisite_groups`, `blocked_by`, `plan`, `planning_position`, `expected_for_me`,... |
| `GET /api/student/dashboard` | Student | Built | `profile`, `summary` (as academic-data), `planning_term`, `planning_position`, `has_template`, `run`, `decision_counts`, `credit_limit`,... |
| `PUT /api/offering-decisions` | Coordinator | Built | Opening flags for one course and term |
| `GET /api/offering-decisions?termId=` | Coordinator | Built | One page of the term's decisions |
| `GET /api/admin/users/summary` | Admin | Built | `{ total_active, total, students, students_on_2025, advisors, coordinators, admins }` (active accounts, except `total`) |
| `GET /api/admin/users` | Admin | Built | One page of accounts |
| `GET /api/admin/credit-limits/summary` | Admin | Built | `{ total, stated_count, unstated_count, bylaw_count, highest_max_credits, open_gaps, by_bylaw }` |
| `GET /api/admin/credit-limits` | Admin | Built | `credit_limit` rows plus `bylaw_code`, `rule_kind` (`maximum`/`minimum`/`floor_waived`/`unstated`), `category` (display group), `is_unstated`,... |
| `GET /api/admin/data-gaps/summary` | Admin | Built | `{ total, open, resolved, open_by_severity, by_category, affected_bylaws, linked_import_issues, last_updated_at }` |
| `GET /api/admin/data-gaps` | Admin | Built | `data_gap` rows plus `gap_code` (`GAP-001`), `severity` (null), `bylaw_scope`, `import_issue_count` (null) |
| `GET /api/admin/data-gaps/:id` | Admin | Built | One gap plus `import_issues: []` |
| `GET /api/admin/bylaws/summary` | Admin | Built | `{ total, active, cross_bylaw_merge_allowed: false, by_bylaw: [{ bylaw_id, code, course_count, program_count, track_count, credit_limit_count,... |
| `GET /api/admin/bylaws` | Admin | Built | Bylaw rows plus `cohort_from`, `cohort_to` (until the next dated bylaw starts), `pass_grade` (the letter whose band starts at the pass... |
| `GET /api/admin/bylaws/:id` | Admin | Built | List row plus `programs`, `tracks`, `standing_bands` |
| `POST /api/admin/bylaws` | Admin | Built | Body: `code` (2-32 of `a-z 0-9 _`), `name`, `description?`, `graduation_credits`, `training_credits_excluded_from_gpa?`, `pass_percentage`... |
| `PATCH /api/admin/bylaws/:id` | Admin | Built | Any create field |
| `DELETE /api/admin/bylaws/:id` | Admin | Built | `204` |
| `GET /api/admin/dashboard` | Admin | Built | Users by role, courses by bylaw, open gaps by severity and category, a status row per reference area |
| `GET/POST /api/admin/users`, `PATCH /api/admin/users/:id` | Admin | Built | Staff accounts only |
| `PATCH /api/admin/students/:id/status` | Admin | Built | `:id` is `student.id` (the Users row's `student_id`) |
| `GET /api/admin/terms[/summary\//:id]`, `POST`, `PATCH /:id` | Admin | Built | Calendar fields `status`, `starts_on`, `ends_on`, `registration_locked` |
| `POST/PATCH/DELETE /api/admin/credit-limits[/:id]`, `POST /reorder` | Admin | Built | One priority per bylaw (409 `PRIORITY_TAKEN`); reorder lists every rule once; a rule a stored forecast used cannot be removed |
| `POST /api/admin/data-gaps`, `PATCH /:id` | Admin | Built | `severity` and `bylaw_scope` are admin-set; resolving needs notes |
| `GET /api/admin/courses[/summary\//requisites\//:id]`, `POST`, `PATCH /:id`, `POST/DELETE /:id/requisites[/:requisiteId]` | Admin | Built | Components replaced as a list; codes upper case and unique per bylaw; a course never changes bylaw; a rule must point inside the course's bylaw |
| `GET /api/admin/grade-scales[/summary\//:id]`, `PATCH /:id`, `PUT /:id/entries` | Admin | Built | Replacing letters checks points 0-4, bands 0-100, no duplicates, no overlaps |
| `GET /api/admin/programs[/summary\//:id]`, `POST`, `PATCH /:id`, `POST /:id/tracks`, `GET /api/admin/tracks`, `PATCH /api/admin/tracks/:id` | Admin | Built | Track `status` (active/inactive/planned) and `description` |
| `GET /api/admin/study-plans[/summary\//:id]`, `POST/PATCH/DELETE /:id/slots[/:slotId]`, `GET /api/admin/elective-pools` | Admin | Built | One course or one pool per slot, from the plan's bylaw; positions unique per term (409 `SLOT_POSITION_TAKEN`) |
| `GET /api/admin/audit[/summary\//:id\//export]` | Admin | Built | The audit log, filters, related events, CSV export (formula-safe, itself logged) |
| `GET /api/admin/university-data/summary`, `/registrations[/:id]` | Admin | Built | Registrations are the real enrollments with a data check (`unresolved_result`, `label_mismatch`) |
| `GET /api/admin/university-data/snapshots` | Admin | Built | One row per distinct registration file loaded with `npm run db:import` (`version_label`, `file_name`, `imported_at`, counts, `snapshot_hash` =... |
| `GET /api/admin/university-data/faculty[/:id]` | Admin | Built | No faculty file exists: empty list, `404` for an id |
| `GET /api/admin/imports`, `/summary`, `/:id`, `/:id/issues` | Admin | Built | Batches recorded by `npm run db:import` (one per loader: `student_roster`, `registration_export`), with row counts, the issues (skipped or flagged... |
| `PATCH /api/admin/imports/:id/issues/:issueId` | Admin | Built | Body `{ review_status: "open" / "acknowledged" }`, strict |
| `GET /api/admin/class-sizes` | Admin | Built | `{ defaults, overrides }` from the `class_size` table: each default has `component`, `size`, `is_provisional`; each override has `course_id`,... |
| `PUT /api/admin/class-sizes/defaults/:component` | Admin | Built | `component`: `lecture`, `tutorial`, `computing_lab`, `physics_circuits_lab` |
| `PUT` and `DELETE /api/admin/class-sizes/courses/:courseId/:component` | Admin | Built | Sets, changes (`{ size }`, strict) or removes one course's override |
| `POST /api/admin/imports`, `POST /api/admin/university-data/snapshots` | Admin | Not available (501) | Files are loaded with `npm run db:import`, not uploaded |
| `POST /api/forecast-runs` | Coordinator | Built | Body `{ targetTermId, informationCutoffTermId }` (strict; the cutoff must come before the target, else `400 FORECAST_CUTOFF_NOT_BEFORE_TARGET`;... |
| `GET /api/forecast-runs?termId=` | Coordinator | Built | Runs for one target term, newest first, `page`/`page_size` (default 20) |
| `GET /api/forecast-runs/:runId/courses` | Coordinator | Built | `offering_forecast` rows of the run plus `course_title`, `credits`, `bylaw_code`, `rule_numbers` (stored rules), `decision` and `decision_status`... |
| `GET /api/forecast-runs/:runId/courses/:courseId` | Coordinator | Built | One course row plus `course`, `components`, `by_rule` (`rule_number`, `line_count`, `trimmed_by_cap_count`), `unresolved_reasons`,... |
| `GET /api/courses/:courseId/rules` | Coordinator | Planned | Stored requisite groups for that course |
| `GET /api/data-gaps` | Coordinator | Built | The data-gap register, read only |
| `GET /api/coordinator/terms` | Coordinator | Built | Term picker for the forecast and decision screens |
| `GET /api/coordinator/bylaw-reference` | Coordinator | Built | Both bylaws' stored rules, read only |
| `GET /api/coordinator/study-plan-baseline` | Coordinator | Built | The official plan sheets, read only |
| `GET /api/coordinator/study-plan-baseline/:templateId` | Coordinator | Built | One sheet with its slots |
| `GET /api/coordinator/decision-history` | Coordinator | Built | Every saved opening decision, newest first, read from the audit log |
| `GET /api/advisor/dashboard` | Advisor | Built | Over the advisor's assigned students only: `advisor`, `planning_term`, `forecast_run`, `caseload` (`total`, `by_bylaw`, `flagged_count`,... |
| `GET /api/advisor/students` | Advisor | Built | Assigned students: `id`, `university_id`, `full_name`, `cohort_year`, `bylaw_code`, `program_code`, `track_code`, `has_template`,... |
| `GET /api/advisor/students/:studentId` | Advisor | Built | `profile`, `summary` (+ `standing_status`), `flags`, `planning_term`, `information_cutoff_term`, `transcript` (by term, each course with... |
| `GET /api/advisor/students/:studentId/courses` | Advisor | Built | The student's plan view (as `GET /api/student/my-courses`, items also carry `plan_year`, `plan_term`) plus `next_standing` |
| `GET /api/advisor/offerings` | Advisor | Built | The term's forecast or decided courses (both bylaws) plus courses in an advisee's remaining plan, each with the offering and `advisee_count`,... |
| `GET /api/advisor/offerings/:courseId` | Advisor | Built | `course`, `components`, `requisites`, `planning_term`, `forecast_run`, `offering`, `forecast` (class sizes, counts, aggregate evidence by rule; no... |
| `GET /api/advisor-assignments/advisors` | Coordinator, admin | Built | Active advisors `{ items: [{ id, username, full_name, staff_code, student_count }], unassigned_student_count }` |
| `GET /api/advisor-assignments/students` | Coordinator, admin | Built | One page of CS students with their advisor: `student_id`, `university_id`, `student_name`, `cohort_year`, `bylaw_code`, `track_code`,... |
| `PUT /api/advisor-assignments` | Coordinator, admin | Built | Body `{ advisor_id, student_ids: [1-500] }` |
| `POST /api/advisor-assignments/unassign` | Coordinator, admin | Built | Body `{ student_ids }` |
| `POST /api/explanations` | Coordinator | Planned | Builds context from stored rows and calls FastAPI. Does not store the answer |
| `GET /health` (FastAPI) | Public on FastAPI | Planned | No service key |
| `POST /explain` (FastAPI) | Node only | Planned | Requires `X-Service-Key` |
