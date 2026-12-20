# Appendix F: Test Cases

This appendix gives the test cases of the end-to-end scenario and a selection of the automated security and validation cases. The scenario was run on 5 December 2026 on a copy of the real database, after the registration extract had been loaded through the import pipeline, with the final code. It has 25 steps: 24 checks and one measurement of the forecast against the registrations. {tbl:e2e} lists them with the scenario, the input, the expected output, the actual output and the status. The summary of all automated suites, 334 tests, is in {tbl:suites} in Chapter 5.

Table: {tbl:e2e} End-to-end scenario on a copy of the real data

| ID | Scenario | Input | Expected output | Actual output | Status |
|---|---|---|---|---|---|
| TC-01 | Staff sign in | Username and password of an administrator, a coordinator and an advisor | HTTP 200 and a session cookie for each | Three cookies issued | Pass |
| TC-02 | Student sign-in by university ID | The ID of a cohort-2023 Computer Science student | HTTP 200 and a session cookie | Cookie issued | Pass |
| TC-03 | Term list | GET /coordinator/terms | Fall 2026 and Summer 2026 are present | Both present | Pass |
| TC-04 | Set the planning term | PUT /coordinator/planning-term with Fall 2026 | planning_term_id is Fall 2026 | As expected | Pass |
| TC-05 | Default cutoff | GET /coordinator/terms after TC-04 | The default cutoff is a finalised term before the planning term | Summer 2026, which is finalised | Pass |
| TC-06 | Run a forecast | POST /forecast-runs, target Fall 2026, cutoff Summer 2026 | HTTP 201 and status completed | Completed in 1,165 ms with 50 courses and 78 students without a sheet | Pass |
| TC-07 | Read the course rows | GET /forecast-runs/:id/courses | HTTP 200 with rows | Total headcount 1,789.8 | Pass |
| TC-08 | Compare with the registrations | The registrations of Fall 2026 for active CS students | Reported, not pass or fail | Forecast 1,790, registered 2,274, weighted error 0.496 (first engine, 2026-12-05) | Measured |
| TC-08a | Replay past terms through the code a real run uses | Copy of the real data, five terms Fall 2024 to Fall 2026, 1,000 draws | Reported against four targets | Judged terms: weighted error 0.296 and 0.264 (last year 0.841, 0.740), sections within one 96.1%, P80 coverage 0.780, bias -11.4% and -9.9% | Measured: 3 of 4 targets, bias not met |
| TC-09 | Save an opening decision | PUT /offering-decisions for CSCI 311 with open flags | HTTP 200 and the saved decision | Saved | Pass |
| TC-10 | Decision history | GET /coordinator/decision-history | At least one record | Present | Pass |
| TC-11 | Course rules | GET /courses/:id/rules | HTTP 200 with requisite groups | HTTP 200 | Pass |
| TC-12 | Student dashboard | GET /student/dashboard | HTTP 200 | HTTP 200 | Pass |
| TC-13 | Student remaining courses | GET /student/my-courses | HTTP 200 with the plan courses | HTTP 200, 10 items | Pass |
| TC-14 | Student expected offerings | GET /student/expected-offerings | HTTP 200 | HTTP 200 | Pass |
| TC-15 | Assign a student to an advisor | PUT /advisor-assignments | HTTP 200 | HTTP 200 | Pass |
| TC-16 | Advisor dashboard and list | GET /advisor/dashboard and /advisor/students | HTTP 200 and one assigned student | HTTP 200 and one student | Pass |
| TC-17 | Advisor opens the student overview | GET /advisor/students/:id | HTTP 200 and status active | As expected | Pass |
| TC-18 | Coordinator notifications | GET /notifications | Types forecast_ready and offering_decision | Both present | Pass |
| TC-19 | Advisor and student notifications | GET /notifications as each | At least one assignment notice each | Present for both | Pass |
| TC-20 | Recorded imports and snapshot | GET /admin/imports/summary and /admin/university-data/summary | At least two batches and a current snapshot | 2 batches, snapshot registration-v1 | Pass |
| TC-21 | Mark a student graduated | PATCH /admin/students/:id/status with an evidence reference | HTTP 200 and status graduated | As expected | Pass |
| TC-22 | The student's session ends | GET /me with the old cookie | HTTP 401 | HTTP 401 | Pass |
| TC-23 | Sign-in is blocked | POST /auth/student-login | HTTP 403 with STUDENT_STATUS_RESTRICTED | As expected | Pass |
| TC-24 | Advisor sees history only | GET /advisor/students/:id/courses | HTTP 403 with HISTORICAL_RECORDS_ONLY | As expected | Pass |
| TC-25 | Reproducibility | A second run with the same terms | Every course headcount identical | Identical | Pass |

{tbl:security} lists representative automated cases for security and validation. Each is part of the 107 API tests and runs on every pull request.

Table: {tbl:security} Selected automated security and validation cases

| ID | Scenario | Input | Expected output | Test file | Status |
|---|---|---|---|---|---|
| TC-S01 | A student calls a coordinator route | PUT /offering-decisions as a student, and with no session | HTTP 403 and HTTP 401 | test-offering-decisions.js | Pass |
| TC-S02 | The browser sends an approver or section counts | A body with approver or section counts | HTTP 400, nothing stored | test-offering-decisions.js | Pass |
| TC-S03 | The browser sends an unexpected key | GET /notifications?userId=1 | HTTP 400 | test-notifications.js | Pass |
| TC-S04 | A user reads another user's notification | POST /notifications/:id/read for another user's id | HTTP 404 | test-notifications.js | Pass |
| TC-S05 | A graduated student signs in | POST /auth/student-login after the status change | HTTP 403 STUDENT_STATUS_RESTRICTED; reactivation restores access | test-student-status.js | Pass |
| TC-S06 | An advisor opens a non-active student's courses | GET /advisor/students/:id/courses | HTTP 403 HISTORICAL_RECORDS_ONLY | test-student-status.js | Pass |
