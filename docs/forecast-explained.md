# How the ACOPS forecast works, step by step

*For the team, the supervisor and the TAs. Written 2026-12-21 from the code on `main` (`3c81750`) and the stored Spring 2027 run `2940b186`.*

> **In one sentence:** for every Computer Science student who is enrolled now, we play out next term 1,000 times, using what students in the same situation did in past terms, and we count how many students land in each course.

**What the method is called.** It is a **student-level Monte Carlo simulation over smoothed historical rates**. It needs enough recent history. When it doesn't have that, a **rules-based fallback** runs instead (§2). In the code and the run labels it is still called "prediction v5". "v5" is only the version of the design note (`docs/forecast-core-logic-v5.md`). It is not a name for the method.

**How to read the labels in this document:**
- **Confirmed:** read in the code or the database.
- **Measured:** a number from a backtest or a run, with its source.
- **Assumption:** something we chose without proof.
- **Not reviewed:** a change Ayman (Backend B) has not reviewed yet.

---

## 0. The question we answer

The coordinator has to decide which courses to open next term and how many sections each one needs. Open too few and students are left without a seat. Open too many and rooms and staff are wasted.

So, for each course in the target term, the forecast gives four things:
1. **Expected headcount:** how many students we expect.
2. **Likely range:** a low and a high number. The true figure falls inside it in most terms.
3. **P80:** a "safe" number, used to size the sections.
4. **Sections:** lecture, tutorial and lab sections, from P80 and the class size.

It also shows **where the demand comes from**: students on plan, students behind, retakes, and so on. That way a number is never a black box.

**The coordinator decides.** The forecast only suggests. The decision is a separate record (`PUT /api/offering-decisions`).

---

## 1. The big picture

![Big picture](forecast-explained/01-big-picture.png)

In words:
1. We take the registrar's history: every enrolment and its letter grade.
2. We add the rules: the official study-plan sheets, the prerequisites, the credit limits and the elective pools.
3. For every student enrolled now, we build a **snapshot**: what they passed, what they owe, their credits, their CGPA, and where they stand on their plan.
4. From past terms of the **same season** we **learn** how students in each situation behaved.
5. We **simulate** next term 1,000 times.
6. Each course ends up with 1,000 possible seat counts. From them we take the mean (the headcount), the 10th–90th percentile (the likely range) and the 80th percentile (P80).
7. P80 divided by the class size, rounded up, gives the sections.

---

## 2. Which engine runs

Not every run uses the simulation. It needs two conditions (confirmed, `predictForRun` in `src/services/forecastPredict.service.js`):

![Which engine](forecast-explained/02-which-engine.png)

1. **The target must be the term right after the newest registrations.** Today the newest registrations are Fall 2026, so Spring 2027 qualifies and Fall 2027 does not. For Fall 2027 nobody has registered for Spring 2027 yet, so we would be guessing a term on top of a guess.
2. **There must be at least 2 past terms of the same season with 20 or more students to learn from.** The real data has 4 such spring terms. The small test fixtures have fewer, so they fall back.

When either condition fails, the run uses the **rules + learned mix**. That is 50% the original rules of report Table 8 and 50% a learned model (`LEARNED_WEIGHT = 0.5` in `forecastRulesEngine.service.js`). On that path, a sheet course with no demand at all gets last year's same-season seats, scaled by enrolment (the "last-season fallback"). The rest of this document describes the simulation.

---

## 3. Inputs

| Input | Where it lives | What it is used for |
|---|---|---|
| Enrolments with letter grades | `enrollment`, `academic_term` | Who took what, when, and with what result |
| Grade mapping | §6 of the brief | A+…D, P, TR = passed; F = failed; W, WP, WF = withdrawn; a blank grade in the latest term = in progress |
| Study-plan sheets | `plan_template`, `plan_slot` | Which course belongs to which year and season for each track, English path and math path |
| Prerequisites | `requisite` | Course prerequisites and credit thresholds (99 credits for CSCI 495/496, 67 for the internships) |
| Credit limits | `credit_limit` | Maximum credits per term by season, CGPA band and first year |
| Elective pools | `elective_pool`, `elective_pool_course` | Which courses can fill an elective or general-education box |
| Class sizes | `class_size` | Seats per lecture, tutorial and lab section (provisional) |
| Run options (coordinator) | `POST /api/forecast-runs` | Target term, information cutoff, expected new students, two switches, courses marked offered and an optional typed estimate |

**Who is simulated (confirmed):** active Computer Science students on the old bylaw who were enrolled in the last regular term. For run `2940b186` that is **649 students** (the Fall 2026 enrolled CS students who have a plan sheet). AI and BMI students are not simulated. Students of other programmes in service courses (MATH, ENGL, …) are not counted either.

**The cutoff:** Fall 2026 grades are still blank, so the engine treats every Fall 2026 course as **in progress** and draws its result (§8). The run label says so: `grades blank after 2026 summer, treated as in progress`.

---

## 4. Step 1: Each student's snapshot

*Code: `stateOf`, `templateFor`, `planningPosition`.*

For each student, from their history up to the last term with grades, the engine works out:

