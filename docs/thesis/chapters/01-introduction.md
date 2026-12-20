# Chapter 1: Introduction

This chapter introduces the problem that the project addresses and the context in which it arises. It states the objectives, identifies the people the system serves, defines what is and is not in scope, and gives an overview of the proposed solution and the contributions of the work. It ends with the organization of the rest of the thesis.

## 1.1 Background and Motivation

Every term, the Computer Science program at Nile University must decide which courses to open and how many sections of each to run. A course opened with too few seats leaves students unable to follow their study plan, and a course opened with too many wastes instructor time and rooms. The decision depends on how many students will want each course, and that number is not stored anywhere. It must be worked out from the students' transcripts, from the official study plan of each student's track, from the prerequisites of every course and from the credit limit that applies to each student in the coming term.

The program currently has two bylaws in force. Students who started in 2024 or earlier follow the old credit-system bylaw, with a 135-credit degree, and students who start in 2025 or later follow a newer bylaw with a different course list, different credit caps and four tracks. The two bylaws are independent: no course equivalence between them has been confirmed, so their demand cannot be added together. Within the old bylaw, each student follows one of several official study-plan sheets, chosen by track (Media or Big Data), by English placement (intensive or regular) and by mathematics placement (pre-calculus or calculus). A coordinator who wants to know how many students will take a third-year course therefore has to apply the prerequisite rules, the plan sheet and the credit cap to each student separately. Doing this by hand for a program with 726 active Computer Science students is slow, and the result is difficult to explain to a department chair who asks why a section was or was not opened.

Educational data has been studied for this kind of question. Surveys of educational data mining show that registration and performance records are widely used to support institutional decisions [@romero2020], and research on course timetabling and student sectioning has produced mature systems for building schedules once the demand is known [@schaerf1999; @rudova2011; @muller2010]. The step before scheduling, estimating demand for each course in the next term, is less often available to universities as a ready-made tool, and the tools that exist are commercial products tied to a specific student information system (Chapter 2). This project builds that missing step for one program, using the rules and the data of that program.

## 1.2 Problem Statement

Academic coordinators at Nile University cannot quickly and reliably determine how many students will need each course next term, and therefore how many lecture, tutorial and laboratory sections to open. The count depends on two bylaws, official plan sheets, prerequisite chains and per-student credit limits, and it is currently produced by hand from spreadsheets. The consequence is late or wrong opening decisions, last-minute section changes, and decisions that cannot be traced back to evidence. Students bear the cost: a course that closes or never opens delays their progress toward graduation, and advisors cannot tell them which courses to expect.

## 1.3 Project Objectives

The project has four objectives.

1. Produce a deterministic, repeatable forecast of the expected headcount of each course for a chosen term, derived from the official study plans, the prerequisite rules and the credit limits of each bylaw, so that every number can be traced to the rule that produced it.
2. Convert each headcount into implied lecture, tutorial and laboratory sections using configured class sizes, and keep the implied sections separate from the coordinator's decision so that a human choice never overwrites the forecast.
3. Give the coordinator a workflow to review the forecast, record an opening decision with notes, and see the history of decisions, with every change written to an audit log.
4. Give students and advisors read-only views of the plan, the remaining courses and the expected offerings, limited to the data each role is allowed to see.

A fifth, supporting objective was an explanation layer that describes in plain language why a course is expected to open. This objective is designed in the project but was not completed, and Section 1.5 and Chapter 4 state its status exactly.

## 1.4 Target Users

The system serves four roles. Two representative personas, built from these roles and from the project meetings, illustrate the needs. They are composites, not individual interviewees.

**The academic coordinator.** The coordinator is responsible for the term's course offering. Before registration opens, the coordinator needs to know which courses have enough demand, how many sections each implies, and which numbers are uncertain because the data is incomplete. The coordinator's pain today is that the count is manual, cannot be reproduced, and is hard to justify when a department chair or a student challenges it.

