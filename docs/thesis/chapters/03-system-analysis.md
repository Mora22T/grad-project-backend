# Chapter 3: System Analysis and Requirements

This chapter describes the system from the point of view of its users and its builders. It defines the roles, lists the functional and non-functional requirements with their implementation status, presents the use cases, and explains the architecture and the main diagrams. It then describes the database design, including the sensitivity of the data and who may see it, and the design of the user interface. Every requirement in this chapter is traced to the evidence in Chapter 5.

## 3.1 Introduction

The system was analysed in the order the project followed: first the people and their goals, then the requirements that follow from them, then the structure that can satisfy the requirements. Where a requirement was not completed, its status says so. The explanation requirement is the only one that is not implemented.

## 3.2 System Overview

ACOPS is a web system for one academic program. {fig:context} shows its boundary. Four kinds of people use it through a browser: students, advisors, coordinators and administrators. The only data that enters from outside is the registrar's registration extract, which an administrator loads with a command-line script. The explanation service shown with a dashed line is part of the design and is not built. Within the boundary, the system holds the reference data of the bylaws, the student record, the forecasts and the coordinator's decisions.

![{fig:context} System context diagram](figures/context.png)

The context diagram makes one decision visible: the browser never talks to the explanation service, and the extract is not uploaded through the browser. Both go through controlled paths on the server, which keeps the data entry points few and auditable.

## 3.3 User Roles

{tbl:roles} lists the four roles and what each may do. The role of an account is stored in the database and read on every request, so a role claimed by the browser is never trusted.

Table: {tbl:roles} User roles and permissions

| Role | Who | May do | May not do |
|---|---|---|---|
| Student | A student whose university ID exists in the student table | View own academic record, remaining plan courses with eligibility, expected offerings; read notifications | See any other student; change anything except own profile preferences |
| Advisor | Faculty member assigned a group of students | View the records, plan and expected offerings of assigned students; read notifications | See students who are not assigned; see a non-active student's plan |
| Coordinator | Academic coordinator | Run forecasts, review course forecasts and sections, save opening decisions, set the planning term, assign students to advisors, read data gaps and rules | Change reference data or user accounts |
| Administrator | Team member responsible for data and accounts | Manage users and student status, reference data, class sizes, imports and snapshots; review the audit log | Save an opening decision (not decided for the prototype) |

## 3.4 Functional Requirements

{tbl:fr} lists the functional requirements. Each is specific and testable, and the last column states whether it is implemented in the delivered prototype. The evidence for each is in Chapter 5 and Appendix F.

Table: {tbl:fr} Functional requirements

| ID | The system shall | Status |
|---|---|---|
| FR-01 | Let staff sign in with a username and password, and students sign in with their university ID alone | Implemented |
| FR-02 | Enforce the role of the signed-in account on every request, reading the role from the database | Implemented |
| FR-03 | Let a coordinator start a forecast run for a chosen target term and information-cutoff term, the cutoff being earlier than the target | Implemented |
| FR-04 | Assign each student a probability of taking each course in the target term by applying the ordered rules 0 to 7 to the plan sheet, the prerequisites and the attempt history | Implemented |
| FR-05 | Limit each student's candidate courses by the credit cap of their bylaw, CGPA and term, including the allowance for a graduating student | Implemented |
| FR-06 | Compute each course's headcount as the unrounded sum of the probabilities and its implied lecture, tutorial and lab sections from configured class sizes | Implemented in the first engine; changed in core logic v5 (mean over simulated draws, sections on the 80th percentile, Section 4.10.1) |
| FR-07 | Store, for every student-course pair that contributes, the rule that set the probability, so a run can be inspected and reproduced | Implemented |
| FR-08 | Mark a course forecast as incomplete when unresolved pairs or missing cap information affect it, and show missing values as empty, never as zero | Implemented |
| FR-09 | Let a coordinator save an opening decision per course and term with notes, taking the approver from the session, and require notes when the decision contradicts the implied sections | Implemented |
| FR-10 | Show the history of opening decisions, read from the audit log | Implemented |
| FR-11 | Show a student the remaining courses of their plan with eligibility and the expected offerings | Implemented |
| FR-12 | Show an advisor only the students assigned to them, and let coordinators and administrators assign and move students | Implemented |
| FR-13 | Let administrators maintain users, bylaws, courses, study plans, credit limits, grade scales, terms and programs, with every change audited | Implemented |
| FR-14 | Import the registration extract with a recorded batch, row-level issues and a versioned snapshot | Implemented (command line) |
| FR-15 | Keep a register of open data gaps and show it to coordinators and administrators | Implemented |
| FR-16 | Let an administrator mark a student graduated or transferred with an evidence reference, leaving them out of the forecast and blocking their sign-in | Implemented |
| FR-17 | Send in-app notifications for assignments, completed forecasts and saved decisions | Implemented |
| FR-18 | Write every data change to an append-only audit log | Implemented |
| FR-19 | Offer the interface in English and Arabic, in light and dark themes | Implemented |
| FR-20 | Let a coordinator choose the planning term and suggest a default information cutoff | Implemented |
| FR-21 | Let an administrator read and change the class sizes, with an optional override per course | Implemented (API only) |
| FR-22 | Explain in plain language, with evidence retrieved from the bylaws, why a course is expected to open | Not implemented (designed) |