- **Passed courses**, and the best grade in each. The highest grade counts, as the doctor confirmed on 2026-11-27.
- **Owed courses:** failed or withdrawn and not passed since. A WP is kept separately. By the doctor's ruling it counts as withdrawn and meets no prerequisite, but students behave after a WP almost as after a pass (only about 1% retake).
- **Credits passed and CGPA.**
- **Plan sheet**, picked from the courses the student has taken:
  - **Track:** only Media electives → Media; only Big Data electives → Big Data; both or none → General.
  - **English path:** took ENGL 001 → intensive; otherwise English 1.
  - **Math path:** took MATH 100 → pre-calculus; otherwise calculus 1.
- **Position on the plan:** which study year and season the target term is for this student. The engine compares it with each sheet course to get the **lag**:
  - **0:** the course is on time.
  - **Negative:** the student is behind on it.
  - **Positive:** the course is ahead of the student.

> Example: a student who started in Fall 2024 is at "Year 3 Spring" in Spring 2027. CSCI 315 sits at Year 3 Spring on all 12 sheets, so for that student it is **on plan** (lag 0).

---

## 5. Step 2: Learning from the past

*Code: `train`, `trainPass`. Settings frozen in `PREDICT_SETTINGS`.*

Before simulating, the engine studies past **transitions**: a student enrolled in one term, and what that student registered for in the next. It only uses transitions **into the same season** as the target: spring → spring patterns for a spring target, since Fall 2022.

How it weighs the past:
- **Newer years count more.** Each year further back counts half as much (`recencyDecay = 0.5`).
- **Thin evidence is pulled toward a broader rate.** A rate built on few students is mixed with its parent rate as if 5 extra "typical" students had been seen (`smoothing = 5`):

```
rate = (registered + 5 × parent rate) / (students seen + 5)
```

  The parents are nested:
  - course + kind + lag
  - → course + kind
  - → all courses of that kind
  - → the same course in the other season, when the course is new to this season.

What it learns:

| What | Grouped by | Used for |
|---|---|---|
| **Continuation**: does the student register at all next term? | CGPA band (<2, 2–3, ≥3) × standing (credit bands 0/36/71/106) | Breaks and leaves (graduates and dismissed students are not in the file) |
| **Choice**: chance of registering for a candidate course | course × kind (on time, retake, without prerequisite, …) × lag | The core of the forecast |
| **Box rate**: chance of filling an open elective box | pool × lag | Electives and general education |
| **Pool shares**: which course students pick for a box | pool, newer picks weigh more | Turning a box into a real course |
| **Other courses**: registrations no rule explains | course, per continuing student | Courses taken outside any plan reason |
| **Above-cap allowance**: how far students at their cap went over it | cap value (only with 20+ weighted students) | Council exceptions and swaps |
| **Pass model** for in-progress courses | course pass rate, shifted by the student's CGPA | Step 4 |

The pass model, in words: a student's chance of passing an in-progress course starts from that course's past pass rate. It is then moved up or down by how the student's CGPA compares with the average CGPA of the course's past students.

```
logit(p_pass) = logit(course pass rate) + β × (student CGPA − mean CGPA of the course's students)
```

β is fitted on all past graded attempts. In run `2940b186`, **β = 0.66** (measured), so a student 1 point above the course mean has noticeably better odds. A course with fewer than 30 graded attempts uses the pass rate of its level (100/200/300/400) instead.

---

## 6. Step 3: Which courses each student could take

*Code: `candidatesFor`, `offeredIn`.*

For each student the engine lists the **candidates**. Each one gets a **kind**, which later becomes its **source** in the output:

| Kind | Meaning | Source shown to the coordinator |
|---|---|---|
| On time | Sheet course for this term, prerequisites met | On plan |
| Behind | Sheet course from an earlier position, not passed | Behind plan |
| Ahead | Sheet course from a later position, prerequisites met | Ahead of plan |
| Retake | Failed or withdrawn earlier, not passed since | Retake |
| Without prerequisite | Sheet course whose prerequisites are not met | Without the prerequisite (switchable) |
| After WP | Prerequisite missed only because of a WP | Prerequisite withdrawn with WP |
| Repeat | A passed course, retaken to raise the grade | Repeat to improve a grade |
| Open box | An elective or gen-ed box not yet filled | Elective / gen-ed box |

Two rules remove candidates:
- **Not offered in that season:** a course counts as offered in a season if history shows at least 2 seats there and 2% of its seats in that season, or 2 seats in that season in the last two years. The coordinator can mark a course as offered to override this.
- **Prerequisites are hard rules** for normal demand. Students who register anyway form their own source, "without the prerequisite", which the coordinator can switch off.

**One special case (approved by Omar 2026-12-20, not reviewed):** for CSCI 495, the credits of this term's on-time sheet courses count toward its 99-credit threshold ("or concurrent").

---

## 7. Step 4: The level check

*Code: `calibrationRatios`.*

Students tend to take a little more each year than the past rates suggest. So before the real forecast the engine tests itself:
1. It forecasts the **last term we already know** (Fall 2026 registrations), using only what was known before it.
2. It compares that with what students actually registered, **per source**.
3. It scales this term's rates by the ratio actual ÷ predicted.

The ratio is gently pulled toward 1 and kept between 0.5 and 2, and no rate may exceed 0.99. This is a correction on level, not a new model. In the tuning terms it lowered the bias but did not remove it (see §15).

---

## 8. Step 5: One simulated term for one student

