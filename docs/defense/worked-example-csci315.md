# Worked example: how the engine reaches one course (CSCI 315, Spring 2027)

Purpose: explain the forecast engine on one course, from student groups to sections. Only course totals appear here. No student-level rows.

**Source of the numbers:** stored run `c0b62e1d` on the real database (made 2026-12-20, label `prediction v5; seed 20261220, 1000 draws; code 9e9a7de`), target Spring 2027, information cutoff Summer 2026, no expected intake, no offered list, both switches on. Recomputed on 2026-12-20 with the current code on a copy of the data (1,000 draws, same seed): identical to the cent, so the run reproduces.

**Do not use run `04f80315`** (cutoff Fall 2026, code `374d18a`): it was made before the cutoff fix below and shows CSCI 315 at 56 seats. Make a new Spring 2027 run with the current code for the live demo.

## 1. The engine in one paragraph (confirmed, `docs/forecast-io.md`)

For every computer-science student enrolled in the last regular term, the engine simulates the coming term 1,000 times. In each draw it first decides whether the courses the student is taking now are passed or failed, then which courses the student is eligible to take, then which ones the student actually registers for (chances learned from past terms of the same season), then it applies the credit cap in sheet order. The seats for a course in one draw are the number of students who ended up in it. Over the 1,000 draws we keep the mean (the headcount), the 10th and 90th percentile (the likely range) and the 80th percentile (P80, used for sections).

## 2. Where CSCI 315 sits

CSCI 315 is a Year 3, Spring course on all 12 study-plan sheets (checked in the database). In Spring 2027 the students on plan for it are the Fall 2024 starters. In the data, 281 computer-science students started in Fall 2024 (379 across all programs, which the forecast does not cover); 269 of them were enrolled in Fall 2026 and 267 have no CSCI 315 attempt yet (aggregate counts). The 169 on-plan seats are 63% of those 267. The rest are not expected to take it this term (a failed or withdrawn prerequisite, not registering, or the credit cap); the split was not traced student by student.

## 3. CSCI 315 in this run

| Where the demand comes from | Seats |
|---|---|
| On plan: the sheet course for their year | 169.30 |
| Behind plan: owed from an earlier year | 33.60 |
| Prerequisite withdrawn with WP | 22.71 |
| Retake after a fail or withdrawal | 7.06 |
| Registered without the prerequisite passed | 2.49 |
| Registered above the credit cap (exceptions or swaps) | 1.35 |
| Repeat of a passed course to improve the grade | 0.68 |
| **Expected headcount (mean over the draws)** | **237.19** |

The groups add up to the headcount (checked: 169.30 + 33.60 + 22.71 + 7.06 + 2.49 + 1.35 + 0.68 = 237.19). On plan is 71% of it.

| Measure of the 1,000 draws | Seats |
|---|---|
| 10th percentile (low end of the likely range) | 150.38 |
| Mean (headcount) | 237.19 |
| 80th percentile (P80, sizes the sections) | 283.85 |
| 90th percentile (high end of the likely range) | 302.04 |

## 4. From seats to sections

Sections are sized on P80, not on the mean, so a bad draw does not leave students without a seat. Lecture class size is 60 (provisional, doctor to confirm): `ceil(283.85 / 60) = 5` lecture sections. On the mean it would be `ceil(237.19 / 60) = 4`. The coordinator decides what to open; the engine only suggests.

## 5. If they ask why the range is that wide

The range is the 10th to 90th percentile of the simulated seats, widened by how far the method was off on the last two terms it could check. It is 63% to 127% of the mean here. P80 is 20% above the mean. Whether the width is right is measured, not argued: on the two judged terms, the actual seats stayed at or below P80 for 78% of courses (target 75 to 85%). That figure is held out by agreement, not untouched. The range itself was not scored separately in this round.

## 6. What to say, and what not to say

- **Say:** the number is made of named groups, so the coordinator can see why it is what it is.
- **Do not say:** that 237 is a prediction of exactly 237 students, or that it was checked against Spring 2027 registrations (none exist yet, and the doctors' own Spring 2027 numbers were never received).
- **Say if asked:** an earlier run of this term gave this course 56 seats. That was a bug, found and fixed on 2026-12-20: a cutoff term whose grades are still blank was treated as final, so students taking a prerequisite right now never counted as eligible, and students enrolled in Year 3 Fall courses were forecast to take them again. The fix and a test are in the repository.
