# Empirical Historical-Rate Forecast Model v1

## Status

Experimental, not used by forecast runs (2026-11-29). Runs use the agreed Table 8 rules (`evaluateForecastPair`, BRIEF §7). This model (`evaluateEmpiricalForecastPair`, by Ayman) is kept with its unit tests so the team can backtest it later; its full service wiring is in commit 3aadba4. Adopting it would need a team decision, because it renumbers the rules, assumes a 0.25 starting rate and gives each elective course its own probability.

## Eligibility first

A probability is assigned only after prerequisite eligibility is evaluated using information available by the cutoff. Known-ineligible students receive `p = 0`. Unknown prerequisite facts are recorded as unresolved (`p = NULL`) rather than guessed. A course already passed is not forecast as a new registration.

Failed, withdrawn, incomplete/unresolved, and active course attempts are also considered as repeat candidates even if that course is not on the student's normal study-year plan slot. They are considered only if the course's prerequisite requirements are satisfied and its historical offering pattern does not rule out the target term type.

## Historical opportunity denominator

For every historical term at or before the information cutoff, the model reconstructs each student's plan slots using only attempts strictly before that term. An eligible opportunity is counted when:

1. The course appears in the student's required plan slot or an unfinished elective pool (or is a non-passed repeat candidate).
2. The student has not already passed the course.
3. The course prerequisites are satisfied based on the transcript before that historical term.

A registration is counted when that student has an enrollment record for the course in that historical term. Course-level rates are separated by target term type and category (`first_time`, `repeat`, `elective`). A bylaw-and-term-and-category global rate supplies a prior for sparse course history.

## Smoothing

The course rate is smoothed toward the global rate with prior strength 10:

`p = (course_registrations + 10 * global_prior) / (course_opportunities + 10)`

The global prior is itself smoothed toward a conservative fallback of `0.25`:

`global_prior = (global_registrations + 10 * 0.25) / (global_opportunities + 10)`

When no global opportunity exists, the fallback prior is `0.25`. These constants are initial modelling choices, not learned/validated parameters; they should be tuned only using historical backtesting. The `0.25` fallback avoids forcing probabilities to 0 or 1 when evidence is absent, but it can over- or under-estimate specific courses.

## Rule numbers emitted by this model

- Rule 1: ineligible, already passed, or course not offered in the target term (`p = 0`).
- Rule 1: eligible repeat after failed/withdrawn/incomplete attempt; historical repeat-registration rate.
- Rule 2: eligible first attempt in a required plan slot; historical first-attempt registration rate.
- Rule 3: eligible active/in-progress course follow-up; historical repeat/follow-up rate.
- Rule 4: elective pool member; historical elective uptake rate.
- Rule 5: other eligible course fallback.
- Rule 6: sparse course-specific history; smoothed probability backed by the bylaw/term/category prior.
- Rule 7: prerequisite facts unresolved; `p = NULL`.

## Headcount and sections

For each course, predicted headcount is the sum of student-level probabilities after the existing student credit-cap pass. Implied lecture/tutorial/lab sections are calculated with the existing class-size rules. Elective-pool credit reservation remains separate from individual elective-member probabilities to avoid counting every elective option against the student's credit cap.

## Important limitations

- This is a heuristic empirical model, not a validated prediction model yet.
- Historical eligibility is reconstructed from the currently stored student/template attributes and the historical transcript; historical changes to a student's track/template are not available in the schema.
- Course availability is inferred from historical enrollment patterns, not an official historical offering schedule. If a course has no history, the model cannot prove it is offered in a term.
- The model has not been end-to-end tested against your live PostgreSQL database in this environment. Run it on a copy/test database and backtest past terms before using the headcounts for decisions.
- The persisted `offering_forecast.method` remains `rates` to satisfy the existing database check constraint. `source_reference` is set to `empirical-historical-rates-v1` so this model version is identifiable.

## Verification performed for this archive

- `node --check` passed for all JavaScript files under `src/` and `scripts/`.
- `npm run test:forecast-utils`: 21/21 tests passed, including the new empirical-rule tests.
- `npm run test:forecast-api` could not be completed in the packaging environment because dependencies were not fully installable before the package-install timeout (`zod` was missing from the partial install).
- A live PostgreSQL forecast run/backtest was not available in this packaging environment. The project must be tested against a migrated test database before relying on the new headcounts.
