# Appendix G: User and Administrator Manual

This manual explains how to use ACOPS in each of its four roles. It is written for a person who will use the system tomorrow: it says who should use it, what is needed, how to do the main task of each role, and what to do when something does not work. On-screen labels are in bold. The screens are shown in Chapter 5.

## G.1 Who Uses the System and What Is Needed

Students, advisors, coordinators and administrators use ACOPS in a web browser; no other software is needed. The system is opened at the address of the front end, which is http://localhost:5173 when it runs on the same computer. The address must use the name localhost, not 127.0.0.1, because the session cookie works only for localhost. The language is changed with the language button in the header, and the light or dark theme with the theme button; both choices are remembered.

{tbl:manual-access} shows how each role signs in and who creates its account.

Table: {tbl:manual-access} How each role signs in

| Role | Signs in with | Who creates the account |
|---|---|---|
| Student | The university ID only, on the sign-in page | Created automatically at the first sign-in, if the ID exists in the student record |
| Advisor | A username and password | The advisor signs up on the advisor sign-up page, or an administrator creates the account; a new advisor sees no student until one is assigned |
| Coordinator | A username and password | An administrator, with the command npm run user:create |
| Administrator | A username and password | An administrator, with the same command; the five team accounts are created locked and each owner sets a password once with npm run user:reset-password |

## G.2 Student

A student signs in with the university ID and lands on the **Dashboard**, which shows the cumulative GPA, the credits passed, the academic standing, the credit limit for the coming term and the plan position. **Academic data** shows the full record. **My courses** lists the courses still to pass on the official study plan, whether the prerequisites are met, and the opening decision where one exists. **Expected offerings** shows the courses the student is expected to need next term and the status of each (open, not open or not decided); selecting a course shows its details. The bell in the header shows notifications, for example when an advisor is assigned or when a decision changes a course on the plan.

## G.3 Advisor

An advisor sees only the students assigned to them. **Dashboard** summarizes the caseload and the students who need attention. **Students** lists the assigned students with progress, CGPA and standing, and a filter for flags; selecting a student opens the overview with the transcript, and **Courses** shows the remaining plan courses with eligibility. **Offerings** shows the offering information for courses that matter to the advisees. A student who has graduated or transferred is shown with history only, and the courses view says that only historical records are available.

## G.4 Coordinator

The main task is to forecast a term and record the opening decisions.

1. Open **Forecast runs** and choose the term. To make it the term the other pages start from, select **Set as planning term**.
2. Select **New run**. Choose the target term and the information cutoff, which must be an earlier term; the dialog proposes the newest term whose results are final. Start the run; it takes a few seconds.
3. Open the run to see the number of courses, how many are incomplete, the implied lecture, tutorial and lab sections, and the headcount of each bylaw. Open **Course forecasts** and **Section calculation** to see each course. A value shown as a dash means the data is missing; it is never zero.
4. Open **Decisions** and select **Add decision** or **Edit**. Choose open or close for the lecture, tutorial and lab. If the choice contradicts the implied sections, notes are required. Saving records the decision under your name, and the forecast numbers stay unchanged.
5. **History** lists every saved decision. **Rules**, **Study plans** and **Data gaps** show the rules the forecast used and the open questions. **Advisor assignments** moves students between advisors.

The **Explain** page and the AI chat button in the header are not connected, because the explanation service is not built, and they say so.

## G.5 Administrator

The administrator keeps the data and the accounts correct. **Users** creates staff accounts, changes roles and deactivates accounts, and records that a student graduated or transferred, which requires an evidence reference, ends the student's sessions and removes the student from the forecast. **Courses**, **Programs**, **Study plans**, **Bylaws**, **Credit limits**, **Grade scales** and **Terms** maintain the reference data; every change is written to **Audit** with who made it and what changed. **University data** shows the registrations with a check on each, and **Imports** shows the batches recorded by the command-line import, their row counts and their issues; an issue can be acknowledged after it has been reviewed. **Data gaps** is the register of rules and facts that are still missing. The registration extract is loaded with the command npm run db:import, with the option --again for a newer file. The class sizes are changed through the administrator API, because no screen exists for them yet.

## G.6 Common Problems

{tbl:manual-problems} lists the problems met most often and what to do about each.

Table: {tbl:manual-problems} Common problems and what to do

| Problem | Meaning | What to do |
|---|---|---|
| A page says "Not connected yet" | The page needs a part of the system that is not built, such as the explanation service | Nothing to do; the rest of the system is unaffected |
| You are returned to the sign-in page | The session ended: it expired after 8 hours, you signed out in another tab, or your password changed | Sign in again; the page you were on is offered after sign-in |
| A student cannot sign in and sees a message about the student status | The student is marked graduated or transferred | An administrator can restore the status with an evidence reference |
| A student cannot sign in with an unknown ID | The ID is not in the student record | Check the ID; an administrator can check the import |
| A course forecast is marked incomplete | Some students' data was missing or a rule was unresolved | Open the course forecast to see which counts apply; do not treat the number as final |
| A value shows a dash | The database has no source for the value | Do not enter a guess; record a data gap |
| A staff member forgot the password | There is no reset by email | An administrator runs npm run user:reset-password for that username, which also signs out the other sessions |
| The forecast looks too low for a course | The course may be an elective, a general-education course or one whose credits were not counted | See the limitations in Chapter 4 before acting on the number |
