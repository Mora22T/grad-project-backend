# Academic rules database — design document

This document is the relational design for the graduation project. It is the design agreed for Nile University, School of Information Technology and Computer Science.

It is not a dump of a live PostgreSQL database. No migrations were applied, and the git repository was left empty on purpose. Nothing below was counted from a running server. “Seeded” means the design says those rows are reference data. “Empty” means the design forbids rows until a later file arrives.

There are **22 core tables in Phase 1** (Senior Project I), plus three Phase 1 extension tables that sit outside the core (§19). Six core tables stay empty even after the reference data is typed in. The twenty-second core table is `placement`, a controlled lookup for placement-type requisites (§3). Twelve data gaps stay open. No official class size, no old/new course pair, and no student row is invented.

**Option C scope (aligned with the Senior Project I report):**

| Layer | Status |
|---|---|
| **Phase 1 core** | These 22 tables are the **designed** core for the deterministic offering forecast: baseline demand from official `plan_template` / `plan_slot` rows (not dynamic blocks), implied section counts on `offering_forecast`, and coordinator **opening** flags on `offering_decision`. **Not created in PostgreSQL yet.** |
| **Phase 1 extensions** | `app_user` (student signup and staff roles), `forecast_line` (the rule that set each student's p), and `source_passage` (bylaw text for the read-only retrieval explanation). Outside the 22-table core count; `app_user` is added first when implementation starts. See §19. **Update 2026-12-05:** `app_user` and `forecast_line` are built; `source_passage` is not (§19a). |
| **Phase 2** | The advising module, which starts after the offering module is finished: `student_plan`, `offering_block`, `block_membership`, `block_forecast_link`, `advising_case`, `advising_message`. **Designed continuation only** — see §20. Not part of the 22-table core count and not implemented. |

---

## 1. Database overview

The database holds two academic rule sets at the same time and does not mix them.

- The old Computer Science bylaw: 135 credits, pass at 50 percent, course codes such as `CSCI 207`.
- The 2025 school bylaw: 138 credits, 6 training credits outside the GPA, pass at 60 percent, course codes such as `CSC 101`.

A course belongs to one bylaw. `CSCI 305` and `CSC 221` are different rows. A plan template is an official path (track, English placement, math placement). It is not a student. A requisite is a course, a `standing_band` row, or a `placement` row. Same group number means AND. A different group number means OR.

**Update 2026-12-05:** the registration file is loaded (`npm run db:import`): `student` and `enrollment` hold the real extract (1,005 students; 31,000+ enrollments), `academic_term` has the terms in it, and forecasts and offering decisions are written by the app. `course_equivalence` is still empty (no pair confirmed). See §19a for the tables and columns added since this design.

**Update 2026-12-05:** the real extract has **letters only**, no percentages, so the pass test below cannot run on it. `attempt_state` comes from the letter mapping in the `enrollment` table (A+ to D, P, TR passed; F failed; W, WP, WF withdrawn; I unresolved; blank in the latest term active, blank earlier unresolved). The highest grade counts for CGPA (doctor, 2026-11-27). The percentage rule applies only once percentages exist. Passing is `percentage >= bylaw.pass_percentage` for that student’s bylaw, and, when the bylaw sets `final_exam_min_percentage`, also `final_exam_percentage >= final_exam_min_percentage`. It is not a global flag. Fifty-five percent passes the old bylaw and fails the 2025 bylaw. Under the 2025 bylaw, 70 percent overall with 25 percent of the final examination also fails.

---

## 2. Complete table catalog

### A. Bylaw / rule tables

**`bylaw`**
One official rule set. A student, a course, and a plan template each point at exactly one bylaw.

**`credit_limit`**
One registration cap or floor: term type, who it applies to, CGPA bounds, and the credit number. Several rows belong to one bylaw. The lowest matching priority wins. A null max means the article never stated the number.

**`grade_scale`**
The grade scale header for one bylaw. One bylaw has one scale.

**`grade_scale_entry`**
One letter on that scale: percentage bounds and grade points. Letters are not shared across bylaws.

**`standing_band`**
One academic level for one bylaw, defined by credits already passed. Both bylaws have four numbered bands (the old ones by team decision, 2026-11-27).

**`placement`**
One named placement or certificate prerequisite for one bylaw (for example high-school mathematics). Requisite rows of type `placement` point here instead of storing a free-text code.

### B. Course / curriculum tables

**`program`**
A degree program inside one bylaw. The old bylaw has Computer Science. The 2025 bylaw names four programs. Only Computer Science gets courses in the first seed.

**`track`**
A concentration inside a program. Old sheets cover Media and Big Data. The 2025 Computer Science bylaw names four tracks. A track may exist before any plan template does.

**`course`**
A course offering code inside one bylaw: title, credits, and three separate flags — whether the credits count toward the degree, toward the GPA, and toward the registration cap. Remedial and training courses are rows here. They are not a separate system.

**`course_component`**
Weekly lecture, tutorial, or lab hours for one course, and for a lab, which kind of lab it is. A component with zero hours is not stored. `max_students` exists and stays null.

**`course_equivalence`**
A claimed pair between an old-bylaw course and a 2025 course. The table exists so a confirmed pair has a place. It has no rows. Matching titles are not equivalences.

### C. Prerequisite tables

**`requisite`**
One requirement of one target course. The requirement is another course, a standing band, or a placement lookup row. Group number encodes AND and OR.

### D. Study plan template tables

**`plan_template`**
One official path: bylaw, program, track, English path, and math path. The eight spreadsheet sheets are eight **baseline plan templates** for Phase 1 planned demand; four more, for the old General track, are copies of the Big Data sheets (team decision, Omar, 2026-11-28). They are not Phase 2 **dynamic offering blocks**. These columns do not live on the student ID.

**`plan_slot`**
One position in a template: year, fall or spring, and either one course or one elective pool.

**`elective_pool`**
A set of courses from which a slot chooses a fixed count. “Choose one 3-credit elective” is a pool, not eight copied courses.

**`elective_pool_course`**
The junction between a pool and a course. This is the only pure many-to-many in the schema.

### E. Student / academic record tables

**`student`**
The person, once the registration file exists. Cohort year is stored. Bylaw is stored as a foreign key, chosen from that year when the file is loaded. Track and placement are optional. They are not decoded from the ID.

**`academic_term`**
A real fall, spring, or summer in a given year. No historical years are invented in advance.

**`enrollment`**
One attempt of one student in one course in one term, with the course percentage and, for 2025 rows, the final-exam percentage. A repeat is a new row in a later term. The old attempt stays.

### F. Course offering tables

**`offering_forecast`**
A predicted headcount for one course in one target term from one forecast run, plus **implied** lecture, tutorial, and lab section counts calculated from team-stated class sizes (lecture 60, tutorial 30, physics or circuits lab 15, other Computer Science lab 30). The class sizes used are stored on the row. The row also records the method, the information cutoff, and why the headcount is incomplete, if it is. The formula does not read `course_component.max_students`.

**`offering_decision`**
The coordinator’s **opening decision** per component (lecture, tutorial, lab): a yes/no flag for whether to open that component for the term. It may differ from the implied counts on the linked forecast. Approval is a signed-in coordinator and a time. The coordinator does not type a section count in place of the formula.

### G. Data quality tables

**`data_gap`**
An open or resolved hole: missing number, conflicting sheet, or a table that is empty because nobody has confirmed the fact. It has no foreign keys, because the missing thing may not have a row to point at.

---

## 3. Complete column definitions

Conventions for every table:

- `id` is `bigint`, generated identity, primary key.
- `created_at` and `updated_at` are `timestamptz`, not null, default `now()`.
- Enum-like values are `varchar` plus a `CHECK`, not a PostgreSQL enum.
- `source_reference` is `text` on **reference and catalog tables** (bylaw, limits, courses, requisites, plan rows, and similar). It names the article or sheet cell the row was taken from. It is not on `student`, `enrollment`, or `offering_decision`. On `offering_forecast` it records the forecast method label (for example baseline Phase 1 rules and hidden-semester cutoff), not a bylaw article.

### `bylaw`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | Internal identifier |
| code | varchar(32) | NO | NO | — | YES | — | `old_cs` or `bylaw_2025` |
| name | varchar(200) | NO | NO | — | NO | — | Display name |
| description | text | YES | NO | — | NO | — | Short scope note |
| graduation_credits | integer | NO | NO | — | NO | — | Credits required to graduate. Check `> 0` |
| training_credits_excluded_from_gpa | integer | YES | NO | — | NO | — | Credits that do not enter the GPA. Check `>= 0` when set |
| pass_percentage | numeric(5,2) | NO | NO | — | NO | — | Minimum percentage to pass. Check `between 0 and 100` |
| final_exam_min_percentage | numeric(5,2) | YES | NO | — | NO | — | Minimum share of the final exam. Null when the bylaw does not state one. When set, check `between 0 and 100` |
| source_reference | text | NO | NO | — | NO | — | Where the numbers were read |
| created_at | timestamptz | NO | NO | — | NO | now() | Row creation |
| updated_at | timestamptz | NO | NO | — | NO | now() | Last change |

Designed seed:

| code | graduation_credits | training excluded from GPA | pass % | final exam min |
|---|---|---|---|---|
| old_cs | 135 | null | 50.00 | null |
| bylaw_2025 | 138 | 6 | 60.00 | 30.00 |

The old bylaw does not say that training is outside the GPA, and it does not state a final-exam floor. Those cells stay null.

### `credit_limit`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | Internal identifier |
| bylaw_id | bigint | NO | NO | bylaw.id | NO | — | Which rule set |
| term_type | varchar(16) | NO | NO | — | NO | — | `fall_spring` or `summer` |
| population | varchar(40) | NO | NO | — | NO | — | Who the row applies to. See check below |
| min_cgpa | numeric(4,2) | YES | NO | — | NO | — | Lower CGPA bound. Null means no lower bound |
| max_cgpa | numeric(4,2) | YES | NO | — | NO | — | Upper CGPA bound. Null means no upper bound |
| min_cgpa_inclusive | boolean | NO | NO | — | NO | false | Whether `min_cgpa` includes equality |
| max_cgpa_inclusive | boolean | NO | NO | — | NO | false | Whether `max_cgpa` includes equality |
| max_credits | integer | YES | NO | — | NO | — | Maximum credits. Null means the source never stated it |
| min_credits | integer | YES | NO | — | NO | — | Minimum credits. Null means this row sets no floor |
| priority | integer | NO | NO | — | with bylaw_id | — | Lowest number wins among matching rows. Unique `(bylaw_id, priority)` |
| source_reference | text | NO | NO | — | NO | — | Article the row was taken from |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Checks:

- `term_type in ('fall_spring', 'summer')`
- `population in ('default', 'past_first_year', 'first_semester', 'graduating', 'credits_remaining_below_minimum')`
- if both CGPA bounds are set, `min_cgpa < max_cgpa`
- `max_credits` is null or `>= 0`
- `min_credits` is null or `>= 0`

How a row matches a student for a **maximum**:

1. Term type matches.
2. If the row has CGPA bounds, the student’s CGPA falls inside them. A null student CGPA does not match a bounded row.
3. `population = 'default'`, or `population` equals the student’s situation.
4. `max_credits` is the value being sought (ignore rows that only set a minimum).
5. The matching row with the lowest `priority` wins.

The same steps apply to a **minimum**, using rows whose `min_credits` is not null.

A row with `population = 'credits_remaining_below_minimum'` and `min_credits` null means the fixed floor of 9 is waived. The number of credits left is a fact about that student, not a second constant.

#### Old bylaw rows

| priority | term | population | CGPA | max | min |
|---|---|---|---|---|---|
| 1 | fall_spring | graduating | any | null (credits still needed) | — |
| 2 | fall_spring | default | below 2.0 (max 2.0, not inclusive) | 13 | — |
| 3 | fall_spring | past_first_year | above 3.0 (min 3.0, not inclusive) | 21 | — |
| 4 | fall_spring | default | any CGPA not caught above | 19 | — |
| 5 | summer | graduating | any | 9 | — |
| 6 | summer | default | any | 7 | — |

Exactly 3.0 does **not** get 21. The article says above 3.0. A first-year student does **not** get 21, because that row also requires `past_first_year`.

Fall and spring: a graduating student takes the credits still needed to graduate, even above the cap and even below CGPA 2.0 (team decision (Omar, 2026-11-28); priority 1, before the CGPA-below-2.0 row: team decision (Omar, 2026-12-05)). The row has no maximum (null): the number is a fact about the student, and the forecast uses the remaining credits. On a database seeded before this row existed, seed 001 moves the five older rules down by one (parked on negative priorities first, as the 2025 swap below), so each keeps its id, and stops if the old rules are in any other order.

Summer: a graduating student may take 9 (priority 5, team decision, 2026-11-27); every other old-bylaw student 7 (priority 6). The graduating row comes first because the first matching row wins. Seed 001 moved the summer default row from priority 4 to 5 before it inserted the summer graduating row, so on a database seeded earlier the default row kept its id; both moved down by one more with the fall/spring graduating row.

The old bylaw does not define “first year”. **Team decision (Omar, 2026-11-28):** for both bylaws the first year is the student's first 2 regular (fall and spring) semesters; a student past them and above 3.0 matches priority 2 (21). The forecast counts a student with no semester history yet in `offering_forecast.first_year_undefined_student_count`, so the headcount is marked incomplete. (Before 2026-11-28 this text said the first year was undefined and priority 2 never matched.) Old Article 16 also requires the advisor’s approval for the 21-credit load. That approval belongs to the Phase 2 advising workflow and is not a column here.

#### 2025 bylaw rows

| priority | term | population | CGPA | max | min |
|---|---|---|---|---|---|
| 1 | fall_spring | first_semester | any, including unknown | 18 | — |
| 2 | fall_spring | graduating | any | 21 | — |
| 3 | fall_spring | default | at least 3.3 (min 3.3, inclusive) | 21 | — |
| 4 | fall_spring | default | below 2.0 | 12 | — |
| 5 | fall_spring | default | at least 2.0 and below 3.0 | 18 | — |
| 6 | fall_spring | default | at least 3.0 and below 3.3 | 21 | — |
| 7 | fall_spring | default | any not caught above | — | 9 |
| 8 | fall_spring | credits_remaining_below_minimum | any | — | null (floor waived) |
| 9 | summer | graduating | any | 9 | — |
| 10 | summer | default | any | 6 | — |

Priority 6 was an open gap (the article skips this band); its maximum is 21 by team decision, 2026-11-27, after the first semester (a first-semester student matches priority 1 first). A graduating student inside that band matches priority 2 first and also receives 21.

The graduating allowance wins over the low-GPA cap (team decision, BRIEF.md §6, 2026-11-27, and Omar, 2026-11-28; data gap `credit_cap_low_gpa_vs_graduating`, resolved): a graduating student below 2.0 matches priority 2 (21) before priority 4 (12). Until that decision the low-GPA row was priority 2 and the graduating row priority 4; seed 001 swapped the two rows, and each kept its id. The old bylaw has the same order: its fall/spring graduating row (priority 1, no maximum) comes before its CGPA-below-2.0 row (priority 2, 13).

### `grade_scale`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| bylaw_id | bigint | NO | NO | bylaw.id | YES | — | One scale per bylaw |
| source_reference | text | NO | NO | — | NO | — | Grade article, not the transfer-conversion article |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

### `grade_scale_entry`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| grade_scale_id | bigint | NO | NO | grade_scale.id | NO | — | |
| letter | varchar(4) | NO | NO | — | with scale | — | `A+`, `A`, `F`, and the rest. Unique `(grade_scale_id, letter)` |
| min_percentage | numeric(5,2) | YES | NO | — | NO | — | Lower bound. Null only if the article has no lower bound. When set, check `between 0 and 100` |
| max_percentage | numeric(5,2) | YES | NO | — | NO | — | Upper bound. When set, check `between 0 and 100` |
| min_inclusive | boolean | NO | NO | — | NO | true | |
| max_inclusive | boolean | NO | NO | — | NO | false | The top band of the scale is the inclusive 100 |
| grade_points | numeric(3,2) | NO | NO | — | NO | — | Points per credit hour |
| source_reference | text | NO | NO | — | NO | — | Same grade article as the parent scale |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Pass or fail does **not** live on this row. See section 7.

The 2025 transfer table (the article that converts grades from other universities) is not this table.

Designed seed, transcribed from old Article 21 and 2025 Article 17 (the same values as Appendix E of the report). Each band includes its lower bound and excludes its upper bound, except the top band, which includes 100. The F band has no lower bound in either article, so `min_percentage` is null.

| letter | grade_points | old bylaw (Art. 21) | 2025 bylaw (Art. 17) |
|---|---|---|---|
| A+ | 4.00 | 97–100 | 97–100 |
| A | 4.00 | 90 to below 97 | 93 to below 97 |
| A− | 3.70 | 85 to below 90 | 89 to below 93 |
| B+ | 3.30 | 80 to below 85 | 84 to below 89 |
| B | 3.00 | 75 to below 80 | 80 to below 84 |
| B− | 2.70 | 70 to below 75 | 76 to below 80 |
| C+ | 2.30 | 65 to below 70 | 73 to below 76 |
| C | 2.00 | 62 to below 65 | 70 to below 73 |
| C− | 1.70 | 58 to below 62 | 67 to below 70 |
| D+ | 1.30 | 55 to below 58 | 64 to below 67 |
| D | 1.00 | 50 to below 55 | 60 to below 64 |
| F | 0.00 | below 50 | below 60 |

Several 2025 percentage lines are split across the PDF text, so both scales are re-checked against the original PDFs when the rows are seeded. If the PDF disagrees, the PDF wins. The lowest passing band of each scale (D) starts at that bylaw’s `pass_percentage`, which is a useful seed check.

### `standing_band`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| bylaw_id | bigint | NO | NO | bylaw.id | NO | — | |
| level | varchar(16) | NO | NO | — | with bylaw | — | `freshman`, `sophomore`, `junior`, `senior`. Unique `(bylaw_id, level)` |
| min_credits_passed | integer | YES | NO | — | NO | — | Inclusive lower bound. Null means the number was not in the source |
| max_credits_passed | integer | YES | NO | — | NO | — | Exclusive upper bound. Null means no upper bound |
| source_reference | text | NO | NO | — | NO | — | |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

2025 seed (2025 bylaw, Article 20):

| level | min (inclusive) | max (exclusive) |
|---|---|---|
| freshman | 0 | 27 |
| sophomore | 27 | 62 |
| junior | 62 | 96 |
| senior | 96 | null |

Old seed (Article 24 numbers, applied by team decision, 2026-11-27):

| level | min (inclusive) | max (exclusive) |
|---|---|---|
| freshman | 0 | 36 |
| sophomore | 36 | 71 |
| junior | 71 | 106 |
| senior | 106 | null |

That is freshman 0–35, sophomore 36–70, junior 71–105, senior 106+ passed credits. Before this decision the old seed had only a `senior` row with a null minimum, for the study-plan phrase “Senior Standing”, which carries no number. No old requisite uses a standing band now: the courses that said “Senior Standing” use credit minimums (§10).

### `placement`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| bylaw_id | bigint | NO | NO | bylaw.id | NO | — | Same bylaw as the courses that may require this placement |
| code | varchar(64) | NO | NO | — | with bylaw | — | Stable key, for example `high_school_math`. Unique `(bylaw_id, code)` |
| name | varchar(200) | NO | NO | — | NO | — | Display label |
| source_reference | text | NO | NO | — | NO | — | Bylaw table or certificate wording |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Designed seed (2025 bylaw only, from prerequisite tables that cite the school certificate rather than a catalog course):

| code | name |
|---|---|
| high_school_math | High-school mathematics (certificate prerequisite) |

The old bylaw sheets in hand do not use placement-type requisites; no old `placement` rows are designed yet.

### `program`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| bylaw_id | bigint | NO | NO | bylaw.id | NO | — | |
| code | varchar(16) | NO | NO | — | with bylaw | — | Unique `(bylaw_id, code)` |
| name | varchar(200) | NO | NO | — | NO | — | |
| source_reference | text | NO | NO | — | NO | — | |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Designed names: old `CS`. New `CS`, `AI`, `BMD`, `CSEC`. Only old and new Computer Science receive courses.

### `track`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| program_id | bigint | NO | NO | program.id | NO | — | |
| code | varchar(32) | NO | NO | — | with program | — | Unique `(program_id, code)` |
| name | varchar(200) | NO | NO | — | NO | — | |
| source_reference | text | NO | NO | — | NO | — | |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Old Computer Science tracks that the sheets actually use: Media, Big Data. The old bylaw also names a General track (sample plan p.28, elective list p.30), seeded as `general`. The spreadsheet has no General sheet; by team decision (Omar, 2026-11-28) it has the pool "General track elective" (the 15 courses of pp.21-22 and p.30) and 4 plan templates copied from the Big Data sheets, with the 3 Big Data track boxes replaced by 3 general boxes in their places (1 in Year 3 Spring, 2 in Year 4 Spring; 9 credits, team decision (Omar, 2026-12-01)), so each general plan stores 135 credits like its Big Data sheet. That copy is a team choice, not a source: data gap `old_general_track_big_data_copy`. The bylaw's general list asks for 12 credit hours (pp.21-22, p.30), not 9: open data gap `old_general_track_elective_credits`, until the doctor confirms.

2025 Computer Science tracks named in the bylaw, with no spreadsheet templates yet: Data Engineering and Analytics, Media Informatics, Software Engineering, Quantum Computing.

### `course`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| bylaw_id | bigint | NO | NO | bylaw.id | NO | — | Exactly one bylaw |
| code | varchar(32) | NO | NO | — | with bylaw | — | Unique `(bylaw_id, code)` after trimming. Not unique across bylaws |
| title | varchar(300) | NO | NO | — | NO | — | |
| credits | integer | NO | NO | — | NO | — | Check `>= 0`. Zero is allowed |
| counts_toward_degree | boolean | YES | NO | — | NO | — | Whether the credits count toward the graduation total. Null means the source did not say |
| counts_in_gpa | boolean | YES | NO | — | NO | — | Whether credits enter the GPA. Null means the source did not say |
| counts_toward_registration_cap | boolean | YES | NO | — | NO | — | Whether the course consumes the term registration cap. Null means the source did not say; no seeded course has a null since the team decisions of 2026-11-28 |
| min_students_to_open | integer | YES | NO | — | NO | null | Minimum headcount to open a section. **Designed null** — no NU policy yet |
| max_attempts | integer | YES | NO | — | NO | null | Maximum attempts. **Designed null** — no bylaw rule stated |
| source_reference | text | NO | NO | — | NO | — | Sheet name or bylaw table |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

The three flags are kept separate because the sources treat them separately. One cannot be inferred from another.

| Course kind | counts_toward_degree | counts_in_gpa | counts_toward_registration_cap |
|---|---|---|---|
| Ordinary course, both bylaws | true | true | true |
| `ENGL 001`, `Math 100` (old, 0 credits; `MATH 100` is also the course table's `MATH 001`, one course: team decision (Omar, 2026-11-29)) | false | false | true (adds 0 credits) |
| 2025 training courses | true (part of the 138) | false (2025 Art. 36: the 6 training credits stay out of the GPA) | true (team decision, provisional) |
| Old internship courses `COMM 401`, `CSCI 490` | true (part of the 135, old Art. 17) | true | true (team decision, provisional) |
| Old workbook-only codes `CSCI 112`, `CSCI 102`, `CSCI 208`, `CSCI 305`, `ECEN 101C`, `PHYS 101C`, `SSCI 105` | true (team decision 2026-11-28) | true (team decision 2026-11-27) | true (team decision 2026-11-28) |

The old bylaw states no exclusion from the GPA, and its internship and training credits are part of the 135-credit total. The design therefore treats the two old internship courses as counting toward the GPA; this is the reading the report uses. Neither bylaw says whether internship and training consume the registration cap (Nile ask 6); the team decided that they do in both bylaws (BRIEF.md §6, 2026-11-27), provisional until the doctor confirms (Omar, 2026-11-28). The 7 workbook-only codes are official (Omar, 2026-11-28), so they get the ordinary flags; six of them are the same course as a table twin (CSCI 102 / CSCI 201, CSCI 208 / CSCI 304, CSCI 305 / CSCI 404, ECEN 101C / ECEN 101, PHYS 101C / PHYS 101, SSCI 105 / SSCI 301), and CSCI 112 has none. No seeded course has a null flag now; §17a still describes how the forecast handles a null cap flag (for example after an admin edit).

### `course_component`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| course_id | bigint | NO | NO | course.id | NO | — | |
| component_type | varchar(16) | NO | NO | — | with course | — | `lecture`, `tutorial`, or `lab`. Unique `(course_id, component_type)` |
| weekly_contact_hours | integer | NO | NO | — | NO | — | Check `> 0`. Zero hours means no row |
| lab_kind | varchar(24) | YES | NO | — | NO | — | `physics_circuits` or `computing`. Set only when `component_type = 'lab'`. Chooses the team class size (15 or 30) |
| max_students | integer | YES | NO | — | NO | null | Seat capacity. No source states it. Stays null |
| source_reference | text | NO | NO | — | NO | — | 2025 course table |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Check: `lab_kind` is set exactly when `component_type = 'lab'`. The kind is a team classification: labs of physics and circuits courses (for example `PHYS` and `ECEN` codes) are `physics_circuits`, and every other Computer Science lab is `computing`. It is not bylaw text.

There is no check that forces `max_students` to stay null forever. When the university states a class size, the column can be filled. Until then every row is null, and nothing computes sections from it.

Old courses do not get component rows. The spreadsheet has credits, not weekly hours. As a result, an old-bylaw course gets a headcount but **no implied sections**: its three implied columns on `offering_forecast` stay null until its components are known (data gap “old weekly hours”). The coordinator still records an opening decision for it.

`CSC 101`, from the 2025 table already read: lecture 2, tutorial 2, lab 1. Confirm those three numbers against the PDF again at seed time. If the PDF disagrees, the PDF wins.

### `requisite`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| course_id | bigint | NO | NO | course.id | NO | — | The course the student wants |
| group_number | integer | NO | NO | — | NO | — | Check `> 0`. Same number = AND. Different numbers = OR |
| requisite_type | varchar(16) | NO | NO | — | NO | — | `course`, `standing`, or `placement` |
| required_course_id | bigint | YES | NO | course.id | NO | — | Set only when type is `course` |
| standing_band_id | bigint | YES | NO | standing_band.id | NO | — | Set only when type is `standing`. Must belong to the **same bylaw** as the target `course_id` (§15) |
| placement_id | bigint | YES | NO | placement.id | NO | — | Set only when type is `placement`. Must belong to the same bylaw as the target course |
| source_reference | text | NO | NO | — | NO | — | Sheet cell or bylaw line, after the cell was split by hand |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Checks (see §15 for SQL):

- `requisite_type in ('course', 'standing', 'placement')`
- Exactly one of `required_course_id`, `standing_band_id`, and `placement_id` is non-null, and it matches `requisite_type` (course / standing / placement respectively). The other two target columns are null.

Foreign keys prove the referenced course, band, or placement row exists. Same-bylaw alignment for courses and bands is enforced at seed review and by cross-bylaw triggers in §15 (Phase 1 migration sketches).

A cell whose only value is `#N/A` produces no row.

### `plan_template`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| bylaw_id | bigint | NO | NO | bylaw.id | NO | — | The templates in hand are the old bylaw |
| program_id | bigint | NO | NO | program.id | NO | — | Computer Science |
| track_id | bigint | NO | NO | track.id | NO | — | Media or Big Data for the eight sheets; General for the 4 copies |
| english_path | varchar(16) | NO | NO | — | NO | — | `intensive` or `english_1` |
| math_path | varchar(16) | NO | NO | — | NO | — | `precalculus` or `calculus_1` |
| source_sheet | varchar(64) | NO | NO | — | YES | — | Workbook sheet name, or a `*_General` name for the 4 General copies (not a workbook sheet) |
| source_reference | text | NO | NO | — | NO | — | Workbook identity |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Unique `(bylaw_id, track_id, english_path, math_path)`.

The eight sheet names:

| source_sheet | track | english_path | math_path |
|---|---|---|---|
| Science_Intensive_Media | Media | intensive | precalculus |
| Science_Intensive_bigdata | Big Data | intensive | precalculus |
| Science_ENGL1_Media | Media | english_1 | precalculus |
| Science_ENGL1_Bigdata | Big Data | english_1 | precalculus |
| Math_Intensive_Media | Media | intensive | calculus_1 |
| Math_Intensive_Bigdata | Big Data | intensive | calculus_1 |
| Math_ENGL1_Media | Media | english_1 | calculus_1 |
| Math_ENGL1_Bigdata | Big Data | english_1 | calculus_1 |

The 4 General templates (no sheet; copies of the Big Data sheet of the same pair, team decision 2026-11-28):

| source_sheet | track | english_path | math_path |
|---|---|---|---|
| Science_Intensive_General | General | intensive | precalculus |
| Science_ENGL1_General | General | english_1 | precalculus |
| Math_Intensive_General | General | intensive | calculus_1 |
| Math_ENGL1_General | General | english_1 | calculus_1 |

`Science_*` sheets start students in pre-calculus (`Math 100`). `Math_*` sheets start them in Calculus I. That naming is the workbook’s, and it is easy to misread. The `math_path` column is the explicit value.

A sheet whose semester grid is too shifted to trust does not get guessed slots. The template row can exist, and the bad region is a data gap.

### `plan_slot`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| plan_template_id | bigint | NO | NO | plan_template.id | NO | — | |
| study_year | integer | NO | NO | — | NO | — | 1 to 4 on these sheets. Check `between 1 and 6` so a later plan is not blocked |
| term_type | varchar(16) | NO | NO | — | NO | — | `fall` or `spring`. Summer is not a column of these grids |
| position | integer | NO | NO | — | NO | — | Order inside that term. Check `> 0` |
| course_id | bigint | YES | NO | course.id | NO | — | Set when the slot is a specific course |
| elective_pool_id | bigint | YES | NO | elective_pool.id | NO | — | Set when the slot is a choice |
| source_reference | text | NO | NO | — | NO | — | Sheet and cell |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Checks (see §15 for SQL):

- Unique `(plan_template_id, study_year, term_type, position)`
- Exactly one of `course_id` and `elective_pool_id` is set (XOR: one and only one non-null)

### `elective_pool`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| bylaw_id | bigint | NO | NO | bylaw.id | NO | — | |
| track_id | bigint | YES | NO | track.id | NO | — | Null when the pool is not track-specific |
| name | varchar(200) | NO | NO | — | NO | — | For example “Big Data technical elective” |
| choose_count | integer | NO | NO | — | NO | — | How many courses the slot takes. Check `> 0` |
| source_reference | text | NO | NO | — | NO | — | Map, sheet, or both |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Credits live on the course, not as a single pool-wide guess. The map’s “3 credit hours” is checked against each member course.

### `elective_pool_course`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| elective_pool_id | bigint | NO | YES | elective_pool.id | NO | — | |
| course_id | bigint | NO | YES | course.id | NO | — | Composite primary key |

No extra payload. If the map names a course the sheet does not, that course is not inserted “to be helpful.” The pool stays short, and `data_gap` records the conflict.

### `course_equivalence`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| old_course_id | bigint | NO | NO | course.id | NO | — | Must be an old-bylaw course. Enforced at seed review |
| new_course_id | bigint | NO | NO | course.id | NO | — | Must be a 2025 course |
| relation | varchar(32) | NO | NO | — | NO | — | `same_content`, `partial`, `related`. No `unconfirmed` row is inserted in place of a decision |
| source_reference | text | NO | NO | — | NO | — | Who confirmed it, and where |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Checks: `old_course_id <> new_course_id`. Unique `(old_course_id, new_course_id)`.

Designed row count: **0**.

### `student`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| university_id | varchar(32) | NO | NO | — | YES | — | The real ID. Not invented |
| cohort_year | integer | NO | NO | — | NO | — | Year of the student's earliest semester in the extract (Year, then SPRG < SUMMER < FALL; Omar, 2026-10-19), not from the ID. Check `between 1990 and 2100` (sane calendar range; tighten at load if the registrar states a narrower band) |
| bylaw_id | bigint | NO | NO | bylaw.id | NO | — | Set at load from the first semester (cohort rule below; Omar, 2026-11-27). Parked: a first semester of Spring 2025 stays `old_cs` until the doctor answers. A `-25` Curriculum stops the load. Never changed after insert |
| program_id | bigint | YES | NO | program.id | NO | — | Unknown until the file or a later fact says so |
| track_id | bigint | YES | NO | track.id | NO | — | Not on the ID. Inferred at load from the student's track courses (old_cs CS students; `docs/features/db-student-roster.md`), or set by hand. Null when there is no evidence |
| english_path | varchar(16) | YES | NO | — | NO | — | Same check as the template. Inferred at load from the placement courses (CS students only), or set by hand. Null until known |
| math_path | varchar(16) | YES | NO | — | NO | — | Same check as the template. Inferred at load from the placement courses (CS students only), or set by hand. Null until known |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Cohort rule, applied when the file is loaded, not as a hard-coded check that embeds bylaw ids:

- cohort year 2024 or earlier, including before 2020 → old bylaw
- cohort year 2025 or later → 2025 bylaw

For the ActiveStudentsAllProg extract (Omar, 2026-11-27) the cohort rule above is used: `cohort_year` is the Year of the student's earliest semester in the file (Year, then SPRG < SUMMER < FALL), never the ID. One exception is parked: the 9 students whose first semester is Spring 2025 stay `old_cs` until the doctor answers. A `-25` Curriculum stops the load. Track and paths are inferred from the student's courses in the file. See `docs/features/db-student-roster.md`.

The student’s baseline template is not stored as a column. Once `track_id`, `english_path`, and `math_path` are known, it is the `plan_template` matching `(bylaw_id, track_id, english_path, math_path)`; that table’s unique constraint guarantees at most one. While any of the three is null, or no template matches (for example a combination with no sheet), the plan is unknown, and the rule engine does not guess one (Nile ask 2).

Name, birthdate, and sign-in details from onboarding are not on this table. They are on `app_user` (§19), so the registration record stays exactly what the university file provides.

Designed row count: **0**.

### `academic_term`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| academic_year | integer | NO | NO | — | with term | — | The calendar year of that term. Check `between 1990 and 2100` |
| term_type | varchar(16) | NO | NO | — | with year | — | `fall`, `spring`, or `summer`. Unique `(academic_year, term_type)` |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Designed row count: **0**. Terms are created when a registration row needs them.

### `enrollment`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| student_id | bigint | NO | NO | student.id | NO | — | |
| course_id | bigint | NO | NO | course.id | NO | — | |
| academic_term_id | bigint | NO | NO | academic_term.id | NO | — | |
| status | varchar(16) | NO | NO | — | NO | — | **File label only** — raw status from the registration export: `registered`, `passed`, `failed`, `withdrawn`, `incomplete`. Never used alone as the pass/fail rule |
| attempt_state | varchar(16) | NO | NO | — | NO | — | **Rule-engine input** for the forecast: `passed`, `failed`, `active`, `withdrawn`, `unresolved` (`not_started` is not produced). Derived at import from the letter (see the update in §1); the percentage pass test of §7 is not run on the letters-only extract |
| percentage | numeric(5,2) | YES | NO | — | NO | — | Numeric course result. Null when the file has no mark. Check `between 0 and 100`. Feeds the pass test; it is not a substitute for `status` |
| final_exam_percentage | numeric(5,2) | YES | NO | — | NO | — | Share of the final examination earned. Needed for the 2025 pass rule. Null when the file does not carry it. Check `between 0 and 100` |
| letter | varchar(4) | YES | NO | — | NO | — | Null when the file has no letter. Display only, never the pass test |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Unique `(student_id, course_id, academic_term_id)`.

How `attempt_state` is derived at load, relative to the forecast’s information cutoff:

| File status | attempt_state | Note |
|---|---|---|
| `passed`, `failed` with values the pass test needs | `passed` or `failed` from the pass test of §7 | `status` stays the file label; `attempt_state` follows §7, not the label |
| `passed`, `failed` without the values the test needs | the file’s label | Counted in the load report. For 2025 rows this happens when `final_exam_percentage` is missing (Nile ask 1) |
| `registered`, term not finished at the cutoff | `active` | “In the course now” for rule 4 |
| `registered`, term already finished, no result | `unresolved` | Not a failure |
| `withdrawn` | `withdrawn` | Not a failure. Counts as an attempt in historical rates |
| `incomplete` | `unresolved` | Not a failure. 2025 Art. 13 suggests it turns into W if the final is not taken; not encoded until confirmed (Nile ask 7) |

`not_started` is never produced from the file. It is the rule engine’s value for a sheet course that has no enrollment row.

**Import-time validation (Senior Project I):** when `status` is `passed` or `failed` and the row has the percentages the pass test needs, the loader compares the file label to the §7 outcome. A mismatch is **flagged in the load report** (and optionally stored in a load-quality table later); it does not block insert. There is **no** database trigger that rewrites `attempt_state` on every update — derivation runs in the import service. Heavy enforcement stays out of Phase 1 migrations.

There is **no** unique constraint on `(student_id, course_id)`. A later term is a new attempt. The earlier row is not updated into the new grade.

Designed row count: **0**.

### `offering_forecast`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| forecast_run_id | uuid | NO | NO | — | with course | — | Shared by every row written in one run. Unique `(forecast_run_id, course_id)` |
| academic_term_id | bigint | NO | NO | academic_term.id | NO | — | The term being planned |
| course_id | bigint | NO | NO | course.id | NO | — | |
| information_cutoff_term_id | bigint | NO | NO | academic_term.id | NO | — | Last term whose grades the run may read. For a spring forecast this is the term before that fall |
| is_evaluation_replay | boolean | NO | NO | — | NO | false | True when the run replays a hidden past semester (UC4) |
| method | varchar(16) | NO | NO | — | NO | — | `rates` (old bylaw, at least 30 prior attempts) or `simple_count` (thin history, or any 2025 course) |
| predicted_headcount | numeric(10,2) | NO | NO | — | NO | — | Check `>= 0`. Sum of the remaining p values, not rounded. Unresolved pairs are not in it |
| lecture_class_size | integer | YES | NO | — | NO | — | Class size used, from the `class_size` table (§19a; default 60). Null when the course has no lecture row |
| tutorial_class_size | integer | YES | NO | — | NO | — | Class size used, from the `class_size` table (default 30). Null when the course has no tutorial row |
| lab_class_size | integer | YES | NO | — | NO | — | Class size used, from the `class_size` table (default 15 for `physics_circuits`, 30 for `computing`). Null when the course has no lab row |
| implied_lecture_sections | integer | YES | NO | — | NO | — | `ceil(predicted_headcount ÷ lecture_class_size)`. Null when the class size is null |
| implied_tutorial_sections | integer | YES | NO | — | NO | — | `ceil(predicted_headcount ÷ tutorial_class_size)` |
| implied_lab_sections | integer | YES | NO | — | NO | — | `ceil(predicted_headcount ÷ lab_class_size)` |
| unresolved_pair_count | integer | NO | NO | — | NO | 0 | Students whose p for this course is unresolved (unknown repeat intention, unscored standing) |
| null_cap_student_count | integer | NO | NO | — | NO | 0 | Students on this course whose matched maximum is null (until 2026-11-27 the 2025 CGPA 3.0 to below 3.3 band; that band is 21 now) |
| first_year_undefined_student_count | integer | NO | NO | — | NO | 0 | Old-bylaw students with no semester history yet, so their first year cannot be placed (the old “first year undefined” meaning ended 2026-11-28) |
| cap_flag_unknown_student_count | integer | NO | NO | — | NO | 0 | Students whose cap trim met a course with a null `counts_toward_registration_cap` |
| is_incomplete | boolean | NO | NO | — | NO | generated | Generated, stored: true when any of the four counts above is greater than 0 |
| source_reference | text | NO | NO | — | NO | — | Method label and rule version, for example `phase1-baseline v1`. Not a bylaw article |
| created_at | timestamptz | NO | NO | — | NO | now() | Also the time of the run |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Checks: all counts `>= 0`; every class size is null or `> 0`; `information_cutoff_term_id` precedes `academic_term_id` (checked by the forecast service, because term order lives in two columns).

Not unique on term plus course. A later run is a new row with a new `forecast_run_id`, and earlier runs stay for comparison.

The class sizes are a team statement of normal class practice, not bylaw text. They are configuration of the forecast service, and every row stores the values it used, so a later change of practice cannot silently rewrite an old result. Which class sizes are filled follows the course’s `course_component` rows: a course with no component rows, which is every old-bylaw course today, gets a headcount and three null implied counts.

The per-student evidence behind a headcount — the rule that set each p and whether the cap trim dropped it — is kept in `forecast_line` (§19).

Designed row count: **0**.

### `offering_decision`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| academic_term_id | bigint | NO | NO | academic_term.id | NO | — | |
| course_id | bigint | NO | NO | course.id | NO | — | |
| offering_forecast_id | bigint | YES | NO | offering_forecast.id | NO | — | The forecast the coordinator looked at, if any |
| lecture_open | boolean | YES | NO | — | NO | — | Null until decided. True = open lecture section(s) for this term |
| tutorial_open | boolean | YES | NO | — | NO | — | Same for tutorial |
| lab_open | boolean | YES | NO | — | NO | — | Same for lab |
| decision_notes | text | YES | NO | — | NO | — | Optional reason when opening differs from implied counts |
| approved_by_user_id | bigint | YES | NO | app_user.id | NO | — | The signed-in coordinator who decided. Not a model |
| approved_by_name | varchar(200) | YES | NO | — | NO | — | The coordinator’s name at the time of the decision, kept even if the account changes later |
| approved_at | timestamptz | YES | NO | — | NO | — | |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Checks:

- If any of `lecture_open`, `tutorial_open`, `lab_open` is not null, then `approved_by_user_id`, `approved_by_name`, and `approved_at` are all set.
- The account named in `approved_by_user_id` has the `coordinator` role. A check constraint cannot read another table, so the workflow service enforces this on every write, and the server never trusts a user id sent by the browser.
- A flag stays null for a component the course does not have. For courses with component rows the service enforces this; old-bylaw courses have no component rows yet, so all three flags are available to the coordinator.

Implied counts live on `offering_forecast`. This table stores only the human opening decision: three yes/no flags, not section counts and not a retyped formula.

Designed row count: **0**.

### `data_gap`

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| category | varchar(64) | NO | NO | — | NO | — | Short label, for example `credit_cap` |
| description | text | NO | NO | — | NO | — | What is missing or in conflict |
| affected_entity | varchar(64) | NO | NO | — | NO | — | Table or concept name. Not a foreign key |
| status | varchar(16) | NO | NO | — | NO | `open` | `open` or `resolved` |
| source_reference | text | YES | NO | — | NO | — | Where the hole was noticed |
| notes | text | YES | NO | — | NO | — | What must not be assumed |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

---

## 4. Relationships

Cardinality is listed once per foreign key.

| From | To | Kind | Plain English |
|---|---|---|---|
| credit_limit.bylaw_id | bylaw.id | N:1 | One bylaw has many credit rules. Each rule belongs to one bylaw |
| grade_scale.bylaw_id | bylaw.id | 1:1 | One bylaw has one grade scale. The unique constraint on `bylaw_id` makes it one-to-one |
| grade_scale_entry.grade_scale_id | grade_scale.id | N:1 | One scale has many letters |
| standing_band.bylaw_id | bylaw.id | N:1 | One bylaw has many standing bands |
| placement.bylaw_id | bylaw.id | N:1 | One bylaw has many placement prerequisites |
| program.bylaw_id | bylaw.id | N:1 | One bylaw has many programs |
| track.program_id | program.id | N:1 | One program has many tracks |
| course.bylaw_id | bylaw.id | N:1 | One bylaw has many courses. Each course has one bylaw |
| course_component.course_id | course.id | N:1 | One course has up to three components |
| requisite.course_id | course.id | N:1 | One course has many requirement rows |
| requisite.required_course_id | course.id | N:1, optional | A course-type requirement points at another course. Standing and placement rows leave this null |
| requisite.standing_band_id | standing_band.id | N:1, optional | A standing requirement points at one band row for the target course’s bylaw |
| requisite.placement_id | placement.id | N:1, optional | A placement requirement points at one placement row for the target course’s bylaw |
| plan_template.bylaw_id | bylaw.id | N:1 | Templates are written under one bylaw |
| plan_template.program_id | program.id | N:1 | A template is for one program |
| plan_template.track_id | track.id | N:1 | A template is for one track |
| plan_slot.plan_template_id | plan_template.id | N:1 | One template has many slots |
| plan_slot.course_id | course.id | N:1, optional | A fixed slot points at one course. The same course can appear in many templates |
| plan_slot.elective_pool_id | elective_pool.id | N:1, optional | A choice slot points at one pool |
| elective_pool.bylaw_id | bylaw.id | N:1 | A pool belongs to one bylaw |
| elective_pool.track_id | track.id | N:1, optional | A pool may be tied to a track |
| elective_pool_course | elective_pool and course | N:M | The junction. One pool contains many courses. One course can sit in more than one pool |
| course_equivalence.old_course_id | course.id | N:1 | Each confirmed pair names one old course. No pairs exist yet |
| course_equivalence.new_course_id | course.id | N:1 | Each confirmed pair names one new course |
| student.bylaw_id | bylaw.id | N:1 | Each student is under one bylaw |
| student.program_id | program.id | N:1, optional | Program may be unknown at first load |
| student.track_id | track.id | N:1, optional | Track is not on the ID |
| enrollment.student_id | student.id | N:1 | One student has many attempts |
| enrollment.course_id | course.id | N:1 | One course is attempted by many students |
| enrollment.academic_term_id | academic_term.id | N:1 | One term contains many attempts |
| offering_forecast.academic_term_id | academic_term.id | N:1 | One term has many headcount predictions |
| offering_forecast.course_id | course.id | N:1 | One course can be predicted in many terms and runs |
| offering_forecast.information_cutoff_term_id | academic_term.id | N:1 | Many forecast rows share one cutoff term |
| offering_decision.academic_term_id | academic_term.id | N:1 | One term has many human decisions |
| offering_decision.course_id | course.id | N:1 | One course can be decided per term |
| offering_decision.offering_forecast_id | offering_forecast.id | N:1, optional | A decision may cite the forecast it used |
| offering_decision.approved_by_user_id | app_user.id | N:1, optional | One coordinator makes many decisions. `app_user` is a Phase 1 extension (§19) |

`plan_slot` is an associative entity between template and course, not a pure junction, because year, term, and position are part of the fact.

`enrollment` is an associative entity between student, course, and term.

`data_gap` has no foreign keys.

```
bylaw 1 ────< N credit_limit
bylaw 1 ────1 grade_scale 1 ────< N grade_scale_entry
bylaw 1 ────< N standing_band
bylaw 1 ────< N placement
bylaw 1 ────< N program 1 ────< N track
bylaw 1 ────< N course 1 ────< N course_component
course 1 ───< N requisite >──── course   (required_course_id, optional)
bylaw + program + track ────< plan_template 1 ────< N plan_slot >──── course
plan_slot >──── elective_pool >────< elective_pool_course >────< course
course >──── course_equivalence >──── course     (zero rows)
bylaw 1 ────< N student 1 ────< N enrollment >──── course
enrollment >──── academic_term
academic_term + course ────< offering_forecast >──── academic_term (information cutoff)
academic_term + course ────< offering_decision >──── offering_forecast (optional)
offering_decision >──── app_user (approver, Phase 1 extension)
```

---

## 5. Full Mermaid ERD

Paste this into GitHub, a Markdown preview, or Mermaid Live.

This diagram shows the 22 core tables. `offering_decision.approved_by_user_id` points at `app_user`, which is drawn with the other Phase 1 extensions in §19.

```mermaid
erDiagram
  bylaw ||--o{ credit_limit : "has"
  bylaw ||--|| grade_scale : "has"
  grade_scale ||--o{ grade_scale_entry : "contains"
  bylaw ||--o{ standing_band : "defines"
  bylaw ||--o{ placement : "defines"
  bylaw ||--o{ program : "offers"
  standing_band ||--o{ requisite : "standing req"
  placement ||--o{ requisite : "placement req"
  program ||--o{ track : "has"
  bylaw ||--o{ course : "owns"
  course ||--o{ course_component : "meets as"
  course ||--o{ requisite : "requires"
  course ||--o{ requisite : "is required by"
  bylaw ||--o{ plan_template : "publishes"
  program ||--o{ plan_template : "scopes"
  track ||--o{ plan_template : "scopes"
  plan_template ||--o{ plan_slot : "contains"
  course ||--o{ plan_slot : "fills"
  elective_pool ||--o{ plan_slot : "fills"
  bylaw ||--o{ elective_pool : "owns"
  track ||--o{ elective_pool : "scopes"
  elective_pool ||--o{ elective_pool_course : "includes"
  course ||--o{ elective_pool_course : "member of"
  course ||--o{ course_equivalence : "old side"
  course ||--o{ course_equivalence : "new side"
  bylaw ||--o{ student : "governs"
  program ||--o{ student : "enrolls"
  track ||--o{ student : "optional"
  student ||--o{ enrollment : "attempts"
  course ||--o{ enrollment : "attempted in"
  academic_term ||--o{ enrollment : "during"
  academic_term ||--o{ offering_forecast : "predicts"
  academic_term ||--o{ offering_forecast : "cutoff for"
  course ||--o{ offering_forecast : "predicted"
  academic_term ||--o{ offering_decision : "decides"
  course ||--o{ offering_decision : "decided"
  offering_forecast ||--o{ offering_decision : "cited by"

  bylaw {
    bigint id PK
    varchar code UK
    integer graduation_credits
    integer training_credits_excluded_from_gpa
    numeric pass_percentage
    numeric final_exam_min_percentage
  }
  credit_limit {
    bigint id PK
    bigint bylaw_id FK
    varchar term_type
    varchar population
    numeric min_cgpa
    numeric max_cgpa
    integer max_credits
    integer min_credits
    integer priority
  }
  grade_scale {
    bigint id PK
    bigint bylaw_id FK
  }
  grade_scale_entry {
    bigint id PK
    bigint grade_scale_id FK
    varchar letter
    numeric min_percentage
    numeric max_percentage
    numeric grade_points
  }
  standing_band {
    bigint id PK
    bigint bylaw_id FK
    varchar level
    integer min_credits_passed
    integer max_credits_passed
  }
  placement {
    bigint id PK
    bigint bylaw_id FK
    varchar code
    varchar name
  }
  program {
    bigint id PK
    bigint bylaw_id FK
    varchar code
  }
  track {
    bigint id PK
    bigint program_id FK
    varchar code
  }
  course {
    bigint id PK
    bigint bylaw_id FK
    varchar code
    integer credits
    boolean counts_toward_degree
    boolean counts_in_gpa
    boolean counts_toward_registration_cap
  }
  course_component {
    bigint id PK
    bigint course_id FK
    varchar component_type
    integer weekly_contact_hours
    varchar lab_kind
    integer max_students
  }
  requisite {
    bigint id PK
    bigint course_id FK
    integer group_number
    varchar requisite_type
    bigint required_course_id FK
    bigint standing_band_id FK
    bigint placement_id FK
  }
  plan_template {
    bigint id PK
    bigint bylaw_id FK
    bigint program_id FK
    bigint track_id FK
    varchar english_path
    varchar math_path
  }
  plan_slot {
    bigint id PK
    bigint plan_template_id FK
    integer study_year
    varchar term_type
    integer position
    bigint course_id FK
    bigint elective_pool_id FK
  }
  elective_pool {
    bigint id PK
    bigint bylaw_id FK
    bigint track_id FK
    integer choose_count
  }
  elective_pool_course {
    bigint elective_pool_id PK_FK
    bigint course_id PK_FK
  }
  course_equivalence {
    bigint id PK
    bigint old_course_id FK
    bigint new_course_id FK
    varchar relation
  }
  student {
    bigint id PK
    varchar university_id UK
    integer cohort_year
    bigint bylaw_id FK
    bigint program_id FK
    bigint track_id FK
  }
  academic_term {
    bigint id PK
    integer academic_year
    varchar term_type
  }
  enrollment {
    bigint id PK
    bigint student_id FK
    bigint course_id FK
    bigint academic_term_id FK
    varchar status
    varchar attempt_state
    numeric percentage
    numeric final_exam_percentage
  }
  offering_forecast {
    bigint id PK
    uuid forecast_run_id
    bigint academic_term_id FK
    bigint course_id FK
    bigint information_cutoff_term_id FK
    varchar method
    numeric predicted_headcount
    integer implied_lecture_sections
    integer implied_tutorial_sections
    integer implied_lab_sections
    boolean is_incomplete
  }
  offering_decision {
    bigint id PK
    bigint academic_term_id FK
    bigint course_id FK
    bigint offering_forecast_id FK
    boolean lecture_open
    boolean tutorial_open
    boolean lab_open
    bigint approved_by_user_id FK
    timestamptz approved_at
  }
  data_gap {
    bigint id PK
    varchar category
    varchar affected_entity
    varchar status
  }
```

### Simplified conceptual diagram

```mermaid
flowchart TD
  subgraph rules [Bylaw layer]
    bylaw --> credit_limit
    bylaw --> grade_scale
    grade_scale --> grade_scale_entry
    bylaw --> standing_band
    bylaw --> placement
  end
  subgraph curriculum [Curriculum layer]
    bylaw --> course
    course --> course_component
    bylaw --> program
    program --> track
  end
  subgraph prereq [Prerequisite layer]
    course --> requisite
  end
  subgraph plans [Plan template layer]
    bylaw --> plan_template
    track --> plan_template
    plan_template --> plan_slot
    plan_slot --> course
    plan_slot --> elective_pool
    elective_pool --> elective_pool_course
    elective_pool_course --> course
  end
  subgraph students [Student record layer - empty]
    bylaw --> student
    student --> enrollment
    academic_term --> enrollment
    course --> enrollment
  end
  subgraph offering [Offering layer - empty]
    academic_term --> offering_forecast
    course --> offering_forecast
    offering_forecast --> offering_decision
  end
  data_gap["data_gap - open holes, no foreign keys"]
```

---

## 6. How the database represents academic rules

Numbers live in rows, not in application constants.

**Old bylaw, on `bylaw`:** 135 graduation credits, pass at 50 percent. Training-excluded and final-exam minimum are null.

**Old bylaw, on `credit_limit`:** fall/spring max 13 when CGPA is below 2.0; max 21 only when CGPA is above 3.0 and the student is past the first year; otherwise max 19; a graduating student takes the credits still needed, with no stored maximum, before every other row (team decision (Omar, 2026-11-28)). Summer max 7, or 9 for a graduating student (team decision, 2026-11-27).

**2025 bylaw, on `bylaw`:** 138 graduation credits, 6 training credits excluded from the GPA, pass at 60 percent, final exam at least 30 percent.

**2025 bylaw, on `credit_limit`:** first semester max 18; graduating that year max 21, also below CGPA 2.0 (team decision, 2026-11-28); CGPA at least 3.3 max 21; CGPA below 2.0 max 12; CGPA at least 2.0 and below 3.0 max 18; CGPA at least 3.0 and below 3.3 max 21 (team decision, 2026-11-27); minimum 9 unless fewer than 9 credits remain; summer max 6, or 9 in order to graduate.

**2025 CGPA at least 3.0 and below 3.3:** the article never gives that cap. The row was seeded with a null maximum until the team set it to 21 after the first semester (team decision, 2026-11-27); CGPA exactly 3.00 is in this band. The row's `source_reference` names the team decision, not the article.

---

## 7. Grade scale design

`bylaw.pass_percentage` and `bylaw.final_exam_min_percentage` are the pass rule. `grade_scale_entry` is how a percentage becomes a letter and grade points, inside one bylaw only.

The pass test for one enrollment row:

1. `percentage >= bylaw.pass_percentage`, and
2. if `bylaw.final_exam_min_percentage` is not null, `final_exam_percentage >= bylaw.final_exam_min_percentage`.

If a value the test needs is null, the test is not run and the file’s own status is kept (see the `attempt_state` mapping in §3).

There is no global `is_pass` column. Two scales exist so the same percentage can fall in different letters, and the pass test never looks at a letter from the other bylaw.

Example, once a student row exists:

| Student bylaw | percentage | final exam % | Test | Result |
|---|---|---|---|---|
| old_cs | 55.00 | null | 55 >= 50; no final-exam rule | pass |
| bylaw_2025 | 55.00 | 40.00 | 55 >= 60 fails | fail |
| bylaw_2025 | 70.00 | 25.00 | 70 >= 60, but 25 >= 30 fails | fail |
| bylaw_2025 | 70.00 | 45.00 | both hold | pass |

The student’s `bylaw_id` chooses the thresholds. Application code reads those columns. It does not contain `if old then 50`.

Letter rows are a second step: display and GPA points. They are seeded from the grade article of that bylaw only. The 2025 article that converts another university’s grades into Nile points is not the Nile scale.

---

## 8. Standing design

Standing is credits already passed, per bylaw.

2025, all four bands stored with numbers:

| Level | Credits passed |
|---|---|
| Freshman | 0 up to but not including 27 |
| Sophomore | 27 up to but not including 62 |
| Junior | 62 up to but not including 96 |
| Senior | 96 or more |

Old bylaw, four bands from Article 24 (team decision, 2026-11-27):

| Level | Credits passed |
|---|---|
| Freshman | 0 up to but not including 36 |
| Sophomore | 36 up to but not including 71 |
| Junior | 71 up to but not including 106 |
| Senior | 106 or more |

No old requisite points at a band. “Senior Standing” (CSCI 490 in the course table, CSCI 495 on the sheet) was replaced by credit minimums: CSCI 490 and COMM 401 need 67 passed credits, CSCI 495 and CSCI 496 need 99 (team decision, Omar, 2026-11-28; §10).

---

## 9. Course design

`course` is the catalog line: code, title, credits, bylaw, and the three flags for degree credits, GPA, and registration cap. Separation by `bylaw_id` is what keeps old `CSCI` codes from colliding with 2025 `CSC` codes. Uniqueness is `(bylaw_id, code)`, not `code` alone.

`ENGL 001` and `Math 100` are 0-credit catalog lines for students who need intensive English or pre-calculus. They do not need a remedial subsystem. A plan slot points at them the same way it points at `CSCI 207`.

`course_component` answers “does this course meet as a lecture, a tutorial, a lab, and for how many weekly hours?” It does not answer “how many students fit in the room?”

`CSC 101` on the 2025 table:

| component_type | weekly_contact_hours | lab_kind | max_students |
|---|---|---|---|
| lecture | 2 | null | null |
| tutorial | 2 | null | null |
| lab | 1 | computing | null |

`max_students` is null because no bylaw table and no sheet states a class size. Inventing 40 or 50 would let the column look like an official capacity. The implied-section formula uses the team class sizes instead (60 / 30 / 15 / 30), which are stored on each `offering_forecast` row as the values used, not on the component. The offering decision stores only whether each component opens; nobody types a section count.

A component listed as 0 hours in a bylaw table is omitted. The absence of the row means that component does not exist.

---

## 10. Prerequisite design

Each row is one atom. `group_number` builds the expression.

- Rows with the **same** group number are combined with AND.
- **Different** group numbers are combined with OR.
- The whole requisite is: (all of group 1) OR (all of group 2) OR …

**Real AND, from the old sheet.** `CSCI 208` is written as requiring both `CSCI 207` and `MATH 211`.

| Target | group | type | requirement |
|---|---|---|---|
| CSCI 208 | 1 | course | CSCI 207 |
| CSCI 208 | 1 | course | MATH 211 |

Meaning: `CSCI 207` AND `MATH 211`.

**Shape of an OR.** This second table is only the shape. It is not a claim that any current sheet uses this OR for these two courses.

| Target | group | type | requirement |
|---|---|---|---|
| CSCI 208 | 1 | course | CSCI 207 |
| CSCI 208 | 2 | course | MATH 211 |

Meaning: `CSCI 207` OR `MATH 211`.

**What `CSCI 207` actually requires** on the Science Intensive Big Data sheet is only `CSCI 112`, one row, group 1. It is not the AND above. The end-to-end example uses that real row.

**Credit minimum** for `CSCI 495` (team decision, 2026-11-27; it replaces “Senior Standing” on the sheet and “8 core courses” in the table; 99 credits by team decision, Omar, 2026-11-28):

| Target | group | type | min_credits_passed | standing_band_id | required_course_id | placement_id |
|---|---|---|---|---|---|---|
| CSCI 495 | 1 | credits | 99 | null | null | null |

No fake course named “Senior Standing” and no standing band. `CSCI 496` has the same 99-credit row plus `CSCI 495` in group 1, so both apply; `CSCI 490` and `COMM 401` have a 67-credit row.

**High-school mathematics** on a 2025 course whose prerequisite is the school certificate rather than a catalog course:

| Target | group | type | placement_id | required_course_id | standing_band_id |
|---|---|---|---|---|---|
| that course | 1 | placement | 2025 `placement` row where `code = 'high_school_math'` | null | null |

No fake course named “High School Math.”

---

## 11. Study plan design

`plan_template` is the official path. `plan_slot` is one box on that path. `elective_pool` is a box that is a choice. `elective_pool_course` lists the legal choices.

Example template, sheet `Science_Intensive_bigdata`:

| Attribute | Value |
|---|---|
| Bylaw | old Computer Science |
| Program | Computer Science |
| Track | Big Data |
| English path | intensive |
| Math path | precalculus |
| What it is | an official template |

Year 2, fall, the fixed courses read from that sheet:

| position | course | credits | requisite |
|---|---|---|---|
| 1 | ECEN 101C | 3 | PHYS 101C |
| 2 | MATH 112 | 4 | MATH 111 |
| 3 | ENGL-102 | 3 | ENGL-101 |
| 4 | MATH 201 | 3 | MATH 111 |
| 5 | CSCI 207 | 3 | CSCI 112 |
| 6 | MATH 211 | 3 | MATH 111 |

Sum of those credits: 19. That sum is a query over the slots. It is not a stored “this semester is legal” flag.

Track, English path, and math path are on the template because the workbook has eight official grids. The cohort year and the bylaw come from the student's earliest semester in the extract (Omar, 2026-10-19 and 2026-11-27), not from the student ID. The ID does not encode Media versus Big Data, and it does not encode whether the student started in `Math 100`. Those facts are either chosen later or inferred from courses already taken. Putting them on `student` as required columns would pretend the ID contains them.

These templates are not student plans. A student’s own plan, after a failure, is a later feature. It is not this table.

---

## 12. Course equivalence

`course_equivalence` current designed row count: **0**.

No old code has been confirmed as the same course as a 2025 code. Similar titles, including Database Systems, are not inserted. The offering side must not add old-bylaw headcount to new-bylaw headcount through this table until a person confirms a pair and writes a source.

---

## 13. Tables that are intentionally empty

**Update 2026-12-05:** only `course_equivalence` is still empty. `student`, `academic_term` and `enrollment` hold the real extract, and `offering_forecast` and `offering_decision` fill as coordinators run forecasts and decide. The table below is the original design.

| Table | Designed rows | Why empty |
|---|---|---|
| student | 0 | The registration file is not here. No sample students |
| academic_term | 0 | A term is created when a real enrollment or forecast needs it |
| enrollment | 0 | No attempts exist until that file is loaded |
| offering_forecast | 0 | No prediction has been run. Headcount is not invented |
| offering_decision | 0 | No coordinator has recorded an opening decision |
| course_equivalence | 0 | No pair has been confirmed |

`student` and `enrollment` are already shaped for the file that was promised (report Appendix A): university ID, cohort year, course, term, status, the course percentage, and, for 2025 rows, the final-exam percentage. Loading that file is inserts. It is not a new design.

The other tables are reference data and are **designed to be seeded**. They are not seeded in PostgreSQL, because PostgreSQL was not created.

---

## 14. Data gaps

All of these stay `open`, except the ones marked resolved (team decisions of 2026-11-27 and 2026-11-28; seed 017 sets their status).

| Gap | Affected table | Current value | Why unknown | Status |
|---|---|---|---|---|
| Official class size | course_component.max_students | null on every component | No bylaw or sheet states a room capacity. The forecast uses team class sizes and stores them on each forecast row; decided with no change needed (Omar, 2026-11-28) | resolved |
| Credit cap for CGPA 3.0 up to but not including 3.3 | credit_limit.max_credits | 21 on that 2025 row | The 2025 article states the bands around it and skips this one; the team set 21 after the first semester | resolved |
| Old senior threshold | standing_band.min_credits_passed | 106 on the old senior row, plus freshman, sophomore and junior rows | The sheet says “Senior Standing” with no number. The team applied the Old Art. 24 bands (0–35, 36–70, 71–105, 106+) | resolved |
| Old “first year” | credit_limit, population `past_first_year` | never matched | The old bylaw does not define it, so the 21-credit row is not applied (Nile ask 5); decided with no change needed (Omar, 2026-11-28) | resolved |
| Old weekly hours | course_component | no rows for old courses | The spreadsheet has credits and prerequisites, not lecture, tutorial, and lab hours. Old courses get no implied sections | open |
| Big Data elective CSCI 469 | elective_pool_course | in the Big Data pool | The track map names it. The sheet’s elective list does not. The team chose the track map (2026-11-27) | resolved |
| Media elective CSCI 459 | elective_pool_course | in the Media pool | Same conflict, media map versus media sheet; same decision | resolved |
| Project management code | course, plan_slot | one old_cs course, SSCI 105 | The track pictures say SSCI 301; the sheets say SSCI 105. The old bylaw has only the SSCI 105 course row, which fills the sheet slots; SSCI 301 is a course of the 2025 bylaw only. The team treats them as one course: the enrollment loader reads SSCI301 as SSCI105 for old_cs students | resolved |
| Internship and training against the registration cap | course.counts_toward_registration_cap | true on those rows, both bylaws | Neither bylaw says whether they consume the term cap (Nile ask 6). The team decided they do, provisional until the doctor confirms | resolved |
| Repeat eligibility after W or INC | enrollment.attempt_state | `withdrawn` and `unresolved` kept as is | 2025 Art. 13 suggests a reading that is not encoded until confirmed; the old rule is not stated (Nile ask 7); decided with no change needed (Omar, 2026-11-28) | resolved |
| 2025 plan by term | plan_template, plan_slot | no 2025 templates | The eight sheets and the two track pictures cover the old bylaw only (Nile ask 3) | open |
| Confirmed equivalences | course_equivalence | zero rows | Nobody has confirmed a pair; the bylaws stay independent, decided with no change needed (Omar, 2026-11-28) | resolved |

Spreadsheet defects that are not a single column also stay open as gaps: shifted semester totals, a printed total of 13 on one spring, a footer of 135 that the shifted rows do not support, jammed prerequisite text, and a `#N/A` prerequisite. Those do not become guessed slots.

---

## 15. Important constraints

### 15.1 Catalog constraints (summary)

| Constraint | Why it exists |
|---|---|
| `(bylaw_id, code)` unique on course | The same code must not be inserted twice inside one bylaw. The same letters may exist under the other bylaw as a different course |
| `grade_scale.bylaw_id` unique | Two scales for one bylaw would make the 55 percent test ambiguous |
| `(bylaw_id, priority)` unique on credit_limit | Two rules cannot claim the same priority |
| Exactly one requisite target per `requisite_type` | A row is exactly one of course, standing band, or placement (§15.2) |
| `weekly_contact_hours > 0` | A zero-hour component is not stored |
| Exactly one of `plan_slot.course_id` and `elective_pool_id` | A slot is a course or a choice, not both and not neither (§15.2) |
| Unique slot position | The same box in a template cannot be filled twice |
| Unique `(student, course, term)` on enrollment | One attempt per course per term |
| No unique `(student, course)` | A repeat in a later term must be insertable. The old attempt stays |
| `old_course_id <> new_course_id` | A course is not equivalent to itself |
| Enrollment foreign keys | An attempt cannot name a student, course, or term that was not loaded |
| Status and term-type checks | Typos such as `passd` or `winter` cannot enter |
| Pass rule is `bylaw.pass_percentage` plus `bylaw.final_exam_min_percentage` | A letter from the other scale cannot decide pass or fail, and the 2025 final-exam condition cannot be skipped |
| `lab_kind` set exactly when `component_type = 'lab'` | The lab class size (15 or 30) must be decidable from the row |
| `max_students` left null | Capacity is not a constraint of “must be null,” so a future real number can be stored. Until then no formula reads it |
| Unique `(forecast_run_id, course_id)` on offering_forecast | One run writes one headcount per course; later runs add rows instead of overwriting |
| `is_incomplete` generated from the four incomplete counts | The coordinator’s “incomplete” flag cannot disagree with the reasons behind it |
| Class sizes stored on each forecast row | A later change of the team class sizes cannot silently rewrite an old result |
| Approver set whenever an opening flag is set | Every decision has a person and a time; no anonymous or automatic opening |
| Approver must be a coordinator (service check) | Roles are decided on the server from `app_user.role`, never from a user id sent by the client |
| Empty equivalence, forecast, decision, and student tables | Absence is the honest state. Sample rows would be fiction |

### 15.2 CHECK constraints (Phase 1 migration sketches)

These are **documentation sketches** for the first PostgreSQL migration. They are not applied in the repository yet.

**`requisite` — one target column per type**

```sql
ALTER TABLE requisite ADD CONSTRAINT requisite_type_allowed
  CHECK (requisite_type IN ('course', 'standing', 'placement'));

ALTER TABLE requisite ADD CONSTRAINT requisite_exactly_one_target CHECK (
  (requisite_type = 'course'
    AND required_course_id IS NOT NULL
    AND standing_band_id IS NULL
    AND placement_id IS NULL)
  OR (requisite_type = 'standing'
    AND standing_band_id IS NOT NULL
    AND required_course_id IS NULL
    AND placement_id IS NULL)
  OR (requisite_type = 'placement'
    AND placement_id IS NOT NULL
    AND required_course_id IS NULL
    AND standing_band_id IS NULL)
);
```

**`plan_slot` — course XOR elective pool**

```sql
ALTER TABLE plan_slot ADD CONSTRAINT plan_slot_course_xor_pool CHECK (
  (course_id IS NOT NULL AND elective_pool_id IS NULL)
  OR (course_id IS NULL AND elective_pool_id IS NOT NULL)
);
```

**Percentage and year ranges**

```sql
ALTER TABLE bylaw ADD CONSTRAINT bylaw_pass_percentage_range
  CHECK (pass_percentage BETWEEN 0 AND 100);
ALTER TABLE bylaw ADD CONSTRAINT bylaw_final_exam_min_range
  CHECK (final_exam_min_percentage IS NULL
         OR final_exam_min_percentage BETWEEN 0 AND 100);

ALTER TABLE grade_scale_entry ADD CONSTRAINT gse_min_pct_range
  CHECK (min_percentage IS NULL OR min_percentage BETWEEN 0 AND 100);
ALTER TABLE grade_scale_entry ADD CONSTRAINT gse_max_pct_range
  CHECK (max_percentage IS NULL OR max_percentage BETWEEN 0 AND 100);

ALTER TABLE enrollment ADD CONSTRAINT enrollment_percentage_range
  CHECK (percentage IS NULL OR percentage BETWEEN 0 AND 100);
ALTER TABLE enrollment ADD CONSTRAINT enrollment_final_exam_range
  CHECK (final_exam_percentage IS NULL OR final_exam_percentage BETWEEN 0 AND 100);

ALTER TABLE student ADD CONSTRAINT student_cohort_year_sane
  CHECK (cohort_year BETWEEN 1990 AND 2100);
ALTER TABLE academic_term ADD CONSTRAINT academic_term_year_sane
  CHECK (academic_year BETWEEN 1990 AND 2100);
```

### 15.3 Cross-bylaw invariants

Several tables store a redundant `bylaw_id` (or inherit one through `plan_template`) so queries can filter without deep joins. The database must still agree with the bylaw on every referenced course.

| Table | Redundant or derived bylaw | Invariant |
|---|---|---|
| `student` | `bylaw_id` | Must match `course.bylaw_id` on every `enrollment` for that student |
| `plan_template` | `bylaw_id` | Must match `course.bylaw_id` for any `plan_slot.course_id`, and `elective_pool.bylaw_id` for any `plan_slot.elective_pool_id` |
| `elective_pool` | `bylaw_id` | Must match `course.bylaw_id` for every row in `elective_pool_course` for that pool |
| `requisite` | (via `course_id`) | Target course, `required_course_id` (if set), `standing_band.bylaw_id`, and `placement.bylaw_id` must all be the same bylaw |
| `course_equivalence` | (via course FKs) | `old_course_id` must belong to the old bylaw; `new_course_id` must belong to the 2025 bylaw |

PostgreSQL cannot express all of these with declarative foreign keys alone. Phase 1 migration sketches use **BEFORE INSERT OR UPDATE** triggers (or equivalent application checks at seed/load time). Senior Project I keeps triggers as sketches; the import and seed services enforce the same rules.

**`requisite` — same bylaw on target and requirement**

```sql
CREATE OR REPLACE FUNCTION trg_requisite_same_bylaw()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_bylaw bigint;
  req_bylaw bigint;
BEGIN
  SELECT bylaw_id INTO target_bylaw FROM course WHERE id = NEW.course_id;
  IF NEW.required_course_id IS NOT NULL THEN
    SELECT bylaw_id INTO req_bylaw FROM course WHERE id = NEW.required_course_id;
    IF req_bylaw IS DISTINCT FROM target_bylaw THEN
      RAISE EXCEPTION 'requisite required_course must match target course bylaw';
    END IF;
  END IF;
  IF NEW.standing_band_id IS NOT NULL THEN
    SELECT bylaw_id INTO req_bylaw FROM standing_band WHERE id = NEW.standing_band_id;
    IF req_bylaw IS DISTINCT FROM target_bylaw THEN
      RAISE EXCEPTION 'requisite standing_band must match target course bylaw';
    END IF;
  END IF;
  IF NEW.placement_id IS NOT NULL THEN
    SELECT bylaw_id INTO req_bylaw FROM placement WHERE id = NEW.placement_id;
    IF req_bylaw IS DISTINCT FROM target_bylaw THEN
      RAISE EXCEPTION 'requisite placement must match target course bylaw';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
```

**`enrollment` — student and course share bylaw**

```sql
-- Compare student.bylaw_id to course.bylaw_id for NEW.student_id / NEW.course_id
```

**`plan_slot` — template bylaw matches slot course or pool**

```sql
-- Join plan_template.bylaw_id to course.bylaw_id or elective_pool.bylaw_id
```

**`elective_pool_course` — pool and member course share bylaw**

```sql
-- Compare elective_pool.bylaw_id to course.bylaw_id
```

**`course_equivalence` — old vs 2025 bylaws**

```sql
-- old_course_id -> course.bylaw_id must be old_cs (or the configured old code)
-- new_course_id -> course.bylaw_id must be bylaw_2025
```

Trigger bodies follow the same pattern: load both sides, compare `bylaw_id`, raise on mismatch. Equivalence uses the seeded `bylaw.code` values rather than hard-coded ids.

### 15.4 Indexes (Phase 1 migration sketches)

| Index | Columns | Purpose |
|---|---|---|
| `requisite_course_group_idx` | `requisite (course_id, group_number)` | Prerequisite expansion and AND/OR grouping per target course |
| `credit_limit_match_idx` | `credit_limit (bylaw_id, term_type, priority)` | Cap matching walks bylaw and term, then priority order |
| `enrollment_student_idx` | `enrollment (student_id)` | Student transcript and forecast inputs |
| `enrollment_student_attempt_idx` | `enrollment (student_id, attempt_state)` | Rule engine filters (passed vs active vs unresolved) |

**Later (when `forecast_line` is queried heavily by run):** a composite index on `forecast_line` joined through `offering_forecast` on `(forecast_run_id, course_id)` — or a denormalized `forecast_run_id` on `forecast_line` if profiling requires it. Not required for the first migration.

### 15.5 Deferred objects (not Phase 1 migrations)

These stay **design-only** until registration history and faculty rules exist:

| Object | Purpose |
|---|---|
| `bylaw.retake_policy` (column or child table) | Encode repeat limits after W/INC once Nile confirms Art. 13 and old-bylaw wording |
| `vw_student_cgpa` | Convenience view for credit-limit matching; CGPA is computed from enrollments, not stored on `student` |
| `effective_credit_limit` (view or function) | Resolve min/max credits for a student and term in one call; Phase 1 uses application logic over `credit_limit` rows |

---

## 16. Presentation-ready layers

**1. Bylaw layer.** What the university wrote down: graduation credits, pass mark, credit caps, letters, standing, placement prerequisites. Tables: `bylaw`, `credit_limit`, `grade_scale`, `grade_scale_entry`, `standing_band`, `placement`. Connects downward to every course, template, and student.

**2. Curriculum layer.** The catalog, split by bylaw. Tables: `program`, `track`, `course`, `course_component`. Connects to requisites, plan slots, enrollments, and offerings.

**3. Prerequisite layer.** What must already be true. Tables: `requisite`, with targets in `course`, `standing_band`, or `placement`. AND and OR are group numbers.

**4. Plan template layer.** The official grids, eight of them on the old bylaw, plus 4 General copies of the Big Data grids (team decision, 2026-11-28). Tables: `plan_template`, `plan_slot`, `elective_pool`, `elective_pool_course`. Connects to courses. Does not connect to a student yet.

**5. Student record layer.** Empty until the registration file. Tables: `student`, `academic_term`, `enrollment`. A student points at one bylaw. An enrollment is one attempt.

**6. Offering layer.** Empty until a forecast is actually run and a person decides. Tables: `offering_forecast`, `offering_decision`. Headcount is separate from section counts. The team class sizes appear here only as the values each forecast row used; official capacity (`max_students`) is not in this layer. The per-student evidence is in the `forecast_line` extension (§19).

**7. Data quality layer.** `data_gap`, plus the still-empty `course_equivalence`. This is where the team shows the holes instead of hiding them.

---

## 17. End-to-end example

Template: Science Intensive Big Data. Year 2, fall. Course in position 5: `CSCI 207`.

| Step | Row |
|---|---|
| plan_template | old bylaw, Computer Science, Big Data, english `intensive`, math `precalculus`, sheet `Science_Intensive_bigdata` |
| plan_slot | year 2, fall, position 5, `course_id` = CSCI 207 |
| course | old bylaw, code `CSCI 207`, 3 credits |
| requisite | type `course`, group 1, required course `CSCI 112` |
| prerequisite course | old bylaw, code `CSCI 112` |
| sibling slots in that term | ECEN 101C 3, MATH 112 4, ENGL-102 3, MATH 201 3, CSCI 207 3, MATH 211 3 |
| credit sum | 19 |
| bylaw | old, normal fall/spring max on the default row = 19 |
| credit_limit | priority 3 matches any old-bylaw student at 2.0 or above, because priority 2 is never matched while “first year” is undefined. A student above 3.0 is also counted in `first_year_undefined_student_count` |

Old bylaw: 19 is equal to the normal maximum of 19, so this official term fits that default row.

2025 bylaw: this template is not a 2025 template, and its courses are not 2025 courses. If the same **credit total** of 19 were compared with the 2025 band “CGPA at least 2.0 and below 3.0 → max 18”, 19 does not fit that band. The database shows that by reading a different bylaw’s `credit_limit` rows. It does not rewrite the old template, and it does not invent a 2025 plan with 19 credits.

`CSCI 112` has to be a passed attempt under the **old** bylaw before this slot’s requisite is satisfied. A passed 2025 course with a similar name does not satisfy it, because no equivalence row exists.

### 17a. What a forecast run writes

For one target term, the forecast service:

1. picks a new `forecast_run_id` and the information cutoff term;
2. for each student and each course, applies the ordered rules for p (report Table 8), and writes a `forecast_line` for every pair that reached rules 1 to 6 or was left unresolved;
3. walks the student’s official sheet in order with the matched `credit_limit` maximum, adding each candidate’s full credits, and sets `trimmed_by_cap` on a line whose course would exceed the maximum;
4. sums the remaining p values into one `offering_forecast` row per course, fills the class sizes and implied sections from that course’s components, and fills the four incomplete counts.

The service handles three cases without guessing:

- **Null maximum.** Nothing is trimmed for that student and term, and the student is counted in `null_cap_student_count`.
- **Null `counts_toward_registration_cap`.** The candidate is neither added to the running total nor dropped, and the student is counted in `cap_flag_unknown_student_count`.
- **Unresolved pair.** It is not a candidate for the trim and not part of the sum.

The `is_incomplete` column follows from those counts. The same inputs and the same rules give the same rows, and the retrieval explanation never writes to any of these tables.

---

## 18. Database summary

| Domain | Tables | Seed when the schema is built? | Purpose |
|---|---|---|---|
| Bylaw / rules | bylaw, credit_limit, grade_scale, grade_scale_entry, standing_band, placement | Yes. Letter cut-points as transcribed in §3, re-checked against the PDFs at seed time. Old standing bands from Art. 24 (team decision, 2026-11-27). 2025 `placement` rows as in §3 | Rule sets |
| Curriculum | program, track, course, course_component | Yes for names, old and new Computer Science courses, and 2025 contact hours. No old contact hours. No other programs’ courses | Catalog |
| Prerequisites | requisite | Yes, hand-split from the sheets and the 2025 tables. No `#N/A` | Requirements |
| Plan templates | plan_template, plan_slot, elective_pool, elective_pool_course | Yes for the eight old sheets, skipping ambiguous cells; the 4 General copies by team decision | Official paths |
| Equivalence | course_equivalence | No. Stays empty | Unconfirmed pairs |
| Student record | student, academic_term, enrollment | No. Stays empty | Future registration file |
| Offering | offering_forecast, offering_decision | No. Stays empty | Future headcount, implied sections, and coordinator opening flags |
| Data quality | data_gap | Yes. The twelve gaps of §14, status open | Holes we refuse to guess |

| Count | Value |
|---|---|
| Core tables | 22 |
| Core tables designed to receive reference rows | 16 |
| Core tables designed to stay empty | 6 (`student`, `academic_term`, `enrollment`, `offering_forecast`, `offering_decision`, `course_equivalence`) |
| Phase 1 extension tables (§19) | 3 (`app_user`, `forecast_line`, `source_passage`) |
| Open data gaps | 12 |
| Tables created in PostgreSQL | 0 (original design; see the update below) |
| Rows loaded | 0 (original design; see the update below) |

**Update 2026-12-05:** the schema is built (migrations in `migrations/`, 29 files, 24 tables on 2026-11-27 and more since, §19a), the reference data is seeded (`seeds/001`-`019`) and the real registration extract is loaded. The last two lines above are the original design state. The repository was not built when this was written. Phase 1 is these 22 core tables plus the three extensions in §19. The Phase 2 tables in §20 are not added to PostgreSQL until the advising module is scoped and built.

---

## 19. Phase 1 extensions outside the 22-table core (designed only)

These three tables are needed by Phase 1 features but are kept outside the 22-table core, because their final shape depends on decisions not yet made: the staff sign-in method, and the embedding model for retrieval. `app_user` is added first when implementation starts. **No migrations and no rows.**

### `app_user`

Accounts for student signup and for staff. Roles are stored here and checked on the server for every request; a role or user id sent by the browser is never trusted.

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| role | varchar(16) | NO | NO | — | NO | — | `student`, `coordinator`, or `advisor`. `advisor` is reserved for Phase 2 |
| student_id | bigint | YES | NO | student.id | YES | — | Set only for `student`. Signup is accepted only if the university ID already exists in `student` |
| username | varchar(64) | NO | NO | — | YES | — | Chosen at signup. Stored lower-cased |
| password_hash | text | YES | NO | — | NO | — | A slow salted hash (for example Argon2id), never the password. Null for staff if single sign-on is chosen |
| auth_provider | varchar(16) | NO | NO | — | NO | `local` | `local` or `sso`. The staff method is not agreed with Nile IT yet |
| full_name | varchar(200) | YES | NO | — | NO | — | Entered at onboarding |
| birthdate | date | YES | NO | — | NO | — | Entered at student onboarding. Null for staff |
| preferred_language | varchar(2) | NO | NO | — | NO | `en` | `en` or `ar` |
| preferred_theme | varchar(8) | NO | NO | — | NO | `light` | `light` or `dark` |
| is_active | boolean | NO | NO | — | NO | true | Deactivated accounts cannot sign in or approve |
| onboarded_at | timestamptz | YES | NO | — | NO | — | Null until onboarding is finished |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

Checks: `student_id` is set if and only if `role = 'student'`; `password_hash` is set when `auth_provider = 'local'`.

Session tokens and refresh tokens are not stored in this table. The design does not log passwords, tokens, or authorization headers.

### `forecast_line`

The evidence behind a headcount: one row per student and course in one run, for every pair that reached rules 1 to 6 of the ordered rules or was left unresolved. Pairs that fall through to rule 0 or rule 7 have p = 0 and are not stored. This is what makes “every predicted headcount is traceable to the rule that set each student’s p” checkable.

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| offering_forecast_id | bigint | NO | NO | offering_forecast.id | with student | — | The course row of the run this line belongs to |
| student_id | bigint | NO | NO | student.id | with forecast | — | Unique `(offering_forecast_id, student_id)` |
| rule_number | smallint | NO | NO | — | NO | — | The first rule that matched, `1` to `6` (report Table 8) |
| p | numeric(6,4) | YES | NO | — | NO | — | Check `0` to `1`. Null when unresolved |
| is_unresolved | boolean | NO | NO | — | NO | false | Unknown repeat intention, unscored standing, or another missing fact |
| unresolved_reason | varchar(40) | YES | NO | — | NO | — | For example `repeat_intention_unknown`, `senior_standing_unscored`. Set only when unresolved |
| trimmed_by_cap | boolean | NO | NO | — | NO | false | True when the credit-cap walk set this p to 0 |
| matched_credit_limit_id | bigint | YES | NO | credit_limit.id | NO | — | The cap row matched for this student and term |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | Lines are written once per run and not edited |

Checks: `p` is null exactly when `is_unresolved`; `unresolved_reason` is set exactly when `is_unresolved`; `trimmed_by_cap` implies not `is_unresolved`.

Only coordinators can read this table, because it holds per-student rows.

### `source_passage`

The official text that the read-only retrieval explanation may quote. Rule rows and forecast rows are read directly from their own tables; this table holds only the passages that live outside them.

| Column | Type | Nullable | PK | FK | Unique | Default | Description |
|---|---|---|---|---|---|---|---|
| id | bigint | NO | YES | — | YES | identity | |
| bylaw_id | bigint | YES | NO | bylaw.id | NO | — | Null for approved academic information that is not bylaw text |
| source_document | varchar(64) | NO | NO | — | NO | — | For example `old_cs_bylaw_pdf`, `bylaw_2025_pdf` |
| article | varchar(32) | YES | NO | — | NO | — | For example `Art. 10` |
| page | integer | YES | NO | — | NO | — | Page in the source PDF |
| language | varchar(2) | NO | NO | — | NO | — | `ar` or `en` |
| passage_text | text | NO | NO | — | NO | — | The passage as extracted |
| verified_against_pdf | boolean | NO | NO | — | NO | false | True once a person has checked the extraction |
| embedding | vector | YES | NO | — | NO | — | pgvector column. The dimension is fixed when the embedding model is chosen |
| created_at | timestamptz | NO | NO | — | NO | now() | |
| updated_at | timestamptz | NO | NO | — | NO | now() | |

The retrieval explanation reads this table, the rule tables, and the forecast tables. It writes to none of them, it cannot change p or a headcount, and it does not approve anything.

```mermaid
erDiagram
  student ||--o| app_user : "signs up as"
  app_user ||--o{ offering_decision : "approves"
  offering_forecast ||--o{ forecast_line : "explained by"
  student ||--o{ forecast_line : "contributes"
  credit_limit ||--o{ forecast_line : "matched cap"
  bylaw ||--o{ source_passage : "text of"
```

---

## 19a. Added during implementation (updated 2026-12-05)

Tables and columns that exist in `migrations/` but were not in the original design. `source_passage` (§19) is still **not built**; it waits for the AI service. `placement` and `forecast_line` are built.

| Table or column | Added for | Notes |
|---|---|---|
| `audit_event` | The admin Audit page and every audited change | Append-only log: actor, action, entity, details (before and after), IP (first two parts only). Written in the same transaction as the change |
| `advisor_assignment` | Read-only advisor views (Omar, 2026-11-29) | One advisor per student (`student_id` is the key), many students per advisor. Phase 2 advising tables are still not built |
| `notification` | In-app notifications (2026-12-05) | One row per user; `type`, `severity`, `params`, `read_at`, `dismissed_at`. Written in the transaction of the event it announces |
| `import_batch`, `import_issue`, `data_snapshot` | Recorded imports (2026-12-05) | One batch per loader run, one issue per skipped or flagged row, one snapshot per distinct registration file (hash = sha256 of the file) |
| `class_size` | Forecast class sizes (2026-12-05) | Default per component (`course_id` null) and per-course overrides; `is_provisional` until the doctor confirms. Seed 019 |
| `student.status`, `student.status_changed_at` | Soft delete (2026-12-05) | `active`, `graduated`, `transferred`. Non-active students are left out of the forecast, cannot sign in, and are history-only for advisors. The evidence reference is kept in `audit_event` |
| `academic_term.is_planning_term` | The coordinator's planning term (2026-12-05) | At most one term; with none, the newest run's target term is used |
| `academic_term.status`, `starts_on`, `ends_on`, `registration_locked` and the view `academic_term_calendar` | The admin Terms page | A status an admin set wins; otherwise it is read from the data |
| `app_user.session_version`, `app_user.staff_code` | Revoking sessions at sign-out or password change; staff identification | |
| `bylaw.status`, `bylaw.effective_from_cohort` | The admin Bylaws page | |
| `course.is_active` | The admin Courses page | |
| `data_gap.severity`, `data_gap.bylaw_scope` | The admin Data gaps page | |
| `grade_scale.verified_against_pdf` | Marks a scale checked against the bylaw PDF | |
| `track.status`, `track.description` | The admin Programs page | |
| `requisite.min_credits_passed` | Credit-minimum requisites (87, 99, 67 passed credits) | `requisite_type = 'credits'` |

Two course facts the original text does not state: same-course pairs with two names are stored as **one course under the sheet code** (`CSCI 102`, `208`, `305`, `PHYS 101C`, `ECEN 101C`, `MATH 100`, `SSCI 105`; the table codes `CSCI 201`, `304`, `404`, `PHYS 101`, `ECEN 101`, `MATH 001` are not old_cs courses, and the enrollment loader maps `201`, `304`, `404`, `PHYS 101`, `ECEN 101`, `MATH 001`, `SSCI 301` to them for old_cs students only, by exact code; team decision (Omar, 2026-11-28; `MATH 001`: 2026-11-29), table rows deleted: team decision (Omar, 2026-12-05)), so `course_equivalence` stays old to 2025 only; and `CSCI 221` is **one 4-credit course** (lab included, no separate lab row; team decision 2026-11-29).

---

## 20. Phase 2 schema extensions (designed only)

These tables are **not** part of the Phase 1 schema. They support the Phase 2 advising module, which starts after the offering module is finished: plan-change checks with advisor approval, the student plan workspace, structured advising agents, retrieval-assisted advising with mandatory advisor validation, and dynamic offering blocks. **No migrations, no rows, no implementation in Senior Project I.**

| Table (proposed) | Purpose |
|---|---|
| `student_plan` | Mutable plan snapshot or workspace state for one student (bylaw, slots, advisor-reviewed changes) |
| `offering_block` | One dynamic cohort for a target term: label, method note, coordinator review status |
| `block_membership` | Many-to-many: which students belong to which `offering_block` for that term |
| `block_forecast_link` | Optional link between a block and an `offering_forecast` row when demand is aggregated by block |
| `advising_case` | One advising thread (plan change, internship, petition) with status and assigned advisor |
| `advising_message` | Structured agent or human messages in a case (not an open-ended chat log by default) |

Phase 2 also activates the `advisor` role already reserved on `app_user`, and records the advisor’s approval of an old-bylaw 21-credit load (old Article 16). Column-level definitions for Phase 2 are deferred until registration history exists and faculty rules for blocks and agents are stated. The Phase 1 schema must not be blocked on these tables.