## 3.5 Non-Functional Requirements

{tbl:nfr} lists the non-functional requirements and the measure used to check each. Measured values are reported in Chapter 5.

Table: {tbl:nfr} Non-functional requirements

| ID | Category | Requirement |
|---|---|---|
| NFR-01 | Security | Sessions use an httpOnly, SameSite=Strict cookie holding a signed token [@rfc7519] that expires after 8 hours; a sign-out ends the session on the server |
| NFR-02 | Security | Staff passwords are stored as Argon2id hashes [@rfc9106]; sign-in endpoints are rate limited to 20 attempts per 15 minutes per address |
| NFR-03 | Security | Every request body and query is checked against a strict schema [@zod]; any unexpected key, including a user id sent by the browser, is refused with HTTP 400 |
| NFR-04 | Privacy | Student identifiers in the extract are anonymized by the data owner; the extract is never committed to the repository; logs redact cookies, tokens and passwords |
| NFR-05 | Privacy | A student sees only their own record, and an advisor only assigned students |
| NFR-06 | Performance | A forecast run for all Computer Science students completes within a few seconds; read requests answer in tens of milliseconds |
| NFR-07 | Reliability | A forecast run is stored in a single transaction, and a second run with the same inputs reproduces every course row |
| NFR-08 | Auditability | Every change to data is written to the audit log in the same transaction, with the actor and the before and after values |
| NFR-09 | Data integrity | The database enforces rules with constraints and triggers, and the seeds end with an audit of the reference data |
| NFR-10 | Maintainability | Schema changes are versioned, reversible migrations; the business rules live in the server, not in the browser |
| NFR-11 | Usability and accessibility | The interface supports right-to-left layout, light and dark themes, and keyboard dismissal of dialogs; error pages explain what happened |
| NFR-12 | Portability | The system runs on Node.js and PostgreSQL 16 on any platform where they run; continuous integration runs the migrations, seeds and tests on a fresh database |

The security requirements were checked against the categories of the OWASP Application Security Verification Standard [@asvs] as a guide when the session and validation rules were designed.

## 3.6 Use Case Diagram and Use Case Descriptions

{fig:usecases-users} shows the use cases of students and advisors, and {fig:usecases-staff} those of coordinators and administrators. Every use case traces to at least one functional requirement: UC-01 to FR-01 and FR-02; UC-02 and UC-03 to FR-11; UC-04 and UC-05 to FR-12; UC-06 and UC-07 to FR-03 to FR-08; UC-08 to FR-09 and FR-10; UC-09 to FR-12; UC-10 and UC-11 to FR-13 and FR-16; UC-12 to FR-14 and FR-15; UC-13 to FR-17.

![{fig:usecases-users} Use cases of students and advisors](figures/usecases-users.png)

![{fig:usecases-staff} Use cases of coordinators and administrators](figures/usecases-staff.png)

The four use cases that carry the main scenario are described formally below. {tbl:uc06}, {tbl:uc08}, {tbl:uc02} and {tbl:uc09} follow the format of name, actor, preconditions, main flow, alternate flow and exception.

Table: {tbl:uc06} UC-06 Run a forecast

| Field | Description |
|---|---|
| Primary actor | Coordinator |
| Preconditions | Signed in as coordinator; the reference data is seeded; the registration extract is imported; at least two terms exist |
| Main flow | 1. The coordinator opens Forecast runs and chooses New run. 2. The coordinator selects the target term and an earlier information-cutoff term; the dialog proposes the newest finalised term as the cutoff. 3. The system reads the students, their attempts, the plan sheets, the rules and the class sizes. 4. The system applies rules 0 to 7 and the credit cap to each student-course pair. 5. The system sums the probabilities into headcounts and implied sections. 6. The system stores the run in one transaction and notifies the coordinators. 7. The coordinator reviews the run details. |
| Alternate flow | If the coordinator has set a planning term, it is preselected as the target |
| Exception | A cutoff that is not before the target is refused with an error; if the run fails, nothing is stored |

