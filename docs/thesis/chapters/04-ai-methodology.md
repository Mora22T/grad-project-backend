# Chapter 4: AI Integration and Methodology

This chapter describes the intelligence of the system: the forecasting method that estimates demand, and the explanation layer that was designed to describe it. It explains why each is needed, defines the inputs and outputs, describes the data and its preparation, and presents the method, the evaluation protocol and the measured results, including the variants that were tried and rejected. It closes with the limitations of the work and the responsible-use considerations. One point is stated here at the start because it governs the chapter: the forecast is computed by a deterministic rule-based engine and is implemented and evaluated, while the retrieval-augmented explanation layer is designed but not implemented.

## 4.1 Introduction

The project had two intelligent components in its plan. The first is the forecasting engine, which turns student records and program rules into expected headcounts. It is implemented in the Node.js server and it is the component that the evaluation in this chapter measures. The second is an explanation service that retrieves passages of the bylaws and the forecast evidence and generates a short explanation for the coordinator. It exists as a design and an interface contract, and its implementation remains future work. Keeping these two apart is deliberate: the explanation service may describe a number but may never compute one.

## 4.2 Role of AI in the System

The forecast is the part of the system that decides what the numbers are, so the choice of method matters. A purely statistical or machine-learning model of enrollment, of the kind studied in the literature, learns from several years of how students actually registered [@shao2022; @khan2024]. Three facts about this project made that approach unsuitable as the primary method. First, the only data available is one registration extract, without a multi-year history of registration behaviour that a model could be trained and validated on. Second, much of what determines demand is not behaviour but rule: a student cannot take a course whose prerequisite is not passed, cannot exceed the credit cap of the term, and follows a fixed study-plan sheet. A learned model would have to rediscover these rules approximately, while the engine can apply them exactly. Third, the coordinator must defend the numbers, so each probability has to be traceable to a cause, which is what explainability research asks of systems whose reasoning would otherwise be hidden [@guidotti2018].

The engine therefore combines exact rules for what is possible with simple historical rates for what is uncertain, such as the share of students who fail a course they are taking now. This is a statistical estimator in the sense described by Hyndman and Athanasopoulos, where a quantity is estimated from past observations [@hyndman2021], applied only where the rules leave real uncertainty. The explanation layer is where a language model would add value, because turning rule identifiers and bylaw clauses into a readable sentence is a language task. The human-AI guidelines of Amershi and colleagues, which call for making clear what a system can do and for supporting correction when it is wrong, shaped the rule that a person approves every decision and that the explanation is advisory [@amershi2019].

## 4.3 AI Problem Definition

**Forecasting.** The input is a target term, an information-cutoff term earlier than the target, the student record up to the cutoff, and the reference data of the bylaws. The output, for each course offered in the target term, is the expected headcount, the implied number of lecture, tutorial and lab sections, and a stored line for each student-course pair that contributed, giving the rule that set the probability. The task is to estimate, for every student and course, the probability that the student will take the course in the target term.

**Explanation (designed).** The input is one stored forecast row with its lines and a question of at most 500 characters. The output is a short explanation with the bylaw passages it relied on. The service has no access to anything except what the Node server passes it and the passages it retrieves.

## 4.4 Dataset Description

The dataset is the registrar's registration extract, provided in anonymized form: the student identifiers were encrypted by the data owner, so an identifier carries no meaning, and the file was never committed to the repository. {tbl:dataset} summarizes it.

Table: {tbl:dataset} Dataset description

