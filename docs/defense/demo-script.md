# Demo script (about 10 minutes)

Written 2026-12-20 for the meeting with the doctor and the TAs. Everything shown on screen is either course totals (real data, database `grad_project`, your laptop only) or the SYN demo fixtures (database `grad_demo`). The demo uses **two databases**; the switch point is marked below. **Never open a page that lists real student rows** (advisor students, student pages, imports detail). The repo is public.

## Before you start (5 minutes, do it once)

1. Both backend and frontend on `main`, `npm ci` done. Backend `.env` has `SMTP_HOST=` empty for the demo so no email leaves the machine (or keep it, if you want to show the email: it goes to your own mailbox through `MAIL_TO_OVERRIDE`).
2. Real database `grad_project` has the add/drop and student-plan tables (applied 2026-12-20, backup `~/db-backups/grad_project_20261220_1834_before_adddrop_plan_migrations.dump`). Keep the backup until after the demo.
3. Demo database with the SYN fixtures, for the student and advisor parts:
   `createdb -O grad_app -T grad_project_test grad_demo` (no open connections to `grad_project_test`), then set the staff passwords once with `npm run user:reset-password -- --username <name>` (hidden prompt). Student sign-in uses the shared student password from `STUDENT_PASSWORD`.
4. Two databases, one switch. **Part A** runs with `DATABASE_URL` on `grad_project`: only the coordinator forecast pages, which show course totals. **Part B** runs on `grad_demo` (student IDs `SYN-0001` to `SYN-0010`): all advisor and student pages. Why: `grad_demo` has too little history for a v5 run (a v5 run needs at least 2 same-season terms with 20+ students), so the v5 forecast is shown on the real data, and anything that lists student rows is shown on the demo data. The repo is public and the projector is not. Open the app at `http://localhost:5173` (not `127.0.0.1`: the cookie needs `localhost`).
5. Record the whole run once on video as the backup. If the live demo fails, play the video and say so.

## Part A: coordinator, `grad_project`, course totals only (4 minutes)

Backend started with `DATABASE_URL` on `grad_project`. Do not open Advisor assignments, Messages, notifications detail or any page that lists students.

Sign in as the coordinator (`dramira`).

1. **Forecast runs.** Make a new Spring 2027 run with the current code before the meeting (about 25 seconds; do not use the earlier run `04f80315`, made before the cutoff fix). Open it. Say: one run, one seed, reproducible. Point at the label (`prediction v5`, seed, code version).
2. **Run page.** Show the table: expected students, likely range, "Sized on" (P80), lecture sections. Say: sections are sized on P80, not the mean.
3. **One course.** Open CSCI 315 and walk through `worked-example-csci315.md`: the "Where the demand comes from" table, then range, then sections.
4. **Accuracy card** ("Forecast against registrations") on a past term, e.g. Fall 2026 from the earlier run: show totals, weighted error, share inside the range. Say what it is: a measure on a term whose registrations we already hold.
5. **Course forecasts list.** Show the new range and sized-on columns.
6. **New run dialog.** Show the two switches (students who register without the prerequisite, students above the credit cap), the expected-intake fields (0 by default: the data holds no newer starters) and the offered-courses picker with the coordinator estimate. Do not start a run live (about 25 seconds); say so.
7. **Rules.** Open Credit limits, then Rules import: download the template, say that a bad file saves nothing.

## >>> SWITCH POINT: stop the backend, set `DATABASE_URL` to `grad_demo`, start it again, sign out, sign in as the advisor and student accounts of `grad_demo` (about 1 minute; rehearse it once). <<<

## Part B: advisor and student, `grad_demo` (4 minutes)

Backend on `grad_demo`. The coordinator accounts of `grad_demo` also exist if you want to show the older engine's page; do not present it as v5.

1. **Student** (`SYN-0001`): Plan page with progress marks, Custom plan, Add/drop check: pick a course to drop, check, send the request with a note.
2. **Advisor:** Add/drop requests, approve it. Say: approval is a record, there is no write-back to registration. Open the student's saved plan: save the engine's proposal, move a course, save. Show Expected graduation.
3. **Chat:** send a message student to advisor, show it arrive live in the other window (Server-Sent Events).
4. **Student again:** the request shows as approved, the saved plan appears above the proposal.

## Results slide (say it in this order)

Source: `docs/forecast-core-logic-v5.md`, "Re-score #3, production path" (the backtest goes through the same code real runs use). The judged terms are held out by agreement, not untouched.

| Judged term | Error vs "same season last year" | Sections within one | P80 coverage | Bias on modelled students |
|---|---|---|---|---|
| Spring 2026 | 0.296 against 0.841 | 96.1% | 0.780 | -11.4% |
| Fall 2026 | 0.264 against 0.740 | 96.1% | 0.780 | -9.9% |

- **Targets met: 3 of 4** (error, sections, coverage). The fourth, bias within 10%, is not met: Spring 2026 is -11.4% and the pooled figure is -10.7%; Fall 2026 is just inside on its own. Say "about 10 to 11% low". Do not round it.
- Limitations to state yourself: the judged terms were used in tuning; Fall 2023 and Spring 2024 are not prediction runs (too little history, the older mix runs there); the data holds no student who started after Spring 2025, so first-year courses need a typed intake; the doctors' Spring 2027 numbers were never received; Ayman has not reviewed the engine or the changed rules.
- **A line worth using:** we found a bug the backtest could not see. A run with a not-yet-graded cutoff inflated the Spring 2027 forecast by about 21% (3,616 seats and 92 lecture sections against 2,985 and 80 once fixed). We fixed it, labelled the wrong run, and changed the backtest to go through the same code real runs use. It is also why the coordinator stays the decision-maker.

## If they ask

- **Why not machine learning only?** Tried: a learned model alone tied the rules; the mix is what runs. Numbers in the BRIEF.
- **Why P80?** Under-sizing a section costs students; over-sizing costs a room. The coordinator can override either.
- **Is this deployed?** No. Before a public deployment: change the seed 020 passwords, secrets in environment variables only, HTTPS, login rate limit review, demo accounts on demo data only.
- **Is the student data safe?** The extract is anonymised (IDs encrypted by the doctor). It was once exposed by mistake in the public repo's history; the history was rewritten and a GitHub Support purge request is pending (Omar's to send).

## Not covered by this script

Arabic screens (read them yourself before the meeting), phones, the Word files and deck (open them once), Mailpit.