Table: {tbl:uc08} UC-08 Save an opening decision

| Field | Description |
|---|---|
| Primary actor | Coordinator |
| Preconditions | A completed forecast run exists for the term |
| Main flow | 1. The coordinator opens Offering decisions and selects a course. 2. The page shows the headcount and implied sections. 3. The coordinator chooses open or close for the lecture, tutorial and lab. 4. The system records the decision with the approver taken from the session. 5. The system writes the audit event and notifies the coordinators, and the affected students and their advisors when the decision changed. |
| Alternate flow | The decision matches the implied sections: no notes are required |
| Exception | The decision contradicts the implied sections and has no notes: refused with a validation error; a body that contains section counts or an approver is refused |

Table: {tbl:uc02} UC-02 View my plan and remaining courses

| Field | Description |
|---|---|
| Primary actor | Student |
| Preconditions | The student's university ID exists and the student is active |
| Main flow | 1. The student signs in with the university ID. 2. The student opens My courses. 3. The system shows the plan courses still to pass, whether the requisites are met, and the offering decision where one exists. |
| Alternate flow | A student with no plan sheet sees an empty list and an explanation, not an error |
| Exception | A graduated or transferred student cannot sign in |

Table: {tbl:uc09} UC-09 Assign students to an advisor

| Field | Description |
|---|---|
| Primary actor | Coordinator or administrator |
| Preconditions | At least one active advisor account exists |
| Main flow | 1. The actor opens Advisor assignments and selects students. 2. The actor chooses the advisor. 3. The system assigns the students, moving any who had another advisor. 4. The system writes the audit event and notifies the student, the new advisor and the previous advisor. |
| Alternate flow | Students already with the chosen advisor are left unchanged |
| Exception | An id that is not a Computer Science student is refused |

## 3.7 System Diagrams

### 3.7.1 System Architecture Diagram

{fig:architecture} shows the architecture. The browser talks only to the Node.js API. The API checks the session and the role, validates the input, and calls the forecast engine and the database. Command-line scripts handle migrations, seeds, imports and account maintenance directly on the database. The explanation service is drawn with a dashed line because it is designed but not built; the design keeps it behind the API, authenticated by a service key, so that the browser never reaches it and it never writes to the database.

![{fig:architecture} System architecture](figures/architecture.png)

### 3.7.2 Sequence Diagram

{fig:seq-forecast} shows the main scenario, running a forecast. The coordinator's request reaches the API, which checks the session and takes the role from the database before the engine runs. The engine reads the data, applies the rules, and stores all results in one transaction, so a failed run leaves nothing behind. {fig:seq-decision} shows the second half of the scenario, saving a decision. The approver is taken from the session, the decision, the audit event and the notifications are written together, and the response includes the implied sections so the coordinator can compare the choice with the forecast.

![{fig:seq-forecast} Sequence diagram: run a forecast](figures/seq-forecast.png)

![{fig:seq-decision} Sequence diagram: save an opening decision](figures/seq-decision.png)

### 3.7.3 Activity Diagram

{fig:activity-forecast} shows the activity performed for every student and course in a run. The ordered rules are grouped into exclusions, history checks and probability, followed by the credit-cap walk and the summation. The first matching rule decides. Chapter 4 gives each rule precisely.

![{fig:activity-forecast} Activity diagram: the forecast for one student and one course](figures/activity-forecast.png)

### 3.7.4 Data Flow Diagram

{fig:dfd} shows the flow of data. The registrar's extract passes through the import process into the student record and the import batches. The forecast process reads the reference data and the student record and writes forecast rows. The coordinator's review writes decisions, the audit log and notifications. The student and advisor views read the student record, the forecasts and the decisions without changing them. Administration is the only process that changes the reference data.

![{fig:dfd} Data flow diagram](figures/dfd.png)

### 3.7.5 Entity Relationship Diagram

The database delivered on 2026-12-05 had 31 tables, which are shown in three diagrams so that each stays readable; eight tables were added afterwards (chat messages, add/drop requests and their items, saved student plans and their slots, next-term intents, expected intake, and pool lines of a forecast run), so it now has 39, and the diagrams show the first 31. {fig:erd-reference} shows the reference data: a bylaw owns courses and credit limits, programs have tracks and plan templates, a plan template contains plan slots that point at courses, and courses have components (lecture, tutorial, lab) and requisites. {fig:erd-record} shows the student record and the forecast: a student has enrollments, a forecast row belongs to a course and a target term, forecast lines record the evidence per student, and an opening decision informs from a forecast row. {fig:erd-operations} shows accounts and operations: a student may have an account, an advisor may be assigned many students, and accounts receive notifications and appear in the audit log.