| Property | Value |
|---|---|
| Source | Registration extract of the program, anonymized by the data owner |
| Rows | 70,357 course rows (one per course component) |
| Students | 1,005, of whom 726 are Computer Science students (725 Computer Science and 1 Big Data and Data Science); the rest are Artificial Intelligence (187) and Biomedical Informatics (92) students, loaded but excluded from the forecast |
| Period | Terms from 2016 to 2026 (31 terms), cohorts 2016 to 2025 |
| Grades | Letters only (A+ to D, P, TR, F, W, WP, WF, I, or blank); no percentages |
| After loading | 31,125 enrollments: one per student, course and term, with 21,606 passed, 3,987 active, 3,428 withdrawn, 1,625 failed and 479 unresolved |
| Bylaw of the 726 students | All 726 are on the old bylaw; the extract contains no student confirmed on the 2025 bylaw |

{fig:chart-students} and {fig:chart-tracks} show who is in the extract and which track each Computer Science student was inferred to follow, and {fig:chart-outcomes} shows what happened to the 31,125 loaded enrollments.

![{fig:chart-students} Students in the registration extract by program](figures/chart-students.png)

![{fig:chart-tracks} Inferred track of the 726 Computer Science students](figures/chart-tracks.png)

![{fig:chart-outcomes} Enrollment outcomes after loading](figures/chart-outcomes.png)

Two properties shape the method. The grades are letters, so the pass tests that the bylaws state in percentages cannot be applied, and a letter mapping is used instead. And there is no record of what students wanted but could not register for, so the data shows demand only as far as it was met.

## 4.5 Data Preprocessing

The import turns the extract into the student record. {tbl:preprocessing} lists the steps.

Table: {tbl:preprocessing} Preprocessing steps

| Step | Rule | Effect on the data |
|---|---|---|
| One enrollment per course and term | The file has one row per component; the best grade of the rows is kept | 38,411 course-term rows from the extract; 332 had several grades and are flagged |
| Course matching | The part of the code before "/" is normalized; a code is matched inside the student's own bylaw only; known same-course pairs map to the sheet code | 31,125 matched; 7,286 skipped, of which 2,227 belong to Computer Science students and are recorded as issues |
| Letter to attempt state | A+ to D, P, TR give passed; F failed; W, WP, WF withdrawn; I unresolved; blank in the latest term active; blank earlier unresolved | Every enrollment has a state the engine can read |
| Bylaw of a student | Taken from the earliest semester in the file: 2024 or earlier is the old bylaw | All 726 students on the old bylaw |
| Track | Inferred from the elective courses taken: only Media courses gives Media, only Big Data gives Big Data, both give General, none gives no track | 268 Big Data, 53 General, 37 Media, 368 none |
| Entry paths | English intensive or regular, and mathematics pre-calculus or calculus, inferred from the placement courses taken | 692 of 726 students have both paths |
| Repeated courses | The highest grade counts for the CGPA, as confirmed by the program | One shared function used by the student record and the engine |

The skipped courses are not guessed. They are listed in the import issues, and the largest groups (ARTS201 with 498 rows, ARTS205 with 407 and PSCI201 with 120) are open data gaps, because the credits they carry are not counted until the program says which course they are.

## 4.6 Model Selection

The engine applies eight ordered rules to every student-course pair; the first rule that matches decides. {tbl:rules} gives them.

Table: {tbl:rules} The ordered forecast rules

| Rule | Situation | Probability p |
|---|---|---|
| 0 | An elective slot whose course the student has not chosen | 0, not stored |
| 1 | The offering pattern is known and the course is not offered in the target term type | 0, stored |
| 2 | The course is already passed | 0, or the past repeat rate when there are at least 30 prior attempts (old bylaw), else 0; unresolved under the 2025 bylaw |
| 3 | A required prerequisite was failed and that attempt is not in progress | 0, stored |
| 4 | The student is taking the course now and the target is the next term (old bylaw) | The historical fail rate of the course, if at least 30 prior attempts |
| 5 | The student is eligible now and the official sheet places the course in the target term | 1 |
| 6 | The course becomes available only if the prerequisites now in progress are passed (old bylaw) | Product of the historical pass rates in an AND group; one minus the product of the complements across OR groups |
| 7 | Anything else | 0, not stored |