*Code: the main loop in `predictTerm`.*

This is the heart of the method. One **draw** is one possible version of next term. In each draw, each student goes through this:

![One draw](forecast-explained/03-one-draw.png)

1. **In-progress courses get a result.** Each Fall 2026 course is drawn as passed, failed or WP, with the chances from Step 2. This is why the same student can be eligible for CSCI 315 in one draw and not in another.
2. **Graduated?** If the drawn passes bring the student to the degree total (135 credits on the old bylaw), the student has graduated and takes no seat in this draw.
3. **Continues?** The student registers at all with the learned continuation chance.
4. **Pick courses.** Each candidate is kept with its learned chance.
5. **Credit cap.** If the chosen credits exceed the student's cap from `credit_limit` (for example 19, 21 with CGPA above 3.0, or 13 below 2.0), the engine walks the courses in order and drops what does not fit:
   - retakes come first;
   - then sheet order;
   - courses without their prerequisite come last;
   - grade-improvement repeats come at the very end.

   With the learned above-cap allowance, a few students get a little more room. Those extra seats are tagged "above the credit cap". A student whose remaining credits all fit this term has no cap (the graduating allowance).
6. **Boxes become courses.** A kept elective box picks a real course from its pool by past same-season picks.
7. **Count.** Each kept course adds one seat to that course in this draw, tagged with its source.

Then, for the whole draw, **other courses** (registrations no candidate explains) are added as a random count around rate × continuing students.

**An illustrative cap walk** (a made-up student, not real data):

![Cap walk](forecast-explained/04-cap-walk.png)

The draws use a fixed random seed (`20261220`). Running the same data and code again gives exactly the same numbers. We checked this for this document: recomputing CSCI 315 gave 237.44 / 149.78 / 283.83 / 299.32, identical to the stored run.

---

## 9. Step 6: From 1,000 draws to a number and a range

*Code: end of `predictTerm`, `backcastResiduals`, `quantile`.*

After 1,000 draws each course has 1,000 seat counts.

- **Expected headcount** = their mean.
- **The spread of the raw draws is too narrow to trust.** It only reflects the luck of passes, fails and choices. It does not reflect how wrong the learned rates themselves may be. So the engine **widens** the draws with its own past errors:
  1. It forecasts the last two known terms from before them.
  2. It records actual ÷ predicted per course, by size group (under 15, 15–60, over 60 seats).
  3. It multiplies each draw by one of those ratios at random.
- **Likely range** = 10th to 90th percentile of the widened draws.
- **P80** = 80th percentile, never below the mean.

![CSCI 315 draws](forecast-explained/05-csci315-draws.png)

The picture shows why the widening matters.
- **Raw draws:** CSCI 315 runs 220–254 seats (dark bars).
- **Widened draws:** the honest range is **150–299** (green).
- **Sections:** they are sized on **P80 = 284**, not on the mean of 237.

---

## 10. Step 7: Additions and overrides

All three are optional and come from the coordinator:
- **Expected new students (intake):** count × what the last same-season starters registered in their first term, per starter. **Run `2940b186` used 0**, because no intake number exists (decided 2026-12-20: no new data will be requested).
- **A course marked as offered** in a season where history never shows it: it becomes a candidate. Its rate comes from its other season.
- **A typed estimate** for a marked course replaces the model's number for that course (source "coordinator estimate").

The run label lists every switch that was off and every marked course.

---

## 11. Step 8: Seats to sections

*Code: `calculateImpliedSections` in `forecastRulesEngine.utils.js`.*

```
sections of a component = ceil(P80 / class size of that component)
```

This is computed separately for lecture, tutorial and lab. There is **no minimum** to open a course and **no maximum** number of sections.

Class sizes (provisional, doctor to confirm):

| Component or course | Seats per section |
|---|---|
| Lecture | 60 |
| Tutorial | 30 |
| Computing lab | 30 |
| Physics and circuits labs | 15 |
| English courses | 25 |
| CSCI 495 / 496 (senior project) | 270 |
| CSCI 490, COMM 401 (internship) | 200 |

> CSCI 315: P80 284 → lectures `ceil(284 / 60) = 5`, labs `ceil(284 / 30) = 10`. On the mean (237) it would be 4 lectures. Sizing on P80 is the safety margin.

---

## 12. Outputs

For each course, one row in `offering_forecast`:

| Column | Meaning |
|---|---|
| `predicted_headcount` | Mean seats over the draws |
| `headcount_low`, `headcount_high` | Likely range (10th, 90th percentile) |
| `headcount_p80` | Number used for sections |
| `implied_lecture/tutorial/lab_sections` | Suggested sections |
| `demand_by_source` | Mean seats per source (on plan, behind, …) |
| `source_reference` | Run label: method, seed, draws, switches, code commit |

The student-level lines of Table 8 are still stored as evidence. The same rows feed the coordinator pages (run page, course page with its sources table, Section calculation) and the detailed CSV export (`GET /api/forecast-runs/export`). No student ID leaves the engine.

---

## 13. Worked example: CSCI 315 in Spring 2027

Source: run `8f769b5e`, 21 Dec 2026, target Spring 2027, cutoff Summer 2026, intake 0, both switches on, sections sized on P70 (the default since 21 Dec 2026).

