# Forecast I/O

What one baseline forecast run reads, what it writes, and what the coordinator dashboard shows. The opening decision is a later request, not a field of the run.

Sources: [database-design.md](database-design.md) §3 (`offering_forecast`, `offering_decision`, `forecast_line`), §17a, and [phase1-implementation-roadmap.md](phase1-implementation-roadmap.md) §4.2–§4.3 and §4.5.

Related: [api-contract.md](api-contract.md), [evidence-format.md](evidence-format.md).


## Locked decisions (2026-11-27, updated 2026-11-29 and 2026-12-01)

These team and doctor decisions replace older text in this document. Where a seed does not match them yet, the seed is the gap (Backend A), not the rule.

| Topic | Rule now |
|---|---|
| Pass/fail | The file has letters only, no percentages, so the pass test cannot run. `attempt_state` comes from the letter: `A+` to `D`, `P`, `TR` passed (TR credits count toward standing); `F` failed; `W`, `WP`, `WF` withdrawn (retake next term; WP confirmed withdrawn by the doctor 2026-12-07); `I` unresolved; blank in the latest term active, blank earlier unresolved |
| Repeated course | The highest grade counts in the CGPA (confirmed by the doctor). Repeat demand uses each course's past repeat rate from history, not 0 |
| Cohort and bylaw | Cohort year = the year of the student's earliest term in the file (spring < summer < fall). Cohort 2024 or earlier is `old_cs`; first term in Fall 2025 or later is `bylaw_2025` (the new bylaw starts in Fall 2025, Omar 2026-12-05; the 9 students whose first term is Spring 2025 are old bylaw and stay `old_cs`). The two bylaws are never added together |
| 2025 credit cap, CGPA 3.0 up to 3.3 | 21 credits after the first semester (no longer null). CGPA exactly 3.00 counts |
| Old bylaw caps | 19. After the first year (= the student's first 2 regular semesters), CGPA above 3.0 up to 21. CGPA below 2.0, 13 |
| Graduating student | Takes exactly the credits still needed, even above the cap or below CGPA 2.0, in fall and spring too. The old_cs fall/spring graduating `credit_limit` row has a null maximum; the engine uses the remaining credits. Summer 9 for graduating |
| Training and internship | Count toward the term cap in both bylaws (`counts_toward_registration_cap` true) |
| Old standing bands | Freshman 0-35, sophomore 36-70, junior 71-105, senior 106+ passed credits |
| Senior projects `CSCI 495` / `CSCI 496` | 99 passed credits (was 100; every Intensive sheet reaches Year 4 Fall with 99). No "or concurrent" |
| Internships `CSCI 490` / `COMM 401` | 67 passed credits (no senior standing) |
| Track and paths | Inferred from course history: only Media track courses (compulsory and electives) `media`, only Big Data track courses `big_data`, both `general`, none null (course lists in `features/db-student-roster.md`). `general` uses the 4 General templates, copies of the Big Data sheets (team decision 2026-11-28, data gap `old_general_track_big_data_copy`); only null still means no sheet demand |
| Same course, two codes | Table and sheet codes 201/102, 304/208, 404/305, PHYS 101/101C, ECEN 101/101C are one course, stored under the sheet code. Requisites point at the sheet code |
| Class sizes | Lecture 60 (75 on request), tutorial 30, computing lab 30, physics and circuits labs 15. No minimum to open. Stored in the `class_size` table (2026-12-05; seed 019, provisional until the doctor confirms; a per-course row overrides the default; `FORECAST_CLASS_SIZES` is the built-in fallback). Was: a table with per-component defaults and per-course overrides (2026-12-01) |
| Run completed | Every target course processed, all rows stored, the one transaction committed. Incomplete data is recorded in the four counts, not a failure. No run table (2026-12-01) |
| Planning term | Chosen by the coordinator; fallback: the newest run's target term (2026-12-01; storage not built) |
| Default cutoff | The latest term before the target with no `active` enrollments; the coordinator can override it (2026-12-01) |
| Summer position | A summer belongs to the study year whose spring it follows (Year 1 Spring -> Year 1 Summer). One shared `planningPosition` for the engine and the student plan service (2026-12-01; engine fix pending) |
## Whole system

A forecast run is a deterministic snapshot for one target term. Demand comes from the official study-plan sheets (`plan_template` / `plan_slot`), not from every course whose prerequisites a student happens to meet. The same inputs and the same ordered rules produce the same `offering_forecast` and `forecast_line` rows, aside from ids and timestamps. The run does not approve anything. A person records opening flags on `offering_decision` afterward.

Headcount is an unrounded sum of remaining `p` values. Implied section counts are `ceil` of that headcount divided by the team class size stored on the row. A prediction run (below, 2026-12-20) defines both differently: see "Prediction runs (core logic v5)". They are not official capacity. The formula does not read `course_component.max_students` (that column stays null).

`is_evaluation_replay` exists so a later hidden-semester replay (UC4) can mark a run. Phase 1 leaves it false. No phase in this design publishes an MAE. Accuracy waits on Nile registration history that has not arrived.

**Phase 2 has no forecast I/O contract.** Dynamic offering blocks, advising, and the plan workspace are not inputs and not outputs of this run. Do not add a block id, a plan-workspace body, or a second demand method to `POST /api/forecast-runs`. Column-level definitions for those tables are deferred (database-design §20).

## Phase 1 (this phase)

### Request

`POST /api/forecast-runs` is coordinator-only. The body is only the two term ids:

```json
{
  "targetTermId": 12,
  "informationCutoffTermId": 9
}
```

| JSON field | Column written | Rule |
|---|---|---|
| `targetTermId` | `offering_forecast.academic_term_id` | The term being planned. Must already exist |
| `informationCutoffTermId` | `offering_forecast.information_cutoff_term_id` | Last term whose grades the run may read. Reject the call when this term does not precede the target |

A spring run never reads the preceding fall’s grades. For a spring target the cutoff is the term before that fall. The service does not guess a cutoff.

The response includes `forecast_run_id` and a count of students who contributed no sheet demand because no plan template matches them (`plan_template_id` is null in `forecast_students.sql`): `track_id`, `english_path`, or `math_path` is null, or the combination has no template. That count is only in the response. Persisting it would be a schema change for Backend A. No template is guessed (Nile ask 2).

### What the engine reads

Backend B calls Backend A’s parameterised SQL. It does not edit those files.

The prerequisite query now supports `requisite_type = 'credits'`: `min_credits_passed` is an inclusive numeric minimum, with no standing band or upper bound. CSC 493 requires 87 completed credits (2025 Art. 36, p.28). Backend B must handle this type at the information cutoff; unknown totals or unsupported types remain unresolved. The grouping rule stays AND within a group / OR across groups. See [the database change and Backend B handoff](features/db-credit-requisite.md).

| Query | Used for |
|---|---|
| `forecast_students` | Who is in the run |
| `student_attempts_before_cutoff` | Attempts the cutoff allows. Input is `attempt_state`, not the file `status` |
| `template_slots_ordered` | Official sheet order for the cap walk |
| `course_requisites_grouped` | AND inside one group number, OR across groups |
| `credit_limits_for_bylaw` | Priority walk, including a null maximum |
| `course_components` | Which of lecture, tutorial, and lab exist, and `lab_kind` |
| `course_attempt_stats_before_cutoff` | Attempts and passes per old course. Rates need at least 30 prior attempts |
| `course_offering_history` | Term types that have attempts. Rule 1 fires only when this shows a pattern. With no history it never fires |
| `grade_scale_for_bylaw` | Letter and CGPA in application code. Not the pass test |

Requisite evaluation and `deriveAttemptState` are Node functions. `attempt_state` is what the ordered rules see; it comes from the letter mapping above, because the file has no percentages for the pass test. Details are in [evidence-format.md](evidence-format.md).

Rules 0–7 run in order. The first match wins. Rules 4 and 6 run only for the old bylaw when that course has at least 30 prior attempts. Otherwise the course’s `method` is `simple_count`. Any 2025 course is `simple_count`. An unknown repeat intention is unresolved. Lines are stored only for rules 1–6 and for unresolved pairs. Rules 0 and 7 (`p = 0`) are not stored.

### Ordered rules (report Table 8)

From the Phase 1 report, section 3.9.4. For one student, one course and one target term, the first matching rule decides.

| # | Situation | p |
|---|---|---|
| 0 | Elective slot whose course the student has not chosen yet | 0 for every course; once chosen, it is a normal row |
| 1 | Offering pattern known, and the course is not offered in the target term | 0, even if eligible. History showing the course also runs in the other term overrides a fall-only label. A course counts as offered every summer when it appears in every summer of the history |
| 2 | Course already passed | 0 if not eligible to repeat or no intention; 1 if eligible and the intention is known. Unknown intention: the course's past repeat rate under the old bylaw (at least 30 prior attempts, else `simple_count`); unresolved under the 2025 bylaw |
| 3 | A required prerequisite is failed (`F`) in the history and that attempt is not in progress | 0 |
| 4 | Student is in the course now (`attempt_state = active`) and the target term is the next term. Old bylaw only | The course's historical fail rate (retake demand). 1 is not also assigned |
| 5 | Student is eligible now, and the official sheet places the course in the target term | 1 |
| 6 | Course becomes available only if prerequisites now in progress are passed. Old bylaw only | Product of historical pass rates within an AND group; for OR groups, 1 − ∏(1 − group p) |
| 7 | Anything else, including an eligible course that is not on that term's sheet or its carry-over | 0, not part of the baseline |

- Carry-over (proposal by Claude, 2026-12-05, accepted by Omar; **needs Ayman's review**): besides this term's slot, a student's candidates include course slots of the same term type from the **previous** study year that the student failed or withdrew from and has not passed. They run through rules 1-6 like any slot course (rule 5 gives p = 1 when eligible). A course never attempted is not carried over (mostly a data gap), and neither are older years. Measured on Fall 2026 against the registrations in the extract (CS students, cutoff Summer 2026): forecast 1,535 vs 2,274 registered, weighted error 0.561 without it; 1,796 and 0.495 with it. Two wider variants were worse (0.511 with two years, 0.551 with all earlier years that were attempted). The registrations are the ground truth only for students on a plan, so this is not an accuracy claim.
- Behind-plan rate (proposal by Claude, 2026-12-05; **needs Ayman's review and Omar's decision**, it changes what rule 7 excludes): an eligible course on the student's sheet in an **earlier** study year, in **any** term type (round 2, 2026-12-05: students take such courses in the other term too), that the student **never attempted**, is a candidate with p = the past rate at which such students registered. The rate is per course: over past terms of the target's type up to the cutoff, among students enrolled in the previous regular term, owed pairs that registered / owed pairs, where a pair is owed only if the student met the course's requisites at that time; no rate (no demand) under 30 owed pairs. It is stored as rule 5 with reason `behind_plan_rate` and method `rates`. Behind-plan courses walk the credit cap after the sheet courses (the cap counts full credits, not p). Courses placed through elective or general-education pools have no slot course and get no rate. Replay of four past terms on a copy of the real data (weighted error over forecast courses, mean): 0.527 -> 0.518; bias -0.278 -> -0.252; every term improved (Fall 2026 0.496 -> 0.487, Spring 2026 0.738 -> 0.730). Small: most missing demand is elective/general-education pools and the 99-credit rule on CSCI 495. Track and paths were inferred from the whole history, so past-term replays are slightly optimistic; not an accuracy claim. Round 2 (any term type, rate conditioned on eligibility) was measured together with the ENGL102 path rule and WP as passed, not alone: replays tune mean 0.319 -> 0.281, held-out 0.443 -> 0.385 (see the backtest section once `forecast:backtest` is merged).
- Rule 3 fires only on a known failure. A withdrawal (`W`, `WP`, `WF`) is not a failure and an incomplete is unresolved, so neither fires it. There is no maximum number of attempts.
- Rule 6: a passed, finished prerequisite contributes 1; a failed one contributes 0 (rule 3 has already fired). Treating OR groups as independent is an assumption.
- Rates (old bylaw only): passes ÷ attempts for the same course code and bylaw, over attempts strictly before the information cutoff. Withdrawn and incomplete attempts count as attempts, not failures. Fewer than 30 attempts: no rate, `simple_count`, history marked thin. The 30 is a project choice, not a Nile rule.
- Under the 2025 bylaw no rate is computed, so rules 4 and 6 do not apply and p is 0 or 1, apart from an unresolved repeat.
- Worked example (report Table 10): student A, rule 5, p 1.00; student B, waiting on one prerequisite with pass rate 0.80, rule 6, p 0.80; student C, enrolled now in a course with fail rate 0.25, rule 4, p 0.25. Headcount 2.05, one lecture section. For the cap: two 3-credit candidates in sheet order under a maximum of 3; the first fits, the second gets p 0.

### What one run writes

One database transaction, using `insert_offering_forecast` and `insert_forecast_line`:

1. Pick a new `forecast_run_id` (uuid) and keep the cutoff from the body.
2. For each student and course, apply the ordered rules. Insert a `forecast_line` when the pair reached rules 1–6 or was left unresolved.
3. Walk that student’s official sheet in order against the matched `credit_limit` maximum. Set `trimmed_by_cap` when the course would exceed the maximum.
4. Sum the remaining `p` values into one `offering_forecast` row per course. Fill class sizes, implied sections, and the four incomplete counts.

Unique `(forecast_run_id, course_id)`. A later run inserts new rows. It does not update the old run. `created_at` on `offering_forecast` is the time of the run.

Three cases are not guessed (§17a):

| Case | Effect |
|---|---|
| Null maximum | Nothing is trimmed for that student and term. Counted in `null_cap_student_count` |
| Null `counts_toward_registration_cap` | The candidate is neither added to the running total nor dropped. Counted in `cap_flag_unknown_student_count` |
| Unresolved pair | Not a trim candidate and not part of the sum. Counted in `unresolved_pair_count` |

`upsert_term` is the data-access write for creating a term from a registration row. It is not a forecast output. The run does not invent a term.

The explanation service writes none of these tables.

### Dashboard output

`GET /api/forecast-runs/:runId/courses` feeds the demand table. Show null as "—", never as 0.

| Field | Source | What to show |
|---|---|---|
| Course | `course` | Code and title for that bylaw |
| Bylaw | `bylaw.code` | `old_cs` or `bylaw_2025`. Never add the two headcounts together |
| `method` | `offering_forecast.method` | `rates` or `simple_count` |
| Headcount | `predicted_headcount` | Unrounded sum of remaining `p`, two decimal places (`numeric(10,2)`). On a prediction run: the expected seats defined in "Prediction runs (core logic v5)" |
| Implied lecture / tutorial / lab | `implied_*_sections` | Integer, or "—" when null. Old courses have no `course_component` rows, so all three are null and the headcount still shows |
| Incomplete | `is_incomplete` plus the four counts | Badge when `is_incomplete` is true, with every count that is greater than 0 |
| Decision status | `offering_decision` for that course and term | Separate from the forecast row. Empty until a coordinator saves flags |

`is_incomplete` is generated and stored. It is true when any of these four is greater than 0:

| Count | Who it counts |
|---|---|
| `unresolved_pair_count` | Students whose `p` for this course is unresolved |
| `null_cap_student_count` | Students on this course whose matched maximum is null. The 2025 CGPA 3.0-3.3 band is 21 (locked), so this counts only rows a seed still leaves null |
| `first_year_undefined_student_count` | Old-bylaw students whose first-year status cannot be read from the file (the 21-credit rule applies after the first year = the first 2 regular semesters) |
| `cap_flag_unknown_student_count` | Students whose cap trim met a course with a null `counts_toward_registration_cap` |

Class sizes stored on the row, from the `class_size` table (config, not the bylaw): lecture 60, tutorial 30, `physics_circuits` lab 15, `computing` lab 30. A missing component stores null for that class size. Implied sections are `ceil(predicted_headcount ÷ class size)`, and null when the class size is null.

Fixture check (report Table 10 shape): `1.00 + 0.80 + 0.25 = 2.05` headcount, which implies 1 lecture section. Tests compare a second run with the first. Ids and timestamps may differ. The other columns may not.

Course detail uses the aggregate in [evidence-format.md](evidence-format.md). It does not list student ids.

### Decision is a separate PUT

`PUT /api/offering-decisions` writes `offering_decision`. It is not returned as part of the forecast calculation, and the forecast service does not insert it.

| Written by the server | Rule |
|---|---|
| `lecture_open`, `tutorial_open`, `lab_open` | Yes/no per component. Null until decided. Null for a component the course does not have. Old courses have no component rows yet, so all three flags stay available |
| `offering_forecast_id` | Optional. The forecast the coordinator looked at |
| `decision_notes` | Optional reason when the opening differs from the implied counts. The form requires notes in that case |
| `approved_by_user_id`, `approved_by_name`, `approved_at` | Taken from the session when any flag is set. The browser cannot send the approver |

The table stores three yes/no flags. It does not store section counts, and the coordinator does not type a count in place of the formula. The account must have the `coordinator` role. The service checks that. A check constraint cannot.

### Synthetic data, no MAE, 2025 sheet demand

| Fact | What Phase 1 does |
|---|---|
| Demo students | Synthetic ids `SYN-0001…` in `db/fixtures/test/`. Loaded only into a database whose name ends in `_test` or `_dev`. Never by `db:seed` |
| Banner | When the API is serving that synthetic set, the dashboard shows `SyntheticDataBanner`. Forecast numbers are arithmetic on fixtures, not institutional results |
| MAE | Not computed and not displayed. The Table 11 evaluation row is blocked on Nile ask 1. `is_evaluation_replay` stays false |
| 2025 sheet demand | Seed 015 now provides four track templates and 180 slots for the printed english_1/calculus_1 path, including summer training. Two compulsory positions per track and unprinted entry paths remain unresolved; never guess those mappings (see features/db-seed-reference-data.md). 2025 courses still use `simple_count` if a run reaches them. Their headcount is never added to an old-bylaw headcount |
| Other nulls that stay null | `max_attempts` (no limit), `min_students_to_open` (no minimum), `course_equivalence` (empty: the bylaws are never mapped). Old senior minimum (106), the old first-semester rule and training/internship counting toward the cap are now decided (see Locked decisions) |

### Prediction runs (core logic v5, 2026-12-20; proposed, Ayman to review, Omar to confirm)

**When.** A run is a prediction run when its target is the term right after the newest registrations (the next regular term after the last regular term with registrations, or the summer after a spring) and the history has at least 2 same-season terms with 20 or more students. Other runs keep the rules-and-learned mix. The label is `prediction v5; seed <seed>, <draws> draws`, plus `; without students missing a prerequisite` when the coordinator switched that source off.

**Population.** Active old-bylaw CS students enrolled in that last regular term, plus new starters the coordinator enters for the target term (default 0).

**Simulation.** One draw is one possible target term, 1,000 draws with a fixed seed (same inputs, same numbers). In each draw:
1. Each in-progress course (registered after the cutoff, grade not read) is drawn passed or not, from the course's past pass rate adjusted by the student's CGPA.
2. Each student continues (registers at all) with the past rate of their CGPA band and standing.
3. Each candidate course is taken with its past rate (same season, newer years weigh more, smoothed toward the course's rate in the other season and then toward all courses), per kind: on plan, behind, ahead, retake, grade improvement, prerequisite not met, prerequisite withdrawn with WP. Rates are scaled by a level check on the last known term (capped at 0.99).
4. The credit cap is walked in sheet order (graduating allowance kept). Students do register above it (council exceptions, or a course swapped after a withdrawal: 12% of registrants on the tuning terms), so a student whose chosen courses exceed the cap gets, per cap value (13, 19, 21), a few credits above it drawn from what students who filled that cap registered in past terms; the courses that only fit because of it are the source `above_cap_exceptions`. The coordinator can leave it out (`includeAboveCapExceptions`, default true; the run label says when it is off). The cap itself stays the rule. Open elective and general-education boxes are filled and split over member courses by past picks.
5. Registrations outside the plan are added per course from their past rate per continuing student; new starters add the count times what the last starters of that season took.

**Headcount (`predicted_headcount`).** The mean seats of a course over the draws:

    headcount(c) = (1 / D) * sum over draws d of seats(c, d)
                 = sum over students s of P(s takes c) + off-plan seats(c) + new-starter seats(c)

where `P(s takes c)` is the share of draws in which student s takes c *after* the pass/fail draw and the credit cap. So it is still a sum of per-student probabilities, but they are the simulation's probabilities, not the Table 8 `p` of the stored `forecast_line` rows (those stay stored as evidence and no longer add up to the headcount). It is the mean, not the median. `demand_by_source` splits this mean by source and adds up to it.

**Range and sections.** The draws carry the grade and choice randomness only, so each course's draws are widened by this method's own errors on the last two known terms, by size group. `headcount_p70` and `headcount_p80` are the 70th and 80th percentiles of the widened draws (never below the mean); `headcount_low` and `headcount_high` are the 10th and 90th percentiles (never above / below the mean). **Implied sections are `ceil(<sizing level> / class size)`**, per component. The level is chosen for the run (`sizingLevel` on `POST /api/forecast-runs`: `mean`, `p70` or `p80`; **default `p70`**, Omar 2026-12-21, replacing P80 of 2026-12-20), stored on each row as `sizing_level` and in the label (`; sections sized on P70`). Reason (backtest through the production path, chosen on Fall 2024 to Fall 2025, checked on Spring and Fall 2026): on the judged terms P70 opened 18 fewer lecture sections than P80 (32 against 50 too many), was exact in 61% of courses against 50%, and left 10 more students without a seat (none more if a 60-seat section may stretch to 75); the mean ran short in twice as many courses. The reads return `sized_on`, `sizing_level` and `sections_by_level` (lecture, tutorial and lab sections at each level) per course, and lecture-section totals per level per run; prediction rows stored before this have no `sizing_level` and are read as P80 (no P70). The coordinator still decides what opens; there is no minimum to open.

**No look-ahead.** A forecast reads nothing from its target term: `scripts/test-forecast-runs.js` deletes the target term and every later term and requires identical numbers, and `npm run forecast:v5-backtest -- --leak-check` does the same on the real data (passed in all 7 terms, 2026-12-20).

### Backtest (2026-12-05)

`npm run forecast:backtest` replays past terms through the engine and scores each run against the registrations the extract already holds for that term (weighted error over the forecast courses, over all registrations, and bias). It needs a disposable copy of the real data in a database whose name ends in `_backtest` (`BACKTEST_DATABASE_URL`), and it deletes the runs it stores. Terms are split into tune terms (2024-fall, 2025-spring, 2025-fall) and held-out terms (2026-spring, 2026-fall): tune a change on the first group, then report both means. Track and paths are inferred from the whole history, so replays are slightly optimistic. They are regression measures, not accuracy claims, and `is_evaluation_replay` stays false for real runs.

Result on 2026-12-05, mean weighted error. Main with #87 and #88: tune 0.319, held-out 0.443. After the ENGL102 path rule, WP as passed, behind-plan demand in any term type and requisite-conditioned behind-plan rates: tune 0.281, held-out 0.385. The held-out terms stay worse because the 2023 cohort reaches track electives and Senior Project there for the first time, with no history.