The probabilities of rules 4 and 6 are rates computed from the program's own history, counted over the attempts of the same course before the cutoff, with withdrawn and incomplete attempts counted as attempts. The threshold of 30 prior attempts is a project choice, not a university rule: below it the engine does not use a rate. After the rules, a credit-cap walk goes through a student's candidate courses in the official sheet order and trims what exceeds the cap that applies to the student's bylaw, CGPA and term, with a separate allowance for a student who is graduating. The headcount of a course is the unrounded sum of the remaining probabilities, and the implied sections of each component are the ceiling of the headcount divided by the class size.

Candidates come from the student's sheet for the target term. Two refinements were added during the project and are evaluated in Section 4.10. A student with no track uses the General template, because until the elective courses begin in the third year all students share one sheet. And a course from the previous study year that the student failed or withdrew from, and has not passed, is also a candidate in the same term type, because otherwise a student who is behind adds no demand for the courses they still owe.

## 4.7 Proposed AI Model and Pipeline

{fig:activity-forecast} in Chapter 3 shows the pipeline for one student and one course. The pipeline for a run is: read the students, their attempts and the reference data up to the cutoff; for each student, build the candidate courses; evaluate rules 0 to 7 for each; walk the credit cap; sum the probabilities per course; compute implied sections; and write all rows in one transaction. The forecast is reproducible: a second run with the same inputs reproduces every course row, which is checked by an automated test.

**Update (2026-12-20).** The pipeline above is the first engine. Core logic v5 replaces its last steps, the sum of probabilities and the sections from the headcount; Section 4.10.1 describes it.

## 4.8 Training Methodology

The forecasting engine is not trained. It has no learned parameters; its behaviour is set by the reference data, the rules and four configured values: the class sizes (lecture 60, tutorial 30, computing lab 30, physics and circuits labs 15, all provisional until the program confirms them), the threshold of 30 prior attempts for using a rate, the credit caps stored for each bylaw, and the information cutoff chosen for the run. Because nothing is fitted to the registrations, there is no training set, and the registrations of the target term can serve as an unseen measurement. The only tuning that took place is the choice between rule variants in Section 4.10, which was made by comparing them on the target term and is therefore a limitation of the evaluation, discussed in Section 4.12.

## 4.9 Evaluation Metrics

The first engine is evaluated on one target term, Fall 2026, with Summer 2026 as the cutoff. The delivered engine is scored on five replayed terms by the procedure of Section 4.10.1. The reference is the number of active Computer Science students registered for each course in Fall 2026 in the same extract, which are the rows with a blank grade in the latest term. The engine reads only rows up to the cutoff, so the registrations are not an input. Four measures are used, each over the courses where the forecast or the registrations are not zero.

- **Total.** The sum of forecast headcounts against the sum of registrations.
- **WAPE.** The weighted absolute percentage error, the sum of the absolute differences divided by the sum of registrations. Lower is better, and zero is a perfect match.
- **MAE.** The mean absolute difference per course, in students.
- **Section agreement.** For each course with a lecture, whether the implied lecture sections equal those that the registrations would need at the same class size, and whether they are within one section.

Precision, recall and F1 are not used, because the output is a count, not a classification. No percentage accuracy is claimed, because the registrations are a reference, not a truth: they include students who are off their plan, and they reflect only demand that was met.

## 4.10 Experimental Results

This section reports the first engine, measured on 2026-12-05; Section 4.10.1 reports the delivered engine, whose results are the headline. Five variants of the candidate rule were measured on a copy of the database on 2026-12-05. {tbl:variants} lists them, and {fig:chart-wape} shows the error of each. V0 is the engine after the null-track and summer-position corrections and before the carry-over refinement. V1 to V4 add the carry-over of courses that the student has not passed, with different limits.

Table: {tbl:variants} Results of the rule variants on Fall 2026 (2,274 students registered in the reference)