| Where the demand comes from | Seats |
|---|---|
| On plan (the Fall 2024 cohort, now Year 3 Spring) | 169.31 |
| Behind plan | 33.55 |
| Prerequisite withdrawn with WP | 22.90 |
| Retake after a fail or withdrawal | 7.15 |
| Without the prerequisite | 2.44 |
| Above the credit cap | 1.38 |
| Repeat to improve a grade | 0.70 |
| **Expected headcount** | **237.44** |

| Measure | Seats |
|---|---|
| Likely range (10th–90th percentile) | 149.78 – 299.32 |
| P70 | 269.29 |
| P80 | 283.83 |
| Lecture sections (60 seats, on P70) | 5 |
| Lab sections (30 seats, on P70) | 9 |

**Why not all 267 Fall 2024 starters who still owe CSCI 315?** In some draws a prerequisite they are taking now is failed. Some don't register at all, and some hit the credit cap. The split was not traced student by student. The same example on the older run `c0b62e1d` is in `docs/defense/worked-example-csci315.md`.

---

## 14. Spring 2027 in four groups

Source: run `8f769b5e`. The P70 and P80 totals are sums of course values, not a P70 or P80 of the group. Sections are sized on P70.

![Categories](forecast-explained/07-categories.png)

| Group | Courses with demand | Expected headcount | Sum of P70 | Sum of P80 | Lecture | Tutorial | Lab |
|---|---|---|---|---|---|---|---|
| General elective (ENGL, HUMA, ARTS, SSCI, NSCI, PSCI) | 14 | 574 | 749 | 847 | 26 | 0 | 0 |
| CS elective (track pools, CSCI 482) | 6 | 562 | 688 | 741 | 14 | 0 | 24 |
| CS core (other CSCI, projects, internships) | 19 | 1,670 | 2,055 | 2,230 | 39 | 3 | 62 |
| Math core (MATH, PHYS, ECEN) | 10 | 181 | 308 | 377 | 11 | 14 | 2 |
| **Total** | **49** | **2,987** | **3,800** | **4,195** | **90** | **17** | **88** |

Placement notes:
- **ENGL** is a requirement, not an elective. It was put in the general group because no other group fits.
- **CSCI 482** has no title in the bylaw tables. Calling it a CS elective is an assumption.

Where the seats come from, across all courses:

![Sources](forecast-explained/06-demand-by-source.png)

---

## 15. How good is it?

We cannot check Spring 2027 yet, because nobody has registered. So we **replayed the past**. For each past term we:
1. deleted that term and everything after it;
2. blanked the previous term's grades, as they are now;
3. ran the same code a real run uses;
4. compared the forecast with what students actually registered.

This is "re-score #3, production path", 2026-12-20, on a copy of the real data, with 1,000 draws. The intake is each term's real starter count, which none of the judged terms has.

![Backtest](forecast-explained/08-backtest.png)

**How we score.**
- **Seat error (WAPE):** add up how many seats each course was off, in either direction, and divide by all the seats students really took. It is a percentage of the real seats.
- **Accuracy score:** 100% − seat error. It is weighted by seats, so a big course counts more than a small one. It is not "the share of courses that were right".

Three terms were used to tune the settings. Two (Spring and Fall 2026) were agreed beforehand as the **judged** terms:

| | Spring 2026 | Fall 2026 |
|---|---|---|
| **Accuracy score, our simulation** | **70.4%** | **73.6%** |
| Accuracy score, "same season last year" | 15.9% | 26.0% |
| Seat error, our simulation | 29.6% | 26.4% |
| Seat error, "same season last year" | 84.1% | 74.0% |

Against the four targets set before scoring:

| Target | Spring 2026 | Fall 2026 | Met? |
|---|---|---|---|
| 1. Seat error clearly below "same season last year" | 29.6% vs 84.1% | 26.4% vs 74.0% | Yes (about 65% lower) |
| 2. Lecture sections within ±1 in at least 90% of courses | 96.1% | 96.1% | Yes |
| 3. Actual seats at or below P80 in 75–85% of courses | 78.0% | 78.0% | Yes |
| 4. Bias within ±10% on the students we model | −11.4% | −9.9% | **No** (pooled −10.7%) |

**3 of 4 targets met.** The forecast runs about 10% low on average.

Read these numbers honestly:
- **The judged terms are held out by agreement, not untouched.** They were seen during earlier tuning rounds.
- **They are not a promise for Spring 2027.** That term is predicted, not tested.

### 15.1 Fall 2026 in the app: forecast against what actually happened

On 21 Dec 2026 we made a normal run in the app for **Fall 2026**: run `8a653f2d`, cutoff Summer 2026, intake 0, both switches on, nothing marked offered, sections sized on P70 (the default since 21 Dec 2026).

The run could not see Fall 2026. The engine only reads terms before the target, and an automated test checks this. But Fall 2026 registrations are in our data. So unlike Spring 2027, we can put the forecast next to what CS students really registered, course by course.

**Courses compared:** every course that was either forecast (at least 0.5 seats) or registered by a CS student. That is 51 courses: 48 forecast, 50 registered.

**Headline: accuracy score 75.7%** (seat error 24.3%). "Same season last year" scores 26.0% on the same courses (seat error 74.0%).