**The third-year student.** A student in the third year needs specific courses in order, because each unlocks the next. The student's pain is uncertainty: it is not clear which courses will be offered next term, whether a prerequisite is blocking a course, or whether a course the student failed will be available again.

Two further roles complete the system. The advisor supports a group of assigned students and needs to see their progress and the courses they will need. The administrator maintains the reference data, the user accounts and the imports, and answers for the integrity of the data.

## 1.5 Project Scope

The project is limited to the Computer Science program. Its scope was fixed early as a two-phase plan. Phase 1, the subject of this thesis, delivers the offering forecast: demand from the official plan sheets, prerequisite and credit-cap checks, headcount from per-student probabilities (the sum in the first engine, the mean of a seeded simulation in the delivered one; Section 4.10.1), implied sections, a separate coordinator decision, and read-only views for students and advisors. Phase 2 is designed but not built: dynamic offering blocks, an advising workspace, per-student custom plans and an advising assistant.

The following are outside the scope of Phase 1: building a timetable or scheduling rooms, writing registrations back to a student information system, handling petitions and exceptions, and managing internships as a workflow. Students on irregular paths, such as those with a reduced load or special approvals, are not modelled individually; they are left to the Phase 2 advising module.

The artificial-intelligence component of the original plan was an explanation service that retrieves passages from the bylaws and the forecast evidence and generates a short explanation. It is designed (Chapter 4) but not implemented in the delivered prototype. All forecasting in the delivered system is performed by the engine described in Chapter 4, which is repeatable: the same data and the same seed give the same numbers.

## 1.6 Proposed Solution Overview

The proposed solution is a web system with three layers: a React application for the four roles, a Node.js API that holds all business rules, and a PostgreSQL database that holds the reference data, the student record, the forecasts and the decisions. {fig:solution-overview} shows how data moves through the system. The registration extract is imported and validated. The rules engine combines it with the reference data, the study plans, prerequisites and credit caps, to decide for each student and each course how likely the student is to take that course next term. The probabilities are summed into a headcount and converted into implied sections. The coordinator reviews these numbers and records a decision, and students and advisors see the outcome. The dashed box marks the explanation layer, which is designed but not built.

![{fig:solution-overview} Proposed solution overview](figures/solution-overview.png)

A design rule runs through the whole system: the forecast is computed only by the Node engine, and any explanation component may describe the forecast but never compute eligibility, probabilities, sections or approvals. This keeps the numbers repeatable and testable.

## 1.7 Project Contributions

The project makes the following contributions.

- A rules engine that encodes the prerequisite, credit-cap and plan-sheet rules of two bylaws and produces a reproducible, traceable forecast, including the per-student evidence behind every headcount.
- A data model and import pipeline for the registration extract, with recorded batches, row-level issues and versioned snapshots, and an explicit register of open data gaps rather than guessed values.
- A coordinator workflow that separates the forecast from the human decision, with a full audit trail.
- Role-based student, advisor, coordinator and administrator interfaces in English and Arabic, with light and dark themes.
- A first measurement of the forecast against real registrations, including the negative results of rule variants that were tried and rejected (Chapter 4).

## 1.8 Thesis Organization

Chapter 2 reviews the research and the existing systems and identifies the gap. Chapter 3 presents the system analysis: requirements, use cases, architecture, diagrams, the database design and the interface design. Chapter 4 describes the forecasting method and the designed explanation layer, the data, the evaluation and the limitations. Chapter 5 describes how the system was built and tested and presents the walkthrough. Chapter 6 discusses the results, the challenges and limitations, and future work. The appendices contain the project plan, the weekly logs, the risk and ethics sheet, additional diagrams, the API documentation, the test cases, the user and administrator manual and the installation guide.

This chapter has introduced the problem of manual course offering planning at Nile University, the objectives and scope of the project and the proposed solution. The next chapter examines what research and existing products already offer and where they fall short for this program.
