# Project Charter

This charter states what the project builds, who is on the team and what each person owns, who the project helps in real life, and what minimum working demonstration it promises. It is written at the end of Phase 1, so each promise is followed by its status on 5 December 2026.

## Title

ACOPS: An Academic Course Offering Planning System for the Computer Science Program at Nile University.

## Team Members and Roles

- Omar Tarek Amer: full-stack and integration lead. Owns the API contract, the application layer, the student, advisor and administrator workflows, the administrator pages, the import pipeline and the final integration.
- Kamel Walid: back end A. Owns the database schema, migrations, seeds, queries and loaders.
- Ayman Essam: back end B. Owns the rules engine and the forecast engine.
- Hamza Salah: front end and AI, A. Owns the student screens and the shared pages; the retrieval corpus of the planned explanation layer.
- Abdelrahman Bassem: front end and AI, B. Owns the coordinator and advisor screens; the language-model generation of the planned explanation layer.

## Problem Statement and Who It Serves

Academic coordinators at Nile University cannot quickly and reliably tell how many students will need each course next term, and therefore how many lecture, tutorial and laboratory sections to open. The count depends on two bylaws, official study-plan sheets, prerequisite chains and per-student credit limits, and it is made by hand from spreadsheets. Late or wrong decisions follow, and students lose time on their way to graduation.

The project serves four groups. The academic coordinator, who decides the offering, gets a forecast with its evidence. Students get the courses they are expected to need and whether the prerequisites are met. Advisors get the progress and the expected courses of their assigned students. Administrators get the tools to keep the reference data and the accounts correct.

## Minimum Working Demonstration (MVP Success Criteria)

By the MVP checkpoint the system must run one real scenario from start to finish. The promise and its status:

- Import the registration extract and validate it: done. A command-line import records batches, issues and snapshots.
- Apply the bylaws, plan sheets, prerequisites and credit limits to every student: done.
- Produce a headcount and implied sections for every course of a chosen term: done.
- Let a coordinator open or close a lecture, tutorial or lab with notes, kept apart from the forecast: done.
- Show students and advisors their own views: done.
- Call an AI component in some form: not met. The explanation service is designed, not built.

## Scope

In scope: the Computer Science program, the offering forecast, the coordinator decision, and read-only student and advisor views. Out of scope: building a timetable, scheduling rooms, writing registrations back to a student information system, petitions, and internship workflows. Students on irregular paths and the advising module are reserved for Phase 2.

## Plan

The three-month plan, its owners and the status of each task are in the project plan and Gantt chart of this package.
