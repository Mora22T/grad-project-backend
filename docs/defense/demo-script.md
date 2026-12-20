# Demo script (about 10 minutes)

Written 2026-12-20 for the meeting with the doctor and the TAs. Everything shown on screen is either course totals (real data) or the SYN demo fixtures. **Never open a page that lists real student rows** (advisor students, student pages, imports detail). The repo is public.

## Before you start (5 minutes, do it once)

1. Both backend and frontend on `main`, `npm ci` done. Backend `.env` has `SMTP_HOST=` empty for the demo so no email leaves the machine (or keep it, if you want to show the email: it goes to your own mailbox through `MAIL_TO_OVERRIDE`).
2. Real database `grad_project` has the add/drop and student-plan tables (applied 2026-12-20, backup `~/db-backups/grad_project_20261220_1834_before_adddrop_plan_migrations.dump`). Keep the backup until after the demo.
3. Demo database with the SYN fixtures, for the student and advisor parts:
   `createdb -O grad_app -T grad_project_test grad_demo` (no open connections to `grad_project_test`), then set the staff passwords once with `npm run user:reset-password -- --username <name>` (hidden prompt). Student sign-in uses the shared student password from `STUDENT_PASSWORD`.
4. Two ways to run it: Part A with `DATABASE_URL` on `grad_project`, Part B restart the backend with `DATABASE_URL` on `grad_demo` (student IDs `SYN-0001` to `SYN-0010`). Open the app at `http://localhost:5173` (not `127.0.0.1`: the cookie needs `localhost`).
5. Record the whole run once on video as the backup. If the live demo fails, play the video and say so.

## Part A: coordinator, real data, course totals only (4 minutes)

Sign in as the coordinator (`dramira`).

1. **Forecast runs.** Make a new Spring 2027 run with the current code before the meeting (about 25 seconds; do not use the earlier run `04f80315`, made before the cutoff fix). Open it. Say: one run, one seed, reproducible. Point at the label (`prediction v5`, seed, code version).
2. **Run page.** Show the table: expected students, likely range, "Sized on" (P80), lecture sections. Say: sections are sized on P80, not the mean.
3. **One course.** Open CSCI 315 and walk through `worked-example-csci315.md`: the "Where the demand comes from" table, then range, then sections.
4. **Accuracy card** ("Forecast against registrations") on a past term, e.g. Fall 2026 from the earlier run: show totals, weighted error, share inside the range. Say what it is: a measure on a term whose registrations we already hold.
5. **Course forecasts list.** Show the new range and sized-on columns.
6. **New run dialog.** Show the two switches (students who register without the prerequisite, students above the credit cap), the expected-intake fields (0 by default: the data holds no newer starters) and the offered-courses picker with the coordinator estimate. Do not start a run live (about 25 seconds); say so.
7. **Rules.** Open Credit limits, then Rules import: download the template, say that a bad file saves nothing.

## Part B: advisor and student, demo data (4 minutes)

Restart the backend on `grad_demo`.

1. **Student** (`SYN-0001`): Plan page with progress marks, Custom plan, Add/drop check: pick a course to drop, check, send the request with a note.
2. **Advisor:** Add/drop requests, approve it. Say: approval is a record, there is no write-back to registration. Open the student's saved plan: save the engine's proposal, move a course, save. Show Expected graduation.
3. **Chat:** send a message student to advisor, show it arrive live in the other window (Server-Sent Events).
4. **Student again:** the request shows as approved, the saved plan appears above the proposal.

## Results slide (say it in this order)

Source: BRIEF §8, "Core logic v5 in runs", official re-score with the engine frozen. These numbers are held out by agreement, not untouched.

- Judged terms Spring 2026 and Fall 2026: weighted error 0.317 and 0.287, against 0.841 and 0.740 for "same season last year". Sections within one: 96.0% and 96.1%. P80 coverage 0.714 and 0.760 (target 75 to 85%). Bias on modelled students about -12% and -8%. **Targets met: 2 of 4.**
- After a second round (the upper bound, spends the same terms twice): 3 of 4 (coverage met, bias not).
- Limitations to state yourself: forecasts run about 10% low; the judged terms were used in tuning; the data holds no student who started after Spring 2025, so first-year courses need a typed intake; the doctors' Spring 2027 numbers were never received; Ayman has not reviewed the engine or the changed rules.

## If they ask

- **Why not machine learning only?** Tried: a learned model alone tied the rules; the mix is what runs. Numbers in the BRIEF.
- **Why P80?** Under-sizing a section costs students; over-sizing costs a room. The coordinator can override either.
- **Is this deployed?** No. Before a public deployment: change the seed 020 passwords, secrets in environment variables only, HTTPS, login rate limit review, demo accounts on demo data only.
- **Is the student data safe?** The extract is anonymised (IDs encrypted by the doctor). It was once exposed by mistake in the public repo's history; the history was rewritten and a GitHub Support purge request is pending (Omar's to send).

## Not covered by this script

Arabic screens (read them yourself before the meeting), phones, the Word files and deck (open them once), Mailpit.