![{fig:erd-reference} Entity relationship diagram: reference data](figures/erd-reference.png)

![{fig:erd-record} Entity relationship diagram: student record and forecast](figures/erd-record.png)

![{fig:erd-operations} Entity relationship diagram: accounts and operations](figures/erd-operations.png)

## 3.8 Database Design

{tbl:tables} groups the 31 tables of the first delivery by purpose; the eight later tables are listed in Section 3.7.5. The design keeps the official sources as data, not code: bylaw rules, credit limits, grade scales, study plans and requisites are rows that an administrator can inspect and that the seeds can re-create, and the engine reads them at run time [@postgresql].

Table: {tbl:tables} Database tables by purpose

| Group | Tables | Purpose |
|---|---|---|
| Bylaw rules | bylaw, credit_limit, grade_scale, grade_scale_entry, standing_band, placement | The two bylaws, their credit caps by CGPA and term, grade points, standing bands and placement requirements |
| Curriculum | program, track, course, course_component, requisite | Programs and tracks, 146 courses of the two bylaws, their lecture, tutorial and lab components, and 132 prerequisite rows |
| Study plans | plan_template, plan_slot, elective_pool, elective_pool_course, course_equivalence | 16 official plan templates with 732 slots, elective pools, and the (empty) old-to-new equivalence |
| Student record | student, academic_term, enrollment, data_gap | 1,005 students, 31 terms, 31,125 enrollments, and the register of data gaps |
| Forecast | offering_forecast, forecast_line, offering_decision, class_size | Stored forecasts with their evidence, opening decisions, and class sizes |
| Accounts and operations | app_user, advisor_assignment, notification, audit_event | Accounts, advisor assignments, notifications and the audit log |
| Imports | import_batch, import_issue, data_snapshot | Recorded imports, their issues and versioned snapshots |

Three design choices are worth stating. First, a course belongs to exactly one bylaw, so the two bylaws never share course rows and their headcounts are never added. Second, the forecast stores unrounded headcounts and generates an incompleteness flag from four counters, so a number is never presented as certain when data is missing. Third, constraints and triggers in the database, such as the rule that a plan slot must point at a course of the same bylaw, protect the data even if application code is wrong.

Data sensitivity follows from the roles. {tbl:sensitivity} lists the sensitive data and who may read it.

Table: {tbl:sensitivity} Data sensitivity and access

| Data | Why it is sensitive | Who may read it |
|---|---|---|
| Student identifiers and grades (student, enrollment) | Identifies a student's academic record; the identifiers are anonymized by the data owner | The student (own), the assigned advisor, coordinators and administrators |
| Account credentials (app_user) | Password hashes and session versions | Never returned by the API; administrators see account names and roles |
| Birthdate and name on the profile | Personal data entered at onboarding | The account owner and administrators |
| Audit events | May contain before and after values and addresses | Administrators; the address is stored with only its first two parts |
| Notifications | Reveal assignments and decisions | The recipient only |
| Import issues | Contain student identifiers of skipped rows | Administrators |
| The registration extract | Contains the whole student record | Kept outside the repository, loaded only by an administrator with a command |

## 3.9 User Interface Design

The interface is a single-page application with one shell and a navigation menu chosen by role. {fig:navigation-users} shows the navigation of the student and advisor roles, which both start from the same landing page and sign-in, and {fig:navigation-staff} that of the coordinator and administrator. Students sign in with the university ID; staff use a username and password. Every signed-in page has the same header with notifications, language and theme controls and the profile menu.

![{fig:navigation-users} Navigation of the student and advisor roles](figures/navigation-users.png)

![{fig:navigation-staff} Navigation of the coordinator and administrator roles](figures/navigation-staff.png)

Several design choices follow from the users. The interface is available in English and Arabic with a full right-to-left layout and in light and dark themes, because the program's students and staff use both languages. Lists load with skeleton placeholders and report errors on the page with the server's reason where it is useful and a retry only where retrying can help. Dialogs close with the Escape key, and forms report errors beside the field that caused them. A page that no longer fits the user's session, such as a session that ended in another tab, shows a clear message and a link back to sign in. The coordinator pages follow the order of the work: runs first, then run details, then course forecasts and sections, then decisions.

## 3.10 Summary

This chapter defined four roles, 22 functional requirements of which 21 are implemented, and 12 non-functional requirements, and traced them to use cases. It presented the architecture and the main diagrams, the database design with the sensitivity of its data, and the design of the interface. The next chapter describes the forecasting method and the designed explanation layer in detail and evaluates the forecast against real registrations.