| Variant | Candidates added to the sheet | Forecast total | MAE | WAPE |
|---|---|---|---|---|
| V0 | None (no carry-over) | 1,535 | 41.2 | 0.561 |
| V1 | Unpassed courses of all earlier years, including never attempted | 3,268 | 65.3 | 0.919 |
| V2 | Failed or withdrawn courses of all earlier years | 2,266 | 39.2 | 0.551 |
| V3 | Failed or withdrawn courses of the previous two years | 2,022 | 36.3 | 0.511 |
| V4 (adopted) | Failed or withdrawn courses of the previous year | 1,796 | 35.2 | 0.495 |

![{fig:chart-wape} Weighted absolute error of the rule variants](figures/chart-wape.png)

The results are informative in both directions. V1 over-counts badly, because a student who never attempted an early course, for example through placement or a code that was not imported, is not owed that course; this is a negative result and the reason the rule requires an actual failed or withdrawn attempt. V2 matches the total almost exactly but lowers the weighted error only slightly, from 0.561 to 0.551, because much of the demand it adds falls on courses that the registrations do not show. V3 and V4 improve both measures, and V4, the narrowest, is the best, so it was adopted. Because the variant was chosen on the same term it is evaluated on, its error is an optimistic estimate.

The final run on the updated database, after the extract was re-imported, forecasts 1,790 against 2,274 registered, a WAPE of 0.496. Of the 22 courses with at least 20 registrations, 5 are within 25 percent of the registered number and 10 are within 50 percent. The measure that matters most to the coordinator is the number of sections. {tbl:percourse} lists selected courses, and across the 22 courses that have a lecture component and registrations, the implied lecture sections equal those the registrations would require in 15 courses and are within one section in 20 courses.

Table: {tbl:percourse} Forecast and registrations for selected courses, Fall 2026

| Course | Forecast | Registered | Comment |
|---|---|---|---|
| CSCI 311 | 204 | 228 | Close; same lecture sections (4) |
| CSCI 313 | 200 | 229 | Close; same lecture sections (4) |
| CSCI 322 | 201 | 221 | Close; same lecture sections (4) |
| CSCI 415 | 172 | 250 | Under; 3 sections against 5 |
| MATH 301 | 119 | 132 | Close; 2 sections against 3 |
| MATH 210 | 65 | 95 | Under; same lecture sections (2) |
| COMM 401 | 153 | 104 | Over; 19 of 104 registrants have fewer than the 67 credits the rule requires |
| NSCI 102 | 167 | 94 | Over; general-education choice (Section 4.12) |
| SSCI 101 | 134 | 37 | Over; general-education choice |
| CSCI 417 | 1 | 55 | Elective; no per-course demand by design |
| CSCI 495 | 54 | 256 | Under; credit rule and missing credits (Section 4.12) |

{fig:chart-percourse} puts the same courses side by side. The three Year 3 courses are close, the general-education and elective courses are off for the reasons given in the comments, and CSCI 495 is the largest gap.

![{fig:chart-percourse} Forecast and registrations for selected courses, Fall 2026](figures/chart-percourse.png)

The earlier state is useful as context. On 2026-12-01, before the null-track rule, 407 of the 726 students had no plan sheet and the forecast totalled about 500 for the same term. After the correction 661 of 726 had a sheet, and the 65 that still have none lack an English or mathematics path.

### 4.10.1 The delivered engine (core logic v5) and its backtest

