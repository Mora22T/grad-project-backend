# Frontend API inventory

Every API call the frontend makes, and whether the backend serves it.

Snapshot 2026-12-01, after frontend #64-#72 (no mock data in the app; password reset dropped) (first taken 2026-11-27), from frontend `main` (`src/services/api/`) and backend `main` (`src/routes/index.js`). Owner: Omar. This file lists what exists; it approves nothing. Only rows marked **Built** or **Planned** are in the [API contract](api-contract.md). A **Not built** row is a call the frontend makes with no backend route; the app has no mock data, so the page shows "Not connected yet" (the `NOT_WIRED` list in the frontend's `src/services/http.js`).

| Status | Calls |
|---|---|
| Built | 106 |
| Planned (in the contract, with owner) | 2 |
| Not built (not in the contract; the page shows "Not connected yet") | 6 |
| **Total** | **114** |

Paths are relative to `/api`. `:id`-style parts are path parameters. Query strings are left out.

## What this means for each screen owner

- **Admin (Omar):** every call is built. Imports, issues and snapshots read what `npm run db:import` recorded (2026-12-05); faculty answers an empty list (no source file). Uploading an import or creating a snapshot from the browser answers `501 NOT_AVAILABLE`.
- **Coordinator (Abdelrahman):** every call is built except explanations (`POST /explanations`, waits for FastAPI), which shows "Not connected yet".
- **Advisor:** all six advisor calls are built and wired (read-only views over assigned students). Advisor assignment (coordinators and admins) is built and wired.
- **Student (Hamza):** sign-in by university ID, the academic record, dashboard, my courses and expected offerings are built and wired. There is no student password signup and no password reset (both dropped).
- **Shared pages (Hamza):** profile uses `GET /me` and `PATCH /me/onboarding`. Notifications and help have no backend yet; Hamza owns them (decided 2026-12-01).
- **Not in the app any more:** password reset pages and student signup (decided 2026-11-30 and 2026-12-01). An admin resets a staff password with `npm run user:reset-password`.

## Sign-in and account

| Call | Frontend module | Status | Notes |
|---|---|---|---|
| `POST /auth/login` | `auth.js` | Built |  |
| `POST /auth/logout` | `auth.js` | Built |  |
| `GET /me` | `auth.js` | Built |  |
| `POST /auth/student-login` | `auth.js` | Built | Students sign in with the university ID alone |
| `POST /auth/signup/advisor` | `auth.js` | Built | Advisor self-signup |
| `PATCH /me/onboarding` | `auth.js` | Built |  |
| `PATCH /me/password` | `auth.js` | Built |  |

## Shared pages (profile, notifications, help)

Screen owner: Hamza.

