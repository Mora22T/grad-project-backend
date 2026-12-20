# Appendix A: Project Plan and Gantt Chart

The plan below is the three-month Phase 1 plan of the project (24 tasks over 12 weeks, five owners). The last column states the status of each task on 5 December 2026. {tbl:gantt} lists the tasks, their owners and their weeks, and the status column is the result of this thesis: 22 of 24 tasks are done or integrated, one is partial and one is not done.

Table: {tbl:gantt} Project plan: tasks, owners, weeks and status
| ID | Task | Owner role | Weeks | Deliverable | Status |
|---|---|---|---|---|---|
| M1-01 | Team setup, repo, roles, Nile asks tracker | Fullstack | 1-1 | Repository + responsibilities + data-asks tracker | Done |
| M1-02 | Architecture + DB schema design | Backend | 1-2 | ERD + agreed 22-table schema | Done (39 tables now, 31 at the first delivery, not 22) |
| M1-03 | PostgreSQL implementation + migrations + CHECKs | Backend | 2-3 | Migrated PostgreSQL database | Done |
| M1-04 | Reference data: bylaws, courses, plans, requisites | Backend | 3-4 | Seeded reference data + data_gap records | Done |
| M1-05 | Backend foundation + auth/API shell | Fullstack | 2-4 | Backend service + authentication shell | Done |
| M1-06 | Frontend Vite shell + layout + auth UI | Frontend | 2-4 | Frontend shell and navigation | Done |
| M1-07 | Frontend LLM foundation / integration spike | Frontend | 3-4 | LLM integration proof-of-concept | Partial: interface entry points only |
| M2-01 | Registration import + validation | Backend | 5-6 | Import pipeline + validation report | Done (command line, recorded) |
| M2-02 | Rule engine: prerequisites / requisites | Backend | 6-7 | Eligibility rules | Done |
| M2-03 | Rule engine: caps + attempt_state + exclusions | Backend | 7-8 | Complete deterministic eligibility engine | Done |
| M2-04 | Rule-engine test cases + fixtures | Backend | 7-8 | Rule test suite | Done |
| M2-05 | Forecast: demand/headcount calculation | Backend | 8-9 | Headcount calculation | Done |
| M2-06 | Forecast: implied section calculation | Backend | 8-9 | Implied sections | Done |
| M2-07 | Forecast API + gaps/incomplete flags | Fullstack | 8-9 | Forecast API + unresolved/incomplete counts | Done |
| M2-08 | Frontend read-only forecast screens | Frontend | 8-9 | Forecast table/view | Done |
| M2-09 | LLM support layer / explanation prototype | Frontend | 8-9 | Optional thin LLM explanation layer | Not done |
| M3-01 | Coordinator forecast review UI | Frontend | 9-10 | Coordinator forecast screen | Done |
| M3-02 | Open/close controls: lecture/tutorial/lab | Frontend | 10-11 | Coordinator opening workflow | Done |
| M3-03 | Connect coordinator UI to backend APIs | Fullstack | 10-11 | End-to-end coordinator workflow | Done |
| M3-04 | Auth, errors, validation and integration hardening | Backend | 10-11 | Hardened prototype | Done |
| M3-05 | One-term demo dataset + seed/import script | Backend | 10-11 | Repeatable demo data | Done (real extract and synthetic fixtures) |
| M3-06 | End-to-end demo scenario + QA | Frontend | 11-12 | Verified demo path | Done (25-step scenario) |
| M3-07 | Documentation + screenshots + known gaps | Frontend | 11-12 | Demo/report material | In progress (this thesis and the manual) |
| M3-08 | Final prototype integration + demo rehearsal | Fullstack | 12-12 | Demo-ready prototype | Prototype integrated; rehearsal pending |

{fig:chart-gantt} draws the same plan as a Gantt chart, and {fig:chart-status} counts the tasks by status.

![{fig:chart-gantt} Project plan as a Gantt chart, colored by status](figures/chart-gantt.png)

![{fig:chart-status} Task status at the end of Phase 1](figures/chart-status.png)

The critical dependency chain of the plan was: schema, migrations and reference seeds; registration import and validation; deterministic rules; headcount; implied sections; forecast API; forecast screen; coordinator decisions; and the end-to-end demonstration. The plan deferred the hidden-semester error measurement, the full retrieval-augmented layer, the Phase 2 advising module and dynamic blocks, and kept the language-model work as a support track off the critical path.