| Measure | Forecast | Actual | Result |
|---|---|---|---|
| **Accuracy score** (100% − seat error) | | | **75.7%** (same season last year: 26.0%) |
| Seat error (WAPE) | | | 24.3% (same season last year: 74.0%) |
| Total seats, all CS students | 3,191 | 3,624 | 11.9% too low |
| Total seats, students we simulate (enrolled in Spring 2026) | 3,191 | 3,573 | 10.7% too low |
| Actual inside the likely range | | | 85% of courses (41 of 48) |
| Actual at or below P80 | | | 79% of courses (38 of 48) |
| Lecture sections within ±1 (on P70) | | | 98% of courses (47 of 48); exact in 63% (30 of 48) |
| Lecture sections, total | 95 on P70 (78 on the mean, 101 on P80) | 81 needed for the real registrations | P70 opens 17% more than needed |

The 3,624 − 3,573 = 51 seats belong to CS students who were not enrolled in Spring 2026 and came back in Fall 2026. The simulation does not model them. There were no new starters in Fall 2026.

**Accuracy by course size.** The bigger the course, the better the forecast:

| Course size (real registrations) | Courses | Real seats | Seat error | Accuracy score |
|---|---|---|---|---|
| 100 or more | 11 | 2,145 | 14.5% | **85.5%** |
| 30 to 99 | 22 | 1,242 | 36.6% | 63.4% |
| Under 30 | 17 | 237 | 49.8% | 50.2% |
| **All** | **50** | **3,624** | **24.3%** | **75.7%** |

The size groups count only courses with registrations. Their errors use seat differences rounded to whole seats.

![Fall 2026 forecast against registrations](forecast-explained/09-fall2026-vs-actual.png)

**What it tells us:**
- **The big courses are close.** The large Year 3 and Year 4 core courses landed inside their range: CSCI 495 (9.3% off), 415 (8.2%), 313 (8.7%), 311 (2.2%) and 322 (9.5%). CSCI 463 was 17.0% low.
- **The whole forecast runs about 11% low.** That matches the one target we did not meet in the backtest (bias).
- **P70 is cautious with sections.** It suggests 95 lecture sections where 81 would have seated everyone (17% more). On the mean it would have been 78, and on P80 101. The margin is the price of being short less often than on the mean.
- **The largest misses are general education and electives.** That is where students pick off their sheet:

| Course | Forecast | Actual | Error | Why, as far as we can tell |
|---|---|---|---|---|
| SSCI 301 | 175 | 243 | 27.9% low | Gen-ed course taken earlier or later than the sheet says |
| SSCI 102 | 49 | 110 | 55.7% low | Same |
| CSCI 465 | 0 | 56 | 100% low | No forecast: history does not show it as a fall course, so it was not offered in the model. The coordinator can mark it as offered |
| NSCI 102 | 47 | 94 | 49.8% low | Gen-ed placement |
| ARTS 205 | 100 | 54 | 84.4% high | Students chose other gen-ed courses |
| CSCI 463 | 217 | 261 | 17.0% low | Sheet says Year 3 Spring, but students take it in Fall |
| CSCI 467 | 10 | 53 | 81.6% low | Track elective, taken off the sheet position |
| MATH 203 | 33 | 74 | 55.1% low | Not diagnosed |
| CSCI 315 | 0 | 28 | 100% low | No forecast, same reason as CSCI 465 (a spring course) |

A percentage error on a small course looks large for a few seats. ENGL 001 is 149.5% off at 5 forecast against 2 real. That is why the headline score is weighted by seats.

#### Course by course: what we predicted against what students actually registered

Fall 2026, run `8a653f2d`. Every course that was forecast or that a CS student registered for, ordered by real registrations.

- **Predicted:** the mean over the draws.
- **Likely range:** 10th to 90th percentile.
- **Error:** |predicted − actual| ÷ actual.
- **Accuracy:** 100% − error, shown as 0% when the error is 100% or more.
- **Sections:** lecture sections the run suggested (on P70) / lecture sections the real registrations needed (actual ÷ lecture size, rounded up).
- **"—":** no value. That means no forecast, no lecture size, or nobody registered.