**What changed.** For a run whose target is the term right after the newest registrations, the engine simulates the coming term of every computer-science student enrolled in the last regular term, 1,000 times, with a fixed seed (20261220). In each draw the courses a student is taking now are passed or failed at random, eligibility follows, each eligible course is drawn from a chance learned from past terms of the same season, and the credit cap is applied in sheet order. The headcount of a course is the mean of its seats over the draws, the likely range is the 10th to the 90th percentile, and the implied sections are sized on the 80th percentile, so that a bad draw does not leave students without a seat. The seats of each course are stored by source: on plan, behind plan, retake after a fail or withdrawal, prerequisite withdrawn with a WP, and two sources outside the original rules, students who register without the prerequisite passed and registrations above the credit cap, each with a switch the coordinator can turn off. The rule lines of the first engine are still stored as evidence. Where the history is too short (fewer than two terms of the same season with 20 students) a run keeps the earlier method. The project lead approved these changes to the locked rules on 2026-12-20; the team member responsible for the engine has not yet reviewed them.

**How it was measured.** Each target term was replayed through the same code a real run uses: on a copy of the real data, in a transaction that is rolled back, every later term is deleted and the grades of the newest registered term are blanked, as a coordinator sees them. The input is the actual number of new students of the term and no offering list; the reference is the registrations of computer-science students in the target term, and the baseline is the same term's seats a year earlier, on the same courses. Four targets were fixed before judging: (1) error at least 40% below the baseline; (2) implied lecture sections within one of those required, for at least 90% of courses; (3) pooled coverage of the registrations by the 80th percentile between 75% and 85%, with no term under 65%; (4) bias within 10% on the students enrolled the term before, in each term. Spring 2026 and Fall 2026 are the judged terms. Fall 2024 to Fall 2025 were used to tune. Fall 2023 and Spring 2024 are not prediction runs, because a real run keeps the earlier method there.

Table: {tbl:v5score} Backtest of the delivered engine through the production path (copy of the real data, 1,000 draws)

| Term | Role | Weighted error | Same term last year | Sections within one | P80 coverage | Bias, modelled students |
|---|---|---|---|---|---|---|
| Fall 2024 | Tuning | 0.236 | 0.507 | 93.3% | 0.733 | -8.6% |
| Spring 2025 | Tuning | 0.252 | 0.531 | 100% | 0.583 | -13.6% |
| Fall 2025 | Tuning | 0.326 | 0.792 | 95.9% | 0.694 | -11.5% |
| Spring 2026 | Judged | 0.296 | 0.841 | 96.1% | 0.780 | -11.4% |
| Fall 2026 | Judged | 0.264 | 0.740 | 96.1% | 0.780 | -9.9% |

**Result.** On the judged terms {tbl:v5score} meets targets 1 to 3: the error is 65% and 64% below the baseline, 96.1% of courses are within one section, and the 80th percentile covers the registrations for 78% of courses. Target 4 is not met: the bias is -11.4% and -9.9% (pooled -10.7%), so the forecast is about 10 to 11% low. That is three of four targets.

**How far to trust it.** The judged terms are held out by agreement, not untouched: a rule for courses with no history in their season was adopted after reading their misses, so the figures are best read as an upper bound. No summer term was backtested. The data holds no student who started after Spring 2025, so the backtest says nothing about how the forecast behaves when a new cohort arrives, and first-year courses need a number typed by the coordinator. The registrations of Spring 2027 do not exist yet and the doctors' own predictions for that term were not received, so a Spring 2027 forecast is an output, not a test result.

**A bug the first backtest could not see.** While the demonstration was being prepared on 2026-12-20, a Spring 2027 run whose cutoff term still had blank grades gave 3,616 seats and 92 lecture sections, against 2,985 and 80 for the correct run, about 21% too high. The blank term was being treated as final, so students taking a prerequisite never counted as eligible and students enrolled in a course were forecast to take it again. The first backtest could not see it because it hid grades in its own way and never ran the code that real runs use. The fault is fixed, a test covers it, the wrong run is labelled in the database, and the backtest now goes through the same code. The results above are from that corrected path. This is also why the coordinator stays the decision-maker.

## 4.11 AI Deployment and Integration with the System

The forecasting engine runs inside the Node.js server. A coordinator starts a run through the API, the engine reads the database, and the results are stored in the same transaction, so the engine needs no separate deployment.

