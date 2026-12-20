# Worked example: how the engine reaches one course (CSCI 315, Spring 2027)

Purpose: explain the forecast engine on one course, from student groups to sections. Only course totals appear here. No student-level rows.

**Source of the numbers:** stored run `04f80315` on the real database, made 2026-12-20 18:24, label `prediction v5; seed 20261220, 1000 draws; code 374d18a`. Target term Spring 2027, information cutoff Fall 2026, no expected intake typed, no offered list, both switches on (confirmed: the label shows no switch note, `forecast_run_intake` has no row for it). A run reproduces itself: same data, same seed, same numbers.

## 1. The engine in one paragraph (confirmed, `docs/forecast-io.md`)

For every computer-science student enrolled in the last regular term, the engine simulates the coming term 1,000 times. In each draw it first decides whether the courses the student is taking now are passed or failed, then which courses the student is eligible to take, then which ones the student actually registers for (chances learned from past terms of the same season), then it applies the credit cap in sheet order. The seats for a course in one draw are the number of students who ended up in it. Over the 1,000 draws we keep the mean (the headcount), the 10th and 90th percentile (the likely range) and the 80th percentile (P80, used for sections).

## 2. CSCI 315 in this run

| Where the demand comes from | Seats |
|---|---|
| On plan: the sheet course for their year | 0 |
| Behind plan: owed from an earlier year | 38.95 |
| Retake after a fail or withdrawal | 5.84 |
| Prerequisite withdrawn with WP | 6.17 |
| Registered without the prerequisite passed | 3.50 |
| Registered above the credit cap (exceptions or swaps) | 0.96 |
| Repeat of a passed course to improve the grade | 0.61 |
| **Expected headcount (mean over the draws)** | **56.03** |

The groups add up to the headcount (38.95 + 5.84 + 6.17 + 3.50 + 0.96 + 0.61 = 56.03; checked).

Spread of the 1,000 draws:

| Measure | Seats |
|---|---|
| 10th percentile (low end of the likely range) | 35.03 |
| Mean (headcount) | 56.03 |
| 80th percentile (P80, sizes the sections) | 100.08 |
| 90th percentile (high end of the likely range) | 113.93 |

## 3. From seats to sections

Sections are sized on P80, not on the mean, so that a bad draw does not leave students without a seat. Lecture class size is 60 (provisional, doctor to confirm). `ceil(100.08 / 60) = 2` lecture sections, which is what the run stores. Sized on the mean it would be 1 (`ceil(56.03 / 60)`). The coordinator decides what to open; the engine only suggests.

## 4. What to say about it, and what not to say

- **Say:** the number is made of named groups of students, so the coordinator can see why it is what it is. 70% of it is students who are behind plan (38.95 of 56.03, about 70%).
- **Say:** the range is wide (35 to 114) because it reflects the real uncertainty about who registers.
- **Do not say:** that 56 is a prediction of exactly 56 students.
- **Open, not investigated:** the on-plan group is 0 in this run. An earlier run of the same term with cutoff Summer 2026 (`c0b62e1d`, code `9e9a7de`) gave this course 237 seats with 169 on plan. The two runs differ in the cutoff term (confirmed: Fall 2026 against Summer 2026). The likely reason is that students who took the course in Fall 2026 no longer owe it (assumption, not checked), and the size of the change was not checked course by course. If asked, say so. Do not present 56 as better than 237, or the other way round: there is no registration data for Spring 2027 to compare with, and the doctors' own Spring 2027 numbers were never received.
- **Context to keep:** the engine's accuracy on past terms is in `docs/forecast-core-logic-v5.md` and the BRIEF (§8). Do not quote a single-course error as evidence.