| # | Course | Title | Predicted | Likely range | P80 | Actual | Difference | Error | Accuracy | In range | At or below P80 | Sections predicted / needed |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | CSCI 463 | Introduction to Computer Networks | 217 | 133–294 | 263 | 261 | -45 | 17.0% | 83.0% | yes | yes | 4 / 5 |
| 2 | CSCI 495 | Senior Project I | 232 | 143–320 | 283 | 256 | -24 | 9.3% | 90.7% | yes | yes | 1 / 1 |
| 3 | CSCI 415 | Compiler Design | 230 | 139–307 | 275 | 250 | -20 | 8.2% | 91.8% | yes | yes | 5 / 5 |
| 4 | SSCI 301 | Project Management | 175 | 109–249 | 216 | 243 | -68 | 27.9% | 72.1% | yes | no | 4 / 5 |
| 5 | CSCI 313 | Software Engineering | 249 | 151–339 | 307 | 229 | +20 | 8.7% | 91.3% | yes | yes | 5 / 4 |
| 6 | CSCI 311 | Computer Architecture | 233 | 146–316 | 286 | 228 | +5 | 2.2% | 97.8% | yes | yes | 5 / 4 |
| 7 | CSCI 322 | Data Analysis | 242 | 150–336 | 297 | 221 | +21 | 9.5% | 90.5% | yes | yes | 5 / 4 |
| 8 | MATH 301 | Linear Algebra | 124 | 78–180 | 152 | 132 | -8 | 6.3% | 93.7% | yes | yes | 3 / 3 |
| 9 | CSCI 490 | Industrial/Research Training | 117 | 75–159 | 141 | 111 | +6 | 5.7% | 94.3% | yes | yes | 1 / 1 |
| 10 | SSCI 102 | Selected Topics in World Cultures & Diversity | 49 | 30–113 | 89 | 110 | -61 | 55.7% | 44.3% | yes | no | 2 / 2 |
| 11 | COMM 401 | Internship & Service Learning | 72 | 44–104 | 89 | 104 | -32 | 30.3% | 69.7% | no | no | 1 / 1 |
| 12 | ARTS 201 | ARTS 201 (title not in the bylaw tables) | 105 | 64–150 | 130 | 96 | +9 | 9.7% | 90.3% | yes | yes | 2 / 2 |
| 13 | MATH 210 | Calculus III | 62 | 37–91 | 78 | 95 | -33 | 34.6% | 65.4% | no | no | 2 / 2 |
| 14 | NSCI 102 | Selected Topics in Natural Sciences | 47 | 28–116 | 91 | 94 | -47 | 49.8% | 50.2% | yes | no | 2 / 2 |
| 15 | ENGL 202 | Communication & Presentation Skills | 72 | 45–101 | 88 | 89 | -17 | 18.7% | 81.3% | yes | no | 4 / 4 |
| 16 | MATH 203 | Differential Equations | 33 | 20–83 | 66 | 74 | -41 | 55.1% | 44.9% | yes | no | 1 / 2 |
| 17 | CSCI 208 | Analysis Design of Algorithms | 59 | 37–153 | 112 | 62 | -3 | 4.7% | 95.3% | yes | yes | 2 / 2 |
| 18 | CSCI 461 | Introduction to Big Data | 58 | 38–148 | 111 | 57 | +1 | 1.6% | 98.4% | yes | yes | 2 / 1 |
| 19 | ECEN 101C | Electric Circuits | 21 | 12–56 | 42 | 57 | -36 | 62.8% | 37.2% | no | no | 1 / 1 |
| 20 | CSCI 465 | Introduction to Parallel Computing | 0 | — | — | 56 | -56 | 100.0% | 0.0% | no forecast | — | — |
| 21 | CSCI 417 | Machine Intelligence | 59 | 35–142 | 111 | 55 | +4 | 6.4% | 93.6% | yes | yes | 2 / 1 |
| 22 | ARTS 205 | ARTS 205 (title not in the bylaw tables) | 100 | 61–150 | 122 | 54 | +46 | 84.4% | 15.6% | no | yes | 2 / 1 |
| 23 | CSCI 467 | Data Mining and Analytics | 10 | 2–42 | 33 | 53 | -43 | 81.6% | 18.4% | no | no | 1 / 1 |
| 24 | CSCI 419 | Theory of Computing | 87 | 54–124 | 107 | 52 | +35 | 66.6% | 33.4% | no | yes | 2 / 1 |
| 25 | ENGL 201 | Writing Skills | 59 | 38–153 | 112 | 47 | +12 | 25.3% | 74.7% | yes | yes | 5 / 2 |
| 26 | CSCI 217 | Advanced Computer Programming and Concepts | 51 | 32–113 | 93 | 45 | +6 | 13.6% | 86.4% | yes | yes | 2 / 1 |
| 27 | CSCI 305 | Database Systems | 38 | 23–90 | 73 | 44 | -6 | 14.6% | 85.4% | yes | yes | 2 / 1 |
| 28 | CSCI 452 | 3D Computer Graphics and Visualization | 31 | 19–74 | 58 | 42 | -11 | 25.3% | 74.7% | yes | yes | 1 / 1 |
| 29 | HUMA 102 | Introduction to Ethics | 50 | 29–117 | 94 | 37 | +13 | 34.6% | 65.4% | yes | yes | 2 / 1 |
| 30 | SSCI 101 | Selected Topics in Egyptian & Arab Heritage | 48 | 29–121 | 93 | 37 | +11 | 29.4% | 70.6% | yes | yes | 2 / 1 |
| 31 | MATH 112 | Calculus II | 22 | 13–55 | 43 | 35 | -13 | 36.7% | 63.3% | yes | yes | 1 / 1 |
| 32 | CSCI 221 | Logic Design | 26 | 16–64 | 50 | 31 | -5 | 15.0% | 85.0% | yes | yes | 1 / 1 |
| 33 | CSCI 496 | Senior Project II | 24 | 15–58 | 46 | 30 | -6 | 20.9% | 79.1% | yes | yes | 1 / 1 |
| 34 | CSCI 315 | Operating Systems | 0 | — | — | 28 | -28 | 100.0% | 0.0% | no forecast | — | — |
| 35 | ENGL 102 | English 102 | 36 | 21–89 | 67 | 27 | +9 | 33.2% | 66.8% | yes | yes | 3 / 2 |
| 36 | PHYS 101C | Physics I | 12 | 2–54 | 41 | 26 | -14 | 55.0% | 45.0% | yes | yes | 1 / 1 |
| 37 | PSYC 201 | PSYC 201 (title not in the bylaw tables) | 2 | 0–14 | 10 | 22 | -20 | 91.5% | 8.5% | no | no | 1 / 1 |
| 38 | MATH 201 | Introduction to Probability & Statistics | 31 | 19–79 | 60 | 20 | +11 | 52.7% | 47.3% | yes | yes | 1 / 1 |
| 39 | MATH 211 | Discrete Mathematics | 23 | 14–58 | 46 | 20 | +3 | 16.7% | 83.3% | yes | yes | 1 / 1 |
| 40 | CSCI 207 | Fundamentals of Data Structures & Algorithms | 15 | 3–62 | 49 | 18 | -3 | 19.1% | 80.9% | yes | yes | 1 / 1 |
| 41 | PSCI 201 | PSCI 201 (title not in the bylaw tables) | 17 | 9–44 | 35 | 13 | +4 | 34.1% | 65.9% | yes | yes | 1 / 1 |
| 42 | CSCI 205 | Introduction to Computer Systems | 8 | 1–38 | 28 | 13 | -5 | 39.5% | 60.5% | yes | yes | 1 / 1 |
| 43 | MATH 111 | Analytical Geometry & Calculus I | 10 | 2–42 | 31 | 11 | -1 | 9.8% | 90.2% | yes | yes | 1 / 1 |
| 44 | CSCI 451 | Digital Image Processing | 8 | 1–34 | 26 | 10 | -2 | 22.5% | 77.5% | yes | yes | 1 / 1 |
| 45 | ENGL 101 | English 101 | 11 | 2–46 | 38 | 8 | +3 | 39.3% | 60.7% | yes | yes | 2 / 1 |
| 46 | CSCI 482 | CSCI 482 (title not in the bylaw tables) | 0 | — | — | 8 | -8 | 100.0% | 0.0% | no forecast | — | — |
| 47 | MATH 100 | Pre-calculus | 4 | 0–22 | 17 | 5 | -1 | 13.6% | 86.4% | yes | yes | 1 / 1 |
| 48 | CSCI 112 | Intermediate Programming | 5 | 0–26 | 20 | 3 | +2 | 75.3% | 24.7% | yes | yes | 1 / 1 |
| 49 | CSCI 102 | Introduction to Programming | 2 | 0–14 | 10 | 3 | -1 | 25.7% | 74.3% | yes | yes | 1 / 1 |
| 50 | ENGL 001 | Intensive English | 5 | 0–26 | 19 | 2 | +3 | 149.5% | 0.0% | yes | yes | 1 / 1 |
| 51 | CSCI 101 | Computer & Information Skills | 1 | 0–10 | 6 | 0 | +1 | — | — | yes | yes | 1 / 0 |
| | **Total** | | **3,191** | | | **3,624** | **−433** | **24.3% seat error** | **75.7%** | **85%** | **79%** | **95 / 81** |

