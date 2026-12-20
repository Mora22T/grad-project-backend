# ACOPS forecast — core logic (proposal, v5, 2026-12-20)

**Status: proposal. Not approved by the team or the supervisor.** Where this doc conflicts with a locked team rule, the locked rule wins:
- CS-only scope
- senior project: 99 credits or concurrent for old-bylaw students
- WP = withdrawn (doctor's ruling, 2026-12-07)
- old-bylaw load limits as already locked
- no minimum to open a section; the coordinator decides
- a second run reproduces every column

## 1. Target and scope
- **Output:** forecast seats for each course offered in Spring 2027 (and later terms). From the seats come the lecture, lab and tutorial sections, at a fixed capacity for each section type.
- **Who is modelled per student:** only CS students enrolled in Fall 2026. The model does not take "program" as an input.
- **Other demand:** AI/BMD students and other schools' students in service courses (PHYS, MATH, ENGL, general education) enter as an aggregate input stream (§8). They are not modelled per student.

## 2. Success targets (proposed; need team and supervisor sign-off)
Measured by the rolling backtest (§10) on every registered course. They are judged on the 2 held-out terms, and the tuning terms are reported (see the scoring rules below):
1. Seat WAPE at least 40% lower than the "same season last year" baseline.
2. Section count within ±1 for at least 90% of course-terms. Scored on the P80 sections, which are the ones the coordinator opens. Middle-estimate sections are also reported.
3. Calibration: actual demand ≤ P80 in 75–85% of course-terms. This is a one-sided check.
4. Bias between −10% and +10%. Bias is the sum of (predicted − actual), divided by actual. It is measured on the modelled CS population plus only the streams that were actually supplied. A stream left at its default of 0 is excluded from both predicted and actual, and reported separately.
5. A change is adopted only if it improves the result in most terms, not just on average.

**Scoring rules (confirmed by the project lead, Omar, 2026-12-20; fixed before the re-score):**

| Target | Scored on | Judged |
|---|---|---|
| 1. WAPE | v5 script, all registrations | Pooled, and better than baseline in every term |
| 2. Sections ±1 | v5 script, all registrations | Per term: at least 90% in each term |
| 3. P80 coverage | v5 script, all registrations | Pooled 75–85%, and no term under 65% |
| 4. Bias | Modelled students only (enrolled the term before) | Per term: within ±10% in each term |

- **Tuning terms (reported, not judged):** Fall 2024, Spring 2025, Fall 2025. **Judged terms:** Spring 2026, Fall 2026. Terms that use the fallback engine (Fall 2023, Spring 2024) are reported separately.
- The two tables (all registrations vs modelled students) are labelled and never swapped.
- For target 1, both conditions apply: the pooled 40% gain, and better than baseline in every term.
- **Judged on the 2 held-out terms** (Spring 2026, Fall 2026), so "every term" means both. The 3 tuning terms are reported separately, and rule 5 applies there (2 of 3).
- **Intake:** targets 1–3 are reported both "as run" (intake 0) and "intake supplied", and judged on "supplied", consistent with target 4. Supplied means the real counts, which flatters the model slightly, because a real input is an estimate. The held-out terms have no new starters in the data, so the two versions are identical there.
- **Status on the judged terms (held-out Spring 2026 and Fall 2026): 3 of 4 targets met, official re-score #3 through the production path (2026-12-20; table under "Re-score #3").** Targets 1, 2 and 3 are met; target 4 (bias) is not (Spring 2026 -11.4%, Fall 2026 -9.9%, pooled -10.7%). History: 2 of 4 in re-score #1 and 3 of 4 in #2, both from the older backtest mode, now superseded. On the 3 tuning terms, Fall 2024 fails targets 1–3 in the older mode; that is reported, not judged.

## 3. Data facts (ActiveStudentsAllProg_Anonymized.xlsx)
- **Size and span:** 70,357 rows; 1,005 students; Fall 2016 – Fall 2026. 901 students are enrolled in Fall 2026 (all programs).
- **Fall 2026 has no grades** because it is in progress. Outcomes of in-progress courses must therefore be modelled.
- **No starters from Fall 2025 onward.** The 2025-bylaw intake is absent from the file.
- **The file is a subset.** Section sizes in it are not real capacities, so capacity is an input.
- **Labs and tutorials:** their enrolment equals lecture enrolment, and they are nested under lectures (lecture 01 → labs 01A and 01B).
- **277 raw course IDs.** The alias table handles variants, cross-lists, "i" versions and TR.
- **Grades are informative.** 82% of students retake after an F; about 1% after an A.
- **WP anomaly (flag only):** WP is withdrawn by the doctor's ruling, but only about 1% retake after a WP.
- **About 7% of enrolments break the listed prerequisites.**
- **Some courses run only in certain seasons.**
- **Survivorship bias:** the file excludes graduates and dismissed students. Do not train on aggregate historical counts, and report recent terms separately.

## 4. Pipeline
0. **Catalog**
   - canonical IDs and aliases, credits, components (lecture/tutorial/lab), offering seasons, bylaw version, old↔new equivalences
   - prerequisite graph: AND/OR, concurrent, standing, credit thresholds
1. **Student snapshot at the cutoff**
   - bylaw, track (General sheet if none), passed and in-progress courses, credits, CGPA, term index, standing
2. **Monte Carlo over in-progress outcomes** (§9)
   - each draw sets each student's pass/fail per in-progress course (method in §9)
   - each draw then updates credits and CGPA
   - **graduation:** if a student's remaining required credits reach 0 in the draw, the student has graduated and is removed from that draw
   - each draw then applies that student's bylaw eligibility rules
3. **Continuation, then choice**
   - **Continuation:** this file cannot measure dropping out. Graduates and dismissed students are excluded (§3), so the learned rate is only "continues vs takes a leave", and it will be close to 1. It is learned as exactly that: of the students enrolled in term t who had not graduated, the share registered in t+1. Inputs: CGPA band (CGPA < 2.0 stands in for warning or dismissal risk, because the file holds no warning or dismissal data) and standing.
   - Real drop-outs and dismissals are an aggregate input from the registrar (§8). The default is 0, flagged on the run page.
   - **Choice:** P(take | continues, eligible). Inputs: plan lag, retake, season, track, CGPA band, graduating flag, and prerequisite status (§5).
   - The choice model is trained only on students who continued, so leaving is not counted twice.
   - Start with smoothed empirical rates. Switch to logistic regression or gradient boosting only if the backtest shows a gain.
   - **Credit cap:** the bylaw cap (CGPA bands, the first-year cap, the graduating allowance), applied exactly as locked. When a draw's chosen courses exceed the cap, courses are dropped in the order of the locked cap walk (sheet order). A different order, such as dropping the lowest chance first, is adopted only if the backtest shows a gain.
4. **Electives and general education** (§6)
5. **Add the aggregate streams** (§8)
6. **Seats → sections**
   - lectures = ceil(P80 / lecture cap)
   - labs = max(ceil(P80 / lab cap), lectures); tutorials the same way
   - no minimum to open; the overflow is shown and the coordinator decides
7. **Explanation for each course, by source**
   - on-plan / behind / retake / outside prerequisites / new intake / each aggregate stream

## 5. Soft prerequisites
- **Meets the bylaw:** the normal learned chance.
- **Does not meet it:** a small learned chance (historically about 7% of enrolments). This demand is shown as a separate source, "outside prerequisites", which the coordinator can switch off.
- The bylaw still decides who counts as normal demand. The learned chance only measures exceptions.

## 6. Electives and general education
1. **Box demand comes from the choice model, not the sheet.** The team measured that the sheet position alone puts the box total off by 78–131%, because students fill pool boxes off-plan. For each student with an unfilled box, the model gives P(fills the box this term | box still open, plan lag for that box, season, credits remaining, graduating flag). The box total is the sum over students and draws.
2. **Split across courses:** each course gets the box total × its recent share of that box in the same season. The share has a range.
3. **Scoring:** judged on the box total. The per-course split is shown as a guide.
4. **Other schools:** general-education courses also take students from other schools. That demand comes in through §8.

## 7. Special student cases
- **No track yet:** use the General sheet until the student chooses.
- **Offering list, all terms:** the coordinator's list comes first. If it is missing for a regular term, use past same-season history. If it is missing for summer, use past-summer history. Either fallback is flagged on the run page.
- **Summer:** apply the bylaw summer caps.
- **2025-bylaw starters:** intake count × the 2025 first-term plan. From year 2 on, run them through the same per-student engine.

## 8. Aggregate input streams
For every stream, missing data defaults to 0 and is flagged on the run page. Each stream is scored after the term against actual registrations.

| Stream | Source | Owner | Default if missing |
|---|---|---|---|
| New intake (2025 bylaw) | Admissions | TBD | 0, flagged |
| Transfers in | Registrar | TBD | 0, flagged |
| Returning from leave | Registrar | TBD | 0, flagged |
| AI/BMD/other schools in service courses | Registrar / departments | TBD | 0, flagged |
| Drop-outs / dismissals (subtracted) | Registrar | TBD | 0, flagged |

## 9. Repeatability and the range method
- **Repeatability:** a fixed random seed is stored with each run. The maths uses no clock and no random IDs, so the same input gives the same output.
- **Monte Carlo parameters:**
  - 1,000 draws (the default, stored with the run). The P80 should change by less than 1 seat between 1,000 and 2,000 draws; check this once in the backtest.
  - Pass probability per in-progress course: logit(p) = logit(the course's historical pass rate) + β × (student CGPA − the course's mean CGPA). β is fitted on past terms.
  - Time: 30 seconds per run is a monitored target, not a hard limit in code (a hard limit would fail Spring 2027 runs at 23–26 s). Phase times are logged per run. The engine is in Node. Keep per-course tallies in memory across draws, with no database writes per draw.
- **Cutoff (defined to avoid two readings):** in this doc, the cutoff is the last term whose registrations are known. Its grades are hidden. For Spring 2027, the cutoff is Fall 2026. Note that the team engine uses "cutoff" to mean the last term with grades, which would be Summer 2026.
- **Training settings, frozen before the backtest:**
  - At each cutoff, train on every main-term transition (t → t+1) whose target term t+1 is at or before the cutoff. Use transitions from Fall 2022 onward only; earlier terms have too few students.
  - The cutoff term's own grades stay hidden.
  - Summer runs train on summer transitions only (past summers). If there are too few, use past-summer rates and flag the run.
  - Pass base rate: if a course has fewer than 30 past graded attempts (or is new), use the department-wide pass rate for that course level (100/200/300/400) instead.
  - Smoothing: the rate for each course × plan-lag cell is shrunk toward the course-level rate with strength k = 5 (equivalent to 5 pseudo-students).
  - These settings change only by a recorded decision, never during scoring.
- **The range has two parts:**
  1. Monte Carlo spread (uncertainty in in-progress outcomes);
  2. choice-model error. Monte Carlo alone understates the range. Widen it using the backtest residual quantiles for each course group.
- **P80:** the 80th percentile of the combined distribution. Its coverage is checked in the backtest against target 3.

## 10. Evidence plan
1. Full rolling backtest:
   - all registered courses
   - the cutoff term's grades hidden
   - judged on the held-out terms; the tuning and fallback terms are reported
2. Prototype v2 and the team engine scored side by side on the same courses and terms.
3. A dated results table in this doc.

### Judged result: held-out terms (intake 0, no offering list; "as run" = "supplied" here)
| Target | Spring 2026 | Fall 2026 | Met? |
|---|---|---|---|
| 1. Error, gain over baseline | 0.316 vs 0.841 (62%) | 0.291 vs 0.740 (61%) | Yes |
| 2. P80 sections within ±1 | 96.0% | 96.1% | Yes |
| 3. P80 coverage | 0.714 | 0.760 | No (about 0.74 pooled) |
| 4. Bias, modelled students | −14.0% | −9.4% | No (Spring 2026 outside ±10%) |

- These are the team's numbers from before the rules were fixed; the official re-score must confirm them.
- **Scope limit:** the held-out terms contain no cohort the model never saw. The backtest therefore says nothing about how forecasts behave when a new cohort arrives.

### In-sample results, 2026-12-20 (v5 in the team engine; reported by the team; not used for judging)
**Superseded (2026-12-20).** This section is the earlier 7-term, in-sample measurement. It mixes two methods (Fall 2023 and Spring 2024 are not prediction runs in a real run) and came from a backtest mode that did not use the code real runs use. Do not quote it: use "Re-score #3, production path" below. The figures stay here as history only.
The headline table comes from the v5 backtest script, scored on all registrations. It uses only what a real run has: intake 0, no offering list, all courses, Fall 2023 – Fall 2026. An automated check deletes the target term and every later term and confirms the numbers are identical; it passed in all 7 terms. **No summer term was backtested**, although v5 also runs for summer targets.

| Target | v5 result (7 terms, in-sample) | Under the old pooled reading (superseded) |
|---|---|---|
| 1. WAPE at least 40% below baseline | 0.399 vs 0.684 (42% lower) | Yes, narrowly |
| 2. P80 lecture sections within ±1 | 94.3% | Yes |
| 3. Actual ≤ P80 in 75–85% | 0.640, with the §9 widening already applied (last 2 terms' errors, grouped by course size) | **No** |
| 4. Bias within ±10% (as defined in §2: modelled population; streams at 0 excluded) | −9.5% pooled on students enrolled the term before. Per term: −4.4, −1.2, −15.9, −9.7, −12.1, −14.0, −9.4%. That is 3 of 7 terms outside ±10%, and every term is negative. On all registrations it is −23.6%, because the new-student stream is at 0 | Pooled: yes, narrowly. Per term: no |

Per term, from the older backtest script, scored only on students enrolled the term before, with the same courses and students for both engines:

| Term | Current engine | v5 |
|---|---|---|
| Fall 2023 | 0.529 | not used (too little history) |
| Spring 2024 | 0.541 | not used (too little history) |
| Fall 2024 | 0.431 | 0.307 |
| Spring 2025 | 0.470 | 0.258 |
| Fall 2025 | 0.381 | 0.318 |
| Spring 2026 | 0.499 | 0.315 |
| Fall 2026 | 0.456 | 0.291 |
| All 7 terms | 0.465 | 0.353 |

- v5 beats the current engine in all 5 terms where it applies, which meets the §2 rule 5.
- Without an intake input, Fall 2023 and Fall 2024 (which had new cohorts) score 0.728 and 0.531 on all registrations, no better than last year's numbers. The intake input matters.
- An offering list built from last year's same season was worse than no list (0.303 vs 0.287), so runs use no list. That comparison was measured with the real starter counts given.
- Withdrawn: the earlier 0.277 figure (it used each term's real intake and the term's own registrations), and the earlier team-engine table (its backtest kept target-term new starters).
- **Next for targets 3 and 4: diagnose before changing anything, on the tuning terms only.** Count which misses come from each likely cause:
  1. a centre that is too low (the same under-forecast behind target 4);
  2. widening based on only 2 terms and grouped by size, not by course type (sheet course / elective / gen-ed);
  3. courses with a P80 of 0 that ran outside their usual season.
- **Conditions on the under-forecast fix:**
  - tune it on Fall 2024 – Fall 2025 only, and adopt it under rule 5 (better in 2 of 3 tuning terms);
  - freeze it before looking at 2026;
  - the re-score checks all four targets, because raising the centre can cost error or section accuracy;
  - expect a smaller gain on the held-out terms (the existing calibration already adjusts the level), and report the result either way.

### Diagnosis of the under-forecast, 2026-12-20 (tuning terms only: Fall 2024, Spring 2025, Fall 2025; no 2026 term was run)
Intake 0, no offering list, 300 draws. Nothing is adopted or frozen yet.

- **Size and place.** On modelled students the forecast is 12.1% low pooled (−15.9, −9.7, −12.1% per term). All of it sits in sheet courses (−1,243 seats against −1,184 in total); courses off every sheet are about right.
- **By source** (actual registrations classified with the real grades, against predicted seats): on plan −472 (−9.5%), ahead of plan −204 (−21%), prerequisite not met −204 (−48%), prerequisite withdrawn with WP −136 (−26%), behind plan −120 (−8%), elective boxes −76 (−55%), other courses −63 (−14%). Grade improvement is the only source forecast too high (+111, 2.4 times the actual). So it is a broad level shortfall, not one broken source.
- **Why the level check does not close it.** The check scales each source's rates by actual / predicted on the previous term. Rates for on-plan courses are already near the 0.99 ceiling, so a ratio of 1.1–1.2 raises total seats only 6–8% (before the check the forecast is 18–27% low). The credit cap then trims some of what is added.
- **The credit cap is part of it.** By the cap rules as locked, 8.2%, 14.4% and 12.2% of the students who registered in the three terms are above their cap (real registrations exceed the cap, e.g. overload approvals, or our reading of the cap is off for some students; not separated). With the cap switched off in the backtest, bias on modelled students is −12.1, −5.0, −5.8% (from −15.9, −9.7, −12.1) and WAPE 0.366 (from 0.373). The cap is a locked bylaw rule, so this is a decision for the project lead and the doctor, not a tuning step.
- **More calibration rounds** (predict the previous term with the ratios so far and correct the leftover gap, through the same ceiling and cap): bias −12.7, −6.9, −9.0% with 2 rounds and −11.3, −6.4, −8.1% with 3, but WAPE 0.541, 0.267, 0.326 (round 1: 0.531, 0.263, 0.326), sections within ±1 get worse in two terms, coverage is mixed. **Not adopted** under rule 5: the cost to error and sections outweighs the bias gain. The option stays in the code (`calibrationRounds`, default 1).
- **P80 misses** (140 course-terms with a registration or a forecast of 1 or more; covered 81, 57.9%): 59 misses, none an overshoot. 20 courses had a P80 of 0, almost all 1–4 seat courses of already-enrolled students (larger: CSCI 490 with 47 seats in Fall 2025, SSCI 102 with 31, SSCI 101 with 23); 39 had a forecast with the actual above the mean. Coverage by forecast size: 75.0% large, 63.8% medium, 33.3% small (the groups are the size groups of the widening: small under 15 seats, medium under 60). So the coverage failure is mostly small forecasts, where the widened range is narrower than seat-count noise.
- **Not modelled students.** Students returning who were not enrolled the term before are about 24–30 registrations per term (under 1%); first-term starters are the intake (1,201 registrations in Fall 2024).
- **Cap hand-check (same terms, 1,800 students who registered; the locked old-bylaw rows: 19, 21 above CGPA 3.0 after the first year, 13 below 2.0, graduating allowance).** 218 are above the cap by our reading (12.1%). Against the five readings:
  - graduating allowance: 0 of the 218 (none has remaining credits that fit the term);
  - 0-credit courses and courses outside the registration cap: 0 (credits counted as the cap counts them);
  - CGPA exactly 3.00 counted as 21: 1 student;
  - 3.0-3.3 band: not applicable (all students are old bylaw);
  - which CGPA decides: CGPA through the term before the last one (instead of through the last) puts 76 of the 218 inside the cap, but the same reading puts 244 students over in total (13.6%) against 218, so it is a worse fit overall, not a misreading; the more permissive of the two leaves 142 (7.9%) over.
  - **What is left is two groups:** 112 students with CGPA below 2.0 who registered 14-20 credits against the cap of 13 (71 of them 3 or more over), and 105 students at the cap of 19 who registered 20 or 21 (1-2 over; 2.2-2.8 CGPA in the sample, so not the CGPA-above-3.0 case). I could not read Art. 16 (the PDF is not on this machine), so I do not know whether the bylaw allows an adviser-approved overload to 21 or how it treats probation students in their first year. **That is the rule question for the project lead and the doctor; no reading error was found.** 10 of the 141 not explained by the CGPA timing were listed by hand (ids not kept here).
- **Grade-improvement over-forecast.** The rate of repeating a passed course fell from 10-23 per 100 students (2022-2024 terms) to 3.3, 2.7, 2.1 and 1.4 (Spring 2025 to Fall 2026), faster than the recency weighting follows, and the level check cannot go below 0.5. Lowering that floor to 0.25 or 0.1 (option `ratioFloor`) removes the over-forecast but makes the total worse: bias on modelled students -12.6% -> -13.3%, coverage 0.574 -> 0.561, error 0.373 -> 0.374. The over-forecast was hiding a larger under-forecast elsewhere. **Not adopted** (rule 5: worse in the three tuning terms); default stays 0.5.
- **Range floor for small forecasts.** Adding Poisson seats (mean 1, 2, 4; option `smallFloor`) to the range of forecasts under 15 seats changes P80 coverage by at most +0.007. The misses are not narrow ranges: 20 of the 59 misses are courses with no forecast at all (155 seats), and the biggest ones among small forecasts are first-year courses of a starter cohort the run knows nothing about (Fall 2024: CSCI 101 283 registered against 0.5 forecast; CSCI 102 289 against 4.6; MATH 100 161 against 4.3) because intake is 0 by decision. **Not adopted**; default stays 0.
- **Candidates left:** model the share of students who register above the cap (needs the cap decision above); an intake input for starter terms (decided not to ask for data).

### Registrations above the credit cap: a separate source (2026-12-20)
- **Rule reading (reported by the project lead from Art. 16 of the old bylaw; I did not read the PDF here):** 19 hours; up to 21 only with the adviser's approval, CGPA above 3.0 and not the first year; 13 when CGPA is below 2.0; summer 7; the faculty council may approve exceptions case by case (Art. 19: observation with a reduced load of at least 13 when CGPA is below 2.0; Art. 31: what the bylaw does not cover goes to the council). So the cap reading in the code is right and the 218 over-cap registrations are exceptions the bylaw does not allow by itself. **The cap stays the rule.**
- **W, WP, WF or I among them (tuning terms, 218 over-cap registrants):** 102 have a withdrawn or unresolved course (I 17, WP 71, WF 58, W 5 course rows); for 89 of them, taking those courses out puts the credits inside the cap, so they fit "registered within the cap, then swapped a course" or a late withdrawal. 116 have none and look like real exceptions. Seats were taken either way, so both count for demand. At the defense: "exceptions or swaps", not "exceptions" alone.
- **Model:** for each cap value (13, 19, 21) the credits above the cap among students who registered at or above it, learned from past terms of the season before the cutoff (newer terms weigh more; a cap needs 20 weighted students). In a draw, a student whose chosen courses exceed the cap gets that allowance on top of it, and the courses that only fit because of it are the source `above_cap_exceptions` (stored in `demand_by_source`). Students who fill their cap go above it with about 1 chance in 3 (218 of 665 on the tuning terms). The graduating allowance is unchanged.
- **Switch:** `POST /api/forecast-runs` takes `includeAboveCapExceptions` (default true), the same pattern as `includeOutsidePrerequisites`; off, the run's label says "without registrations above the credit cap" and the source is 0. Backtest flag `--no-above-cap`.
- **Result on the tuning terms** (Fall 2024, Spring 2025, Fall 2025, 1,000 draws): bias on modelled students -15.8, -9.7, -12.0% -> -15.4, -8.1, -10.9%; P80 coverage 0.455, 0.553, 0.673 -> 0.477, 0.574, 0.694; error 0.530, 0.263, 0.326 -> 0.529, 0.259, 0.327; sections unchanged. Better in at least 2 of 3 terms on every measure but error (2 of 3), so adopted under rule 5. The effect is small (about 1 point of bias): most students at the cap want courses of 3 credits, so an allowance of 1-2 credits rarely fits one more.
- **Run label** now ends with `code <commit>` (`GIT_COMMIT`, else the checkout's HEAD, else "unknown"): a seed reproduces a run only within one version of the code, so a second run is compared with a run of the same commit.

### Re-score #1, 2026-12-20, engine frozen (defaults, with the exception source; 1,000 draws, intake 0, no offering list, all registrations)
Per term: WAPE against "same season last year" on the same courses; sections within one at P80; P80 coverage; bias on students enrolled the term before.

| Term | Role | WAPE | Baseline | Sections +-1 | P80 coverage | Bias, modelled |
|---|---|---|---|---|---|---|
| Fall 2023 | fallback | 0.728 | 0.709 | 0.902 | 0.585 | -4.4% |
| Spring 2024 | fallback | 0.338 | 0.668 | 0.977 | 0.674 | +0.9% |
| Fall 2024 | tuning | 0.529 | 0.506 | 0.886 | 0.477 | -15.4% |
| Spring 2025 | tuning | 0.259 | 0.531 | 0.957 | 0.574 | -8.1% |
| Fall 2025 | tuning | 0.327 | 0.792 | 0.959 | 0.694 | -10.9% |
| Spring 2026 | judged | 0.317 | 0.841 | 0.960 | 0.714 | -12.4% |
| Fall 2026 | judged | 0.287 | 0.740 | 0.961 | 0.760 | -8.3% |

Judged terms against the four targets: (1) error better than baseline: met (62% and 61% lower); (2) sections within one at least 90%: met (96.0%, 96.1%); (3) pooled P80 coverage 75-85%, no term under 65%: not met (pooled 0.737; no term under 65%); (4) bias within +-10% on modelled students in each term: not met (Spring 2026 -12.4%, Fall 2026 -8.3%). **2 of 4**, the same as before the exception source (then -14.1% and -9.4%). The judged terms are held out by agreement, not untouched: they were run in earlier rounds before the scoring rules were written. Coverage moves by about 0.02 with a different draw order (the same settings printed 0.694 and 0.780 in an earlier run); treat it as +-0.02.

**What the coverage misses are in the judged terms** (14 in Spring 2026, 12 in Fall 2026; no starter cohort exists in 2026, so this is not the Fall 2024 story): 7 and 5 of them are courses with a forecast under 0.5 and no range (190 and 167 seats): Spring 2026 CSCI 415, CSCI 490, CSCI 465, COMM 401 (38-43 registered each); Fall 2026 CSCI 465 (56), CSCI 467 (53), CSCI 315 (28), PSYC 201 (22). The rest are larger courses forecast too low with a range that does not reach: Spring 2026 CSCI 461 (68, P80 85, 178 registered) and SSCI 101 (65, P80 81, 174); Fall 2026 SSCI 105 (179, P80 222, 243), SSCI 102, ECEN 101C. These are track electives and general-education pool courses that students take away from their sheet position, plus courses the season rule treats as not offered; not a range-width problem (a wider small-forecast range changed coverage by 0.007 at most).

### Out-of-season zero forecasts, and re-score #2 (2026-12-20)
Why: most coverage misses on the judged terms were core sheet courses with a forecast of 0 (CSCI 415, 490, 465, 467, 315, COMM 401), dropped by the rule for "offered in this season" (at least 5 seats and 5% of the course's seats in that season, or 3 in the last two years). **The same pattern exists in the tuning terms**, so it was tuned there only: Spring 2024 CSCI 313 (11 registered; 1 earlier spring seat), CSCI 322 (16; 1); Fall 2024 SSCI 101 (23; 4 earlier fall seats), CSCI 463; Spring 2025 SSCI 102 (31; 1); Fall 2025 CSCI 490 (47 registered against 4 earlier fall seats, the first big cohort to reach it), CSCI 452. History counts CS students' registrations, so a course reached for the first time by a large cohort never has 5 seats in its season.
Tried on Fall 2024, Spring 2025 and Fall 2025 (1,000 draws): rule 5 / 5% / 3 (before): error 0.371, coverage 0.582, bias -11.5%; 3 / 3% / 2: 0.370, 0.606, -11.3%; **2 / 2% / 2: 0.370, 0.614, -11.4%** (better than before in 2 of 3 terms on error, coverage and bias; sections 0.935); 1 / 0 / 1: 0.370, 0.621, -11.2% (coverage lower than before in Fall 2025, 0.640 against 0.694). **Adopted 2 / 2% / 2** (`minOfferedSeats`, `minOfferedShare`, `recentSeasonSeats`). The effect on the tuning terms is small: bias moves about 0.1 point, not the "several points" hoped for; the larger gain is coverage (+0.03).

**Re-score #2** (same settings as #1 otherwise; the leak check passes in all 7 terms). **#1 is the result before this change and stays the reference: the zeros were found by looking at the judged terms' misses, so #2 spends those terms a second time and is weaker evidence than #1.**

| Term | Role | WAPE #1 -> #2 | Sections +-1 #1 -> #2 | P80 coverage #1 -> #2 | Bias, modelled #1 -> #2 |
|---|---|---|---|---|---|
| Fall 2023 | fallback | 0.728 -> 0.728 | 0.902 -> 0.907 | 0.585 -> 0.643 | -4.4% -> -2.7% |
| Spring 2024 | fallback | 0.338 -> 0.334 | 0.977 -> 0.977 | 0.674 -> 0.744 | +0.9% -> +0.4% |
| Fall 2024 | tuning | 0.529 -> 0.530 | 0.886 -> 0.886 | 0.477 -> 0.545 | -15.4% -> -14.9% |
| Spring 2025 | tuning | 0.259 -> 0.255 | 0.957 -> 0.958 | 0.574 -> 0.604 | -8.1% -> -8.4% |
| Fall 2025 | tuning | 0.327 -> 0.325 | 0.959 -> 0.959 | 0.694 -> 0.694 | -10.9% -> -10.8% |
| Spring 2026 | judged | 0.317 -> 0.296 | 0.960 -> 0.961 | 0.714 -> 0.780 | -12.4% -> -11.2% |
| Fall 2026 | judged | 0.287 -> 0.263 | 0.961 -> 0.961 | 0.760 -> 0.780 | -8.3% -> -9.3% |

Judged terms against the four targets, #2: (1) error better than baseline: met (65% and 64% lower); (2) sections: met (96.1%, 96.1%); (3) pooled coverage 75-85%, no term under 65%: **met** (0.780 pooled; #1 0.737); (4) bias within +-10% on modelled students in each term: not met (Spring 2026 -11.2%, Fall 2026 -9.3%). **3 of 4 in #2, 2 of 4 in #1.** The judged terms gained more than the tuning terms (error -0.021 and -0.024 against -0.004 at most), which is what picking the fix after reading their misses would give; read #2 as an upper bound for the 2026 terms. Zeros left in the judged terms: Spring 2026 CSCI 482 (26), CSCI 455 (6); Fall 2026 CSCI 465 (56), CSCI 315 (28), CSCI 482 (8) (CSCI 465 and 315 have no earlier seat in that season at all). Largest remaining misses are the pool courses SSCI 101, SSCI 102, CSCI 461 (taken off their sheet position) and SSCI 105.



### Re-score #3, production path (2026-12-20): the official numbers from now on
The backtest used to call `predictTerm` and hide grades its own way, so it never ran the code real runs use, and it passed while a real run was wrong (a cutoff term with blank grades was treated as final; fixed in #136). `npm run forecast:v5-backtest` now goes through `predictForRun` (the old mode is `--legacy`; do not quote it). Per term, in a rolled-back transaction: later terms deleted, the newest registered term's grades blanked, intake = actual starters of the term, no offering list, 1,000 draws. Copy of the real data.

| Term | Role | WAPE | Baseline | Sections +-1 | P80 coverage | Bias, modelled | Bias, all registrations |
|---|---|---|---|---|---|---|---|
| Fall 2023 | fallback | not a prediction run | | | | | |
| Spring 2024 | fallback | not a prediction run | | | | | |
| Fall 2024 | tuning | 0.236 | 0.507 | 0.933 | 0.733 | -8.6% | -9.4% |
| Spring 2025 | tuning | 0.252 | 0.531 | 1.000 | 0.583 | -13.6% | -14.3% |
| Fall 2025 | tuning | 0.326 | 0.792 | 0.959 | 0.694 | -11.5% | -12.1% |
| Spring 2026 | judged | 0.296 | 0.841 | 0.961 | 0.780 | -11.4% | -12.0% |
| Fall 2026 | judged | 0.264 | 0.740 | 0.961 | 0.780 | -9.9% | -11.1% |

Judged terms against the four targets: (1) error better than baseline: met (65% and 64% lower); (2) sections within one at least 90%: met (96.1%, 96.1%); (3) pooled P80 coverage 75-85%, no term under 65%: met (0.780, 0.780); (4) bias within +-10% on modelled students in each term: **not met** (Spring 2026 -11.4%, Fall 2026 -9.9%; pooled -10.7%; on all registrations -12.0% and -11.1%). **3 of 4.** Fall 2026 is inside the limit on its own, Spring 2026 and the pooled figure are not. Do not round it: say "3 of 4, bias about 10 to 11% low".

Same caveats as #2: the judged terms are held out by agreement, not untouched (the zero-forecast rule was chosen after reading their misses). On the three tuning terms the production path is the same or slightly worse than the old mode (Spring 2025 bias -13.6% against -9.5%, coverage 0.583 against 0.604); the cause was not diagnosed. Fall 2023 and Spring 2024 are not prediction runs: a real run keeps the rules and learned mix there, so the earlier 7-term means mixed two methods.

**The backtest terms are no longer untouched.** Several settings were tuned on these same 7 terms: recency decay, the calibration step, the other-season fallback and the offering-list threshold. So the 7-term numbers are in-sample and flatter the model.
- **Rule (confirmed by the project lead, 2026-12-20):** from now on, tune only on Fall 2024 – Fall 2025, and judge on Spring 2026 and Fall 2026.
- Report the 7-term numbers as in-sample.
- Spring 2026 and Fall 2026 are "held out from now on", not untouched: they were seen during earlier tuning.
- **Decided 2026-12-20 (project lead): no new data will be requested.** There will be no intake number and no fresh extract after Spring 2027 registration. The evidence is the backtest on the data we have, judged on the held-out terms (Spring 2026, Fall 2026). Spring 2027 forecasts are outputs, not test results.

**Not yet built or checked (as of 2026-12-20):**
- a per-course flag on Year 1 and Year 2 sheet courses. Spring 2027 is missing the Fall 2025 and Fall 2026 starters, if they exist in reality. Today there is only a run-level warning;
- labs = max(…, lectures) (the engine does only ceil(P80 / lab cap)). It is a safeguard and changes no current number;
- whether graduation is applied inside a draw;
- 4 of the 5 §8 streams (only new intake exists). Returning from leave is the one history can measure, so it needs no outside data;
- the 1,000 vs 2,000 draws check;
- scoring overrides after the term (§11);
- the side-by-side comparison with the prototype (§10.2);
- a summer backtest.

**Prototype evidence (weak):** the prototype was tested on one term (Spring 2026) and 27 core courses, with WP = withdrawn.
- Seat error (WAPE): 26.9%, against 86% for the naive "same season last year" baseline.
- Sections: within ±1 for 96% of courses, exact for 52%.
- This does not compare to v5's held-out result (all courses, Spring 2026 and Fall 2026: 0.316 and 0.291). The prototype covers 27 core courses on one term.

## 11. Overrides
- Every coordinator override is stored and audited, using the existing offering-decision record.
- After the term, each override is scored against actual registrations, so the team learns where people beat the model.

## 12. Open questions
| Question | Owner | Due |
|---|---|---|
| Section capacity per course and component | TBD | TBD |
| Spring 2027 offering list (and summer list) | TBD | TBD |
| ~~2025-bylaw intake size and fresh extract~~ | Closed 2026-12-20: not available. Intake stays 0. Today there is a run-level warning that first- and second-year courses are low; the per-course flag is not built | — |
| Old↔new course equivalence table | TBD | TBD |
| Sign-off on the success targets (§2) | TBD | TBD |

The owners must be named by the project lead. Until they are, this table cannot be acted on.
