# Backend B — Forecast engine integration

This implementation adds the Phase 1 baseline forecast flow to the existing API. It does not add a second application or change any shared SQL query, migration, seed, student service, or teammate-owned feature.

## Added / integrated files

- `src/services/forecastRulesEngine.utils.js` — deterministic Table 8 pair rules, prerequisite probabilities, term/GPA/credit helpers, credit-cap walk and course aggregation.
- `src/services/forecastRulesEngine.service.js` — reads the shared parameterized query files, assembles the per-student inputs, calculates the run and writes forecast rows inside one transaction.
- `src/controllers/forecastRun.controller.js` — request schemas and coordinator handlers.
- `src/utils/academic-calculations.js` — standalone best-grade-per-course helper mirroring the existing transcript logic, so `student.service.js` remains untouched.
- `scripts/test-forecast-utils.js` and `scripts/test-forecast-api.js` — offline rules and request-schema tests.
- `src/routes/index.js` — coordinator-only forecast endpoints are mounted into the existing router.
- `package.json` — forecast test commands.

## Endpoints

- `POST /api/forecast-runs` with only `{ "targetTermId": 12, "informationCutoffTermId": 9 }`.
- `GET /api/forecast-runs?termId=12`.
- `GET /api/forecast-runs/:runId/courses`.
- `GET /api/forecast-runs/:runId/courses/:courseId`.

The forecast writes one `offering_forecast` row per course in the target-term official sheets and `forecast_line` rows only for pairs that reach rules 1–6 or are unresolved. It never approves an offering. Decisions remain in the existing offering-decision workflow.

## Rule/data notes

- The target term and cutoff are validated by chronological term order, not term IDs.
- `createForecastRun` uses the agreed Table 8 rules (`evaluateForecastPair`, BRIEF §7): first match wins; rates only for the old bylaw with at least 30 prior attempts, otherwise `simple_count`; rules 0 and 7 store no line. `source_reference` is `phase1-baseline v1`.
- Ayman's **Empirical Historical-Rate Model v1** (`evaluateEmpiricalForecastPair`, with its unit tests) stays in `forecastRulesEngine.utils.js` as an experiment for later backtesting. Runs do not use it: it renumbers the rules, starts from an assumed 0.25 rate and gives each elective course its own probability, which the locked rules do not allow. Its service wiring (historical opportunity counts) is in commit 3aadba4 on `feature/forecast-engine`. See [`forecast-empirical-model.md`](forecast-empirical-model.md).
- (Empirical model only, not used by runs) Historical rates are based on reconstructed eligible student-term opportunities, not grade pass rates. Historical eligibility is calculated from the student's plan slots and prerequisite state strictly before each historical term; enrollment in that term is the observed registration outcome.
- Course rates are separated by term type and category: first attempt, repeat, and elective uptake. Sparse course-level history is smoothed toward a bylaw/term/category baseline with prior strength 10. If no global opportunity exists, the initial fallback prior is 0.25. These are initial heuristic parameters and must be tuned by historical backtesting.
- Known-ineligible students and students who already passed a course receive probability zero. Unknown prerequisite facts remain unresolved. Latest failed, withdrawn, incomplete/unresolved, or active attempts are considered repeat candidates even when the course is outside the student's normal study-year slot, provided prerequisites and target-term offering checks allow it.
- Elective-pool members receive individual empirical uptake probabilities while a separate pool credit reservation participates in the credit-cap walk. The individual elective candidates are excluded from the cap walk because the pool reservation represents the expected elective credits.
- The model uses the current stored student/template attributes to reconstruct past opportunities; historical changes in a student's track/template are not available in the schema. Offering patterns are inferred from historical enrollment, not an official historical schedule.
- The stored `offering_forecast.method` remains `rates` to satisfy the existing database constraint; `source_reference` is `empirical-historical-rates-v1`.
- The engine uses the highest grade per course for CGPA and unique passed courses for passed-credit totals. The credit-cap walk uses full credits in its candidate order, not `p × credits`.
- Class sizes are lecture 60, tutorial 30, computing lab 30, physics/circuits lab 15. Missing components remain null.

See [`forecast-empirical-model.md`](forecast-empirical-model.md) for the full formulas, custom rule numbers, assumptions, and limitations.

## Run tests

```bash
npm ci
npm run test:forecast-utils
npm run test:forecast-api
```

Database-backed verification must run against the team's migrated and seeded development/test database. This workspace had no usable database connection, and dependency installation could not complete here, so no claim is made that a real PostgreSQL forecast run has been executed in this environment.
