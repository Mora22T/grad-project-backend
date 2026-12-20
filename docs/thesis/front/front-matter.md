# Abstract

This thesis presents the Academic Course Offering Planning System (ACOPS), a decision-support system for the Computer Science program at Nile University. Each term, an academic coordinator must decide which courses to offer and how many lecture, tutorial and laboratory sections each needs. At Nile University this decision is made largely by hand from registration spreadsheets, two different bylaws, study-plan sheets and prerequisite rules, which makes it slow and hard to defend.

ACOPS replaces the manual count with a deterministic, explainable forecast. It reads the registration extract (1,005 students and 70,357 course rows from 2016 to 2026), applies the official study plans, prerequisite requisites and per-term credit caps of each bylaw, and assigns each student a probability of taking each course next term. The probabilities are summed into an expected headcount per course and converted into implied sections using configured class sizes. (The engine delivered at the end of the project, described in Chapter 4, replaces the sum by the mean of a seeded simulation and sizes sections on the 80th percentile.) The coordinator then records an opening decision, which is stored separately from the forecast so that the forecast is never overwritten by a human choice. Students and advisors have read-only views of their own plan and of the expected offerings, and every change is audited.

The prototype is implemented as a React front end, a Node.js API and a PostgreSQL database with 39 tables. It was checked with automated tests and with a 25-step end-to-end scenario on a copy of the real data. The first engine (the Phase 1 baseline, measured on 2026-12-05) forecast 1,790 student-course enrollments for Fall 2026 against 2,274 registered, a weighted absolute error of 0.496, on the term it was tuned on. The engine delivered at the end of the project (core logic v5) was scored by replaying past terms through the same code a real run uses. On Spring 2026 and Fall 2026 its weighted error is 0.296 and 0.264, against 0.841 and 0.740 for the same term's seats a year earlier; the implied lecture sections are within one section of those the registrations require for 96.1% of courses, and the 80th percentile covers the registrations for 78% of courses. It meets three of four targets; the bias target is not met, because the forecast is about 10 to 11% low. These two terms were used when the engine was tuned, so the figures are held out by agreement, not untouched, and they are not a claim of accuracy for Spring 2027, whose registrations do not exist yet. The thesis documents the remaining gaps and their causes.

The artificial-intelligence layer originally planned for the project, a retrieval-augmented explanation service, is designed but not implemented. The thesis states this limitation openly and lists the work needed to complete it.

**Keywords:** course offering planning; enrollment forecasting; higher education; prerequisite rules; decision support; explainability; PostgreSQL; Node.js; React.

# Acknowledgment

The team thanks its supervisors for their guidance on the scope of the project and on the academic rules that the system encodes. The team also thanks the Computer Science program staff who provided the anonymized registration extract and the study-plan sheets, and who answered questions about the bylaws during the project.

# List of Abbreviations

- ACOPS: Academic Course Offering Planning System
- AI: Artificial Intelligence
- API: Application Programming Interface
- CGPA: Cumulative Grade Point Average
- CI: Continuous Integration
- CLI: Command-Line Interface
- CS: Computer Science
- CSV: Comma-Separated Values
- DFD: Data Flow Diagram
- EN / AR: English / Arabic
- ERD: Entity-Relationship Diagram
- FR / NFR: Functional Requirement / Non-Functional Requirement
- JSON: JavaScript Object Notation
- JWT: JSON Web Token
- LLM: Large Language Model
- MAE: Mean Absolute Error
- MVP: Minimum Viable Product
- RAG: Retrieval-Augmented Generation
- REST: Representational State Transfer
- RTL: Right-to-Left
- SQL: Structured Query Language
- UC: Use Case
- UI / UX: User Interface / User Experience
- WAPE: Weighted Absolute Percentage Error
