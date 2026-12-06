# Appendix C: Risk and Ethics Sheet

This appendix lists the main risks of the project, how likely and how serious each was judged to be, what was done about it, and what actually happened. It then states the sensitive data the system handles and how it is protected, and gives the questions and the consent text proposed for the user walkthrough that has not yet been carried out.

## C.1 Risks

{tbl:risks} lists the risks. The column "What happened" is written from the final state of the project, so it distinguishes risks that occurred from those that did not.

Table: {tbl:risks} Risk register

| Risk | Type | Likelihood | Impact | Mitigation | What happened |
|---|---|---|---|---|---|
| Rules of the bylaws, the course tables and the plan sheets disagree, so a rule is coded wrongly | Technical | High | High | An order of authority between sources, a data-gap register, automated tests of the rules, and a reference-data audit at the end of every seed | Occurred. Several rules changed during the project, and a disagreement between the senior-project credit rule and student behaviour remains open |
| The data is limited: letter grades only, anonymized identifiers, one extract and no multi-year registration history | Data | Certain | High | A letter mapping, a rule-based forecast that does not need training data, and honest metrics without a claim of accuracy | Occurred. It is the reason the forecast is rule-based and why the evaluation is limited to one term |
| The explanation service is not finished in time | Timeline | Medium | Medium | The language-model work was kept off the critical path from the start of the plan | Occurred. The service is designed but not built |
| A student record can be opened by anyone who knows a university ID, because students sign in with the ID alone | Privacy | Medium | High | The decision was taken knowingly by the project owner; sign-in is rate limited to 20 attempts per 15 minutes; identifiers are anonymized; the record holds academic data only | Residual risk accepted for the prototype; a second factor is needed before a real deployment |
| The front end and the back end drift apart when built in parallel | Coordination | High | Medium | A written API contract, a strict error envelope, and the removal of all mock data from the application | Occurred and corrected: contract differences surfaced when the pages moved to real data |
| A forecast is mistaken for a decision or an approval | Ethical | Medium | Medium | The decision is stored separately with the approver taken from the session; the forecast is read-only; the explanation layer is advisory | Not observed; no user testing has been carried out |

{fig:chart-risks} places the six risks on a likelihood and impact grid. R1 to R6 follow the order of {tbl:risks}.

![{fig:chart-risks} Risk matrix](figures/chart-risks.png)

## C.2 Sensitive Data and Ethics

The system holds the academic records of students: identifiers, course attempts, letter grades and the plan position derived from them. This is sensitive because it describes individuals, although it holds no health, biometric, financial or location data and no data about children.

The identifiers were anonymized (encrypted) by the data owner before the project received the file, so an identifier carries no meaning in itself. The file is stored outside the repository and is never committed. In the application, a student sees only their own record, an advisor sees only assigned students, and a graduated or transferred student cannot sign in and is left out of the forecast. Passwords of staff are stored only as Argon2id hashes, the log redacts cookies, tokens and passwords, and the audit log stores addresses with only their first two parts. Every change to data is recorded with the actor.

The forecast produces counts per course and no decision about an individual, so the risk of unfair treatment of a student is indirect: a course serving students on irregular paths could be under-forecast, which Chapter 4 states. The design requires that a person approves every decision.

## C.3 Proposed Walkthrough Questions and Consent Text

No user walkthrough has been carried out. The following is the proposal for it, with a coordinator and an advisor as participants. It has not been used.

The consent text would read: "You are invited to try a prototype that forecasts course demand for the Computer Science program. The session takes about 30 minutes. You will be asked to complete a short task and to answer questions about it. The data in the prototype is anonymized. Your answers will be used only to improve the system and for the project report, and you are not named in either. Taking part is voluntary and you may stop at any time without giving a reason."

The questions would be: (1) Can you find the forecast for next term and say how many sections the system suggests for one course? (2) Can you find which rule produced the number for one student? (3) What would you need to see before you trust a number enough to open or close a section? (4) Which part of the page was unclear? (5) What did you expect to find that was missing?
