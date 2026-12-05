# Chapter 6: Discussion, Conclusion, and Future Work

This chapter interprets the results, describes the challenges met during the project and the limits of the work, summarizes what was achieved, and proposes realistic next steps. It follows the same standard as the earlier chapters: where the delivered system falls short of the plan, the shortfall is stated.

## 6.1 Introduction

The project set out to give an academic coordinator a transparent forecast of the demand for each course, the sections that demand implies, and a recorded decision that is kept apart from the forecast. The chapter evaluates how far this was achieved by comparing the objectives of Chapter 1 and the requirements of Chapter 3 with the implemented system and the measurements of Chapters 4 and 5.

## 6.2 Discussion of Results

Three of the four objectives were met in full. The forecast is deterministic and traceable (objective 1): every headcount is the sum of probabilities, and every probability is stored with the rule that set it, so a coordinator can ask why a number is what it is and get an answer. The implied sections are derived from configured class sizes and kept separate from the decision (objective 2), and the coordinator workflow records the decision with the approver taken from the session and an audit trail (objective 3). The student and advisor views are read-only and limited to the data each role may see (objective 4). The fifth, supporting objective, the explanation layer, was not completed.

The measured accuracy should be read with care. On Fall 2026 the forecast totals 1,790 against 2,274 registered, with a weighted error of 0.496, and the implied lecture sections equal those the registrations require in 15 of 22 courses and are within one section in 20. For the coordinator the sections matter more than the headcount, and on that measure the forecast is useful for most courses: the third-year core courses, for example, are within about 13 percent of the registrations and imply the same lecture sections. The courses where the forecast fails are not random. They are the senior project, whose credit rule disagrees with how students actually register, the internship, electives and general-education courses where students choose among alternatives that the study-plan sheet does not name, and courses whose credits were not counted because the import could not match their codes. This pattern is a result in itself, because it points to the rules and data that need the program's attention before the forecast can improve, and it confirms the value of keeping the evidence of every probability.

The negative results of the rule variants are also informative. Carrying over every course a student has not passed overshot the registrations by more than 40 percent, because many students have not attempted an early course for reasons that the data cannot show. Only the narrowest rule, carrying over a course the student failed or withdrew from in the previous year, improved the error. This supports the decision to model only what the evidence supports and to leave other students to the Phase 2 advising module.

Compared with the research reviewed in Chapter 2, the project differs in method. The enrollment prediction studies learn from several years of registration behaviour [@shao2022; @khan2024], while this project applies the program's own rules exactly and uses rates only where the rules leave uncertainty, because only one extract was available. The two approaches are complementary: with a multi-year history from the university, a learned model could estimate the share of eligible students who actually register, which is the assumption the present engine cannot calibrate.

## 6.3 Challenges Faced

The first challenge was the data. The extract holds letter grades only, so the percentage pass tests of the bylaws could not be applied, and the identifiers are anonymized, so the year of a student could not be read from the identifier and had to be inferred from the earliest semester. Course codes in the extract do not always match the catalogue, which left 7,286 rows unmatched, of which 2,227 belong to Computer Science students. The team recorded these as issues and as open data gaps instead of guessing.

The second challenge was the rules. The bylaw text, the course tables and the study-plan sheets sometimes disagree, for example in a prerequisite that the table and the track diagram state differently, and in credit totals that were off by a course. The team resolved such conflicts by a documented order of authority, with the official track diagrams preferred over the bylaw tables, and recorded each answer. Several rules changed during the project, including the number of passed credits for the senior project, the definition of the first year, and the credit weight of one course, and each change was made in the seeds and the tests together.

The third challenge was coordination. Work was split between a back-end team and a front-end team, and the front end was first built on mock data. Moving to real data exposed contract differences that had been hidden, and the team removed all mock data from the application so that a missing route is visible as such. Stacked pull requests sometimes merged into their base branch instead of the main branch, which cost review time, and the team adopted the rule of merging stacks bottom-up and retargeting each pull request to the main branch first.

The fourth challenge was time. The explanation service was kept off the critical path from the start, and when the deterministic forecast, the workflows and the data work took longer than planned, the explanation layer was the part deferred. The scope decision was recorded, and this thesis reports it.

## 6.4 Project Limitations

The limitations are stated plainly. The explanation service is not implemented. The forecast has been evaluated on one term at one institution, the best rule variant was chosen on that term, and the reference counts only demand that was met. A number of rules rest on assumptions that the program has not yet confirmed, including the class sizes, the credit requirement for the senior project and the internship, and the meaning of several course codes. No student on the 2025 bylaw is present in the extract, so that bylaw's rules are implemented and tested on synthetic data only. Students on irregular paths are not modelled. The system has not been deployed, has not been tested with users, and its performance was measured only without concurrent load. Imports are run from the command line; there is no upload in the browser, no faculty roster, and no screen to edit the class sizes. The summer form for the new bylaw has no defined scenario and is not built.

## 6.5 Summary of Achievements

The project delivered a working prototype that runs the full scenario on real data: it imports the registration extract with recorded batches and snapshots, forecasts the demand of every course for a chosen term, derives implied sections, lets a coordinator record and audit opening decisions, and gives students, advisors and administrators their own views. It was built with versioned migrations, 274 automated tests that pass, and continuous integration, and it keeps an explicit register of the data gaps. It contributes a rule-driven, explainable forecast for a program whose own rules and data were not covered by the tools reviewed, and a measurement of that forecast against real registrations, including what did not work.

## 6.6 Conclusion

Planning a term's course offering at Nile University depends on rules that are exact and on behaviour that is uncertain. This project separated the two: it applies the bylaws, the plan sheets and the credit limits exactly, estimates the uncertain part from the program's own history, and records the human decision on its own. The result is a forecast whose every number can be traced and questioned, which a manual spreadsheet count could not offer. The first measurement against real registrations shows that the forecast already gives the right number of lecture sections for most courses, and that the largest gaps come from rules and data that the program can resolve. The system is a prototype and not yet a deployed service, and it does not yet contain the explanation layer that was planned, but it shows that the offering decision can be supported by evidence that is transparent and reproducible.

## 6.7 Future Work

The next steps are ordered by their value and by how realistic they are.

1. Implement the explanation service as designed: the bylaw corpus, the embedding and retrieval step, the generation with evidence only, the route in the Node server, and an evaluation of the explanations with coordinators.
2. Resolve with the registrar the open questions that limit accuracy: the credit rule for the senior project and the internship, the courses that the import could not match, the class sizes, and the confirmed students of the 2025 bylaw, then rerun the evaluation.
3. Obtain registration history from several terms and evaluate the forecast on a held-out semester with the mean absolute error, then calibrate the probability that an eligible student registers instead of assuming one.
4. Test the system with a coordinator and an advisor under a consent procedure, and record the usability findings.
5. Deploy the system to a server with a production database, secret management and HTTPS, and add upload of the extract with the same recording of batches and issues.
6. Add the Phase 2 modules that the design reserves: per-student plans for irregular students, an advising workspace and dynamic offering blocks, and, if time allows, a timetable stage that consumes the opening decisions.

This chapter has shown that the objectives of the project were largely achieved, that the remaining gaps are known and have causes, and that a realistic path to complete the work exists.