Predicted values are rounded to whole seats, so the column adds up to about 3,191 (exact 3,191.08). The totals for "in range" and "at or below P80" count the 48 forecast courses. The section total counts the 48 forecast courses that have a lecture size (CSCI 101 included: 1 predicted, 0 needed). The accuracy total is the seat-weighted score, not an average of the course percentages.


**Found while checking, now fixed:** SSCI 301 and PSYC 201 had no lecture class size, so the first run suggested no sections for them. Seed 026 gave both a provisional lecture size of 60; run `8a653f2d` suggests 4 and 1 sections.

**Honest limits of this check:**
- Fall 2026 is one of the two **judged** terms. It was seen during earlier tuning rounds, so this is a fair check but not a brand-new test.
- Re-score #3 gave Fall 2026 a seat error of 26.4% (accuracy 73.6%), coverage 78% and bias −9.9%. This run gives 24.3% (accuracy 75.7%), 79% and −10.7% on a slightly different definition of "students we simulate". The small differences were not diagnosed. The likely cause is that the backtest replays on a copy, while this run reads the live database.
- It is **one term**. It says the method works on a term like this one. It is not a promise about Spring 2027.

Tried and dropped, because the backtest got worse or did not improve:
- a learned model alone instead of the simulation;
- splitting box demand by past seats;
- scaling in-progress passes by pass rate;
- more rounds of the level check;
- a stricter "offered in season" rule.

### 15.2 A fixed train/test split (checked, not used)

*Run 2026-12-21 on a copy of the real data, same production path as re-score #3. Options `trainFrom` / `trainThrough` in the engine, `--train-from` / `--train-through` in `npm run forecast:v5-backtest`. Off by default: real runs do not use them.*

**The question.** The data covers 2016 to 2026. Does the method still work if it learns from the older years only and is then tested on years it never saw?

**What we did.**
- The model learned from **Fall 2016 to Summer 2024 only**, and was then **frozen**. Every learned part stopped there: choice and box rates, continuation, the pass model, the level check, the range widening, the first-term rates of new students, and which seasons a course runs in.
- It was tested on **every term from Fall 2024 to Fall 2026**, without learning anything new.
- Only the students' own records (who is enrolled, what they passed) were read up to the term before each test term. They are the input the forecast starts from, not something learned.

**Results** (accuracy score = 100% − seat error, all CS registrations):