| Call | Frontend module | Status | Notes |
|---|---|---|---|
| `GET /help` | `shared/shared.js` | Not needed | Help content is bundled in the frontend (frontend #73); the page no longer calls this |
| `GET /notifications` | `shared/shared.js` | Built | Hamza's area, built by Omar 2026-12-05. Own rows only |
| `POST /notifications/:id/read` | `shared/shared.js` | Built | Idempotent; another user's row is a 404 |
| `POST /notifications/read-all` | `shared/shared.js` | Built |  |
| `POST /notifications/:id/dismiss` | `shared/shared.js` | Built | Hides the user's own row |
| `GET /profile` | `shared/shared.js` | Not needed | Overlaps `GET /me` and `PATCH /me/onboarding` (built). The profile page uses those; it no longer sends `phone` |
| `PATCH /profile` | `shared/shared.js` | Not needed | Overlaps `GET /me` and `PATCH /me/onboarding` (built). The profile page uses those; it no longer sends `phone` |

## Student

Screen owner: Hamza.

| Call | Frontend module | Status | Notes |
|---|---|---|---|
| `GET /student/academic-data` | `student/student.js` | Built |  |
| `GET /student/dashboard` | `student/student.js` | Built | Omar, 2026-11-29 |
| `GET /student/expected-offerings` | `student/student.js` | Built | Omar, 2026-11-29 |
| `GET /student/expected-offerings/:courseId` | `student/student.js` | Built | Omar, 2026-11-29 |
| `GET /student/my-courses` | `student/student.js` | Built | Omar, 2026-11-29 |

## Coordinator

Screen owner: Abdelrahman.

| Call | Frontend module | Status | Notes |
|---|---|---|---|
| `GET /coordinator/bylaw-reference` | `coordinator/rules.js` | Built | See [api-contract.md](api-contract.md#proposed-coordinator-reads). Merged before Backend B's review |
| `GET /coordinator/decision-history` | `coordinator/decisionHistory.js` | Built | Reads the `offering_decision.saved` audit rows (no new table). Merged before Backend B's review |
| `GET /coordinator/study-plan-baseline` | `coordinator/studyPlans.js` | Built | See [api-contract.md](api-contract.md#proposed-coordinator-reads). Merged before Backend B's review |
| `GET /coordinator/study-plan-baseline/:templateId` | `coordinator/studyPlans.js` | Built | See [api-contract.md](api-contract.md#proposed-coordinator-reads). Merged before Backend B's review |
| `GET /coordinator/terms` | `coordinator/terms.js` | Built | See [api-contract.md](api-contract.md#proposed-coordinator-reads). Merged before Backend B's review |
| `GET /courses/:courseId/rules` | `coordinator/rules.js` | Built | Omar, 2026-12-05 |
| `GET /data-gaps` | `coordinator/dataGaps.js` | Built |  |
| `GET /forecast-runs` | `coordinator/forecastRuns.js` | Built |  |
| `POST /forecast-runs` | `coordinator/forecastRuns.js` | Built |  |
| `GET /forecast-runs/:runId/courses` | `coordinator/forecastRuns.js` | Built |  |
| `GET /forecast-runs/:runId/courses/:courseId` | `coordinator/forecastRuns.js` | Built |  |
| `GET /offering-decisions` | `coordinator/offeringDecisions.js` | Built |  |
| `PUT /offering-decisions` | `coordinator/offeringDecisions.js` | Built |  |

## Explanations

Screen owner: Abdelrahman (screen), Omar (route).

| Call | Frontend module | Status | Notes |
|---|---|---|---|
| `POST /explanations` | `explanations.js` | Planned, Omar (blocked on FastAPI) |  |

## Advisor

Screen owner: Abdelrahman.

| Call | Frontend module | Status | Notes |
|---|---|---|---|
| `GET /advisor/dashboard` | `advisor/dashboard.js` | Built | Omar, 2026-11-29; only assigned students |
| `GET /advisor/offerings` | `advisor/offerings.js` | Built | Omar, 2026-11-29; only assigned students |
| `GET /advisor/offerings/:courseId` | `advisor/offerings.js` | Built | Omar, 2026-11-29; only assigned students |
| `GET /advisor/students` | `advisor/students.js` | Built | Omar, 2026-11-29; only assigned students |
| `GET /advisor/students/:studentId` | `advisor/students.js` | Built | Omar, 2026-11-29; only assigned students |
| `GET /advisor/students/:studentId/courses` | `advisor/students.js` | Built | Omar, 2026-11-29; only assigned students |

## Admin

Screen owner: Omar.

All 72 calls are built; see the admin rows in the [API contract](api-contract.md). Modules: `admin/audit.js`, `admin/bylaws.js`, `admin/courses.js`, `admin/creditLimits.js`, `admin/dashboard.js`, `admin/dataGaps.js`, `admin/gradeScales.js`, `admin/imports.js`, `admin/programs.js`, `admin/studyPlans.js`, `admin/terms.js`, `admin/universityData.js`, `admin/users.js`.

## Advisor assignment (coordinator and admin)

| Call | Frontend module | Status | Notes |
|---|---|---|---|
| `GET /advisor-assignments/advisors` | `shared/advisorAssignments.js` | Built |  |
| `GET /advisor-assignments/students` | `shared/advisorAssignments.js` | Built |  |
| `PUT /advisor-assignments` | `shared/advisorAssignments.js` | Built |  |
| `POST /advisor-assignments/unassign` | `shared/advisorAssignments.js` | Built |  |

## Keeping this file current

Rebuild it when a route is added or a page leaves the mocks. The lists come from the `http.get/post/put/patch/delete("...")` calls in the frontend's `src/services/api/` and the `apiRouter.*` routes in `src/routes/index.js`.