The explanation layer is designed to run as a separate FastAPI service, as {fig:ai-design} shows. The Node server would call it with a service key and a timeout of 8 seconds, and the service would bind to the local interface only so that the browser can never reach it. It would embed the question and retrieve the most similar bylaw passages from a vector index in PostgreSQL [@pgvector], using sentence embeddings of the kind described in the literature [@reimers2019], and a language model would generate a short explanation from the retrieved passages and the forecast evidence passed by the server, following the retrieval-augmented pattern [@lewis2020]. The service would write no tables and compute no probability, headcount, eligibility, section or approval, and its answers would not be stored. The contract is fixed: a question of at most 500 characters, a request body of at most 64 kilobytes, and a response of text with the cited passages. The service, the embedding model choice, the bylaw corpus and the route in the Node server are not implemented. The coordinator page for the explanation exists in the interface and shows that it is not connected.

![{fig:ai-design} Designed explanation layer (not implemented)](figures/ai-design.png)

## 4.12 AI Limitations, Bias and Responsible Use

**Limitations of the forecast.** The measured gaps have four causes. First, a rule appears to disagree with practice: the 99 passed credits required for the senior project is not met by most of the students who registered for it, whose median in the data is 93 credits (98 if the skipped courses are counted at three credits each), and 19 of 104 registrants for the internship are below its 67-credit rule. Which rule the program applies is a question for the registrar, and the rule was not changed. Second, courses that the import could not match carry credits that are not counted. Third, an elective is modelled as one box with no per-course demand, and a general-education slot names one course while students choose among the pool, so per-course numbers for those courses cannot match; only totals can. Fourth, the probability of 1 for an eligible course on the sheet is an assumption that cannot be calibrated without a history of how students behaved when they could register freely.

**Limitations of the evaluation.** For the first engine of Section 4.10 there is one target term, one institution and no held-out period, the rule variant was selected on the term it is measured on, and the reference counts only demand that was met. No mean absolute error against a hidden semester is reported, because the registration history needed for it has not been provided. The class sizes are provisional. The delivered engine's backtest (Section 4.10.1) uses five replayed terms, two of them held out by agreement, still one institution and no summer term.

**Bias and fairness.** The forecast produces counts per course, not decisions about individual students, and no student is ranked or refused anything by it. The risk is aggregate: students on irregular paths, such as a reduced load, are not modelled, so a course that mainly serves them would be under-forecast. This is stated, and these students are left to the Phase 2 advising module. A second risk is data bias: the extract contains only demand that was met, so courses that were hard to register for look less wanted than they were.

**Privacy and responsible use.** Identifiers are anonymized by the data owner, the extract is kept outside the repository, an advisor sees only assigned students, and a student sees only their own record. A graduated or transferred student is excluded from the forecast and cannot sign in. The explanation layer, if built, is advisory: every decision is approved by a person, the approver is taken from the session, and the system never presents an explanation as the decision. The coordinator can see which rule produced each probability, so a forecast can be questioned and corrected.

## 4.13 Summary

The first forecast was a deterministic rule-based engine with historical rates where the rules leave uncertainty; measured on Fall 2026 it forecast 1,790 against 2,274 registered, a weighted error of 0.496, and implied the same number of lecture sections as the registrations require in 15 of 22 courses, within one section in 20. The engine delivered at the end, core logic v5, simulates each student's coming term with a fixed seed, takes the mean as the headcount and sizes sections on the 80th percentile. Replayed through the code real runs use, it has a weighted error of 0.296 and 0.264 on the two judged terms against 0.841 and 0.740 for last year's seats, meets three of four targets, and stays about 10 to 11% low. The variants that failed are reported, and the remaining gaps are traced to a credit rule that disagrees with practice, unmatched courses, the modelling of electives and an uncalibrated assumption. The explanation layer is designed but not implemented. The next chapter describes how the system was built and tested.