| Test term | Frozen at Summer 2024 | Relearns before each term (how the app works) | "Same season last year" |
|---|---|---|---|
| Fall 2024 | **76.7%** | 76.4% | 49.3% |
| Spring 2025 | **74.4%** | 74.9% | 46.8% |
| Fall 2025 | **59.1%** | 67.4% | 20.8% |
| Spring 2026 | **56.3%** | 70.3% | 15.9% |
| Fall 2026 | **42.5%** | 73.6% | 26.0% |
| **Average** | **61.8%** | **72.5%** | 31.8% |

Lecture sections within ±1: 87% frozen, 94% relearning. Bias: −17% frozen, −12% relearning.

**What it tells us.**
1. **The method works on years it never saw.** Frozen at 2024, it still beats "same season last year" in every test term (61.8% against 31.8% on average). For the first year after training it is as good as the live system (about 75%).
2. **A frozen model goes stale in its second year.** In 2025–2026 the large 2023 cohort reached Year 3–4 courses (track electives, Senior Project, internship) that almost nobody had reached before Summer 2024. A model frozen then has barely seen those courses. This is a data effect, not a bug.
3. **The years before 2022 add almost nothing.** Learning from 2016 instead of Fall 2022 gives the same average (72.5% either way). The file is the *active students* list, so the early years hold only the few long-staying students still enrolled (3–60 CS students a term before Fall 2022, against 141–709 after).

**Why we do not use it.** A real run relearns from all data up to its cutoff every time it is started, so the forecast never runs on a stale model. The relearning column is how the system is actually used, and its numbers are the ones in §15 and §15.1. The fixed split is kept as extra evidence that the method generalises, and as the reason to start a new run each term instead of reusing an old one.

---

## 16. Limits, said plainly

1. **No new students in this run.** The file has no starter after Spring 2025, and no intake number exists. First-year courses (ENGL 101, MATH 111, CSCI 102, …) are therefore low on purpose. They are not a prediction that nobody comes.
2. **Courses that ran with 1–4 students** are usually missed by design.
3. **Electives and general education are hard.** Students fill boxes off their sheet position. Trust group totals more than single elective courses.
4. **Survivorship bias.** The file has no graduates and no dismissed students, so "continuation" only learns breaks, not drop-outs.
5. **Track and paths are inferred** from the courses taken. There is no official record of them.
6. **Known issue, fix planned after the demo.** Raising a credit threshold, for example CSCI 495 from 99 to 120, can *raise* the forecast through the "without the prerequisite" source. Don't change a threshold during a demo, or switch that source off first.
7. **The bias target is not met** (about 10% low).
8. **Not reviewed:** Ayman has not reviewed the engine or its three changes to the locked rules: the headcount is the mean of draws; sections use P80; there are two extra sources outside the old rules. Omar approved them on 2026-12-20.
9. **The forecast reads nothing after the cutoff.** An automated test proves the numbers are identical with every later term deleted (`--leak-check`).

---

## 17. Glossary

| Term | Meaning |
|---|---|
| **Draw** | One simulated version of next term |
| **Headcount** | Mean seats of a course over the 1,000 draws |
| **P80** | 80th percentile: in 80% of the draws the course needs this many seats or fewer. Sections are sized on it |
| **Likely range** | 10th to 90th percentile of the widened draws |
| **Seat error (WAPE)** | Weighted absolute percentage error: total absolute seat error ÷ total actual seats. 30% means 30 seats off per 100 registered |
| **Accuracy score** | 100% − seat error. Weighted by seats, so big courses count more |
| **Bias** | (forecast − actual) ÷ actual, in percent. Negative means too low |
| **Lag** | How far a sheet course is from the student's current position (behind, on time, ahead) |
| **Box** | An elective or general-education slot on the sheet, filled by any course of its pool |
| **Cutoff** | The last term whose grades the forecast may read |
| **Seed** | The fixed start of the random numbers, so a run can be reproduced exactly |

## 18. Where it lives in the code (for the team)

| Step | File | Function |
|---|---|---|
| Run entry, engine choice, storing rows | `src/services/forecastRulesEngine.service.js` | `createForecastRun` |
| Prediction entry, blank-grade cutoff | `src/services/forecastPredict.service.js` | `predictForRun` |
| Loading the data | same | `loadPredictData` |
| Snapshot | same | `stateOf`, `templateFor` |
| Learning | same | `train`, `trainPass`, `starterRates` |
| Candidates, offered rule | same | `candidatesFor`, `offeredIn` |
| Level check | same | `calibrationRatios` |
| Simulation loop | same | `predictTerm` |
| Range widening | same | `backcastResiduals`, `quantile` |
| Settings | same | `PREDICT_SETTINGS` |
| Credit limits, sections | `src/services/forecastRulesEngine.utils.js` | `matchCreditLimit`, `calculateImpliedSections` |
| Reads and CSV | `src/services/forecastRunReads.service.js` | |
| Backtest | `scripts/forecast-v5-backtest.js` | `npm run forecast:v5-backtest` |

Figures: `docs/forecast-explained/`. The diagram sources are the `.mmd` files and the chart sources are the `.svg` files. Their numbers come from runs `8f769b5e` (Spring 2027) and `8a653f2d` (Fall 2026) and from re-score #3 in `docs/forecast-core-logic-v5.md`.
