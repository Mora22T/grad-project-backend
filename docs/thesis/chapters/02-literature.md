# Chapter 2: Literature Review and Existing Solutions

This chapter reviews the academic work and the existing products that are closest to the problem of estimating course demand and planning course offerings. It compares them with the needs identified in Chapter 1, states the gaps that remain, and explains how the project addresses them. Where a claim about a commercial product comes from the vendor's own material, the text says so, because such claims are not independent evidence.

## 2.1 Introduction

Planning a term's course offering has two parts. The first is demand estimation: how many students will want each course. The second is scheduling: placing the sections that result in rooms and time slots, and assigning students to them. Most published work concerns the second part. This review therefore covers both, so that the position of the project, which addresses the first part for a specific program, is clear. Section 2.2 reviews the research, Section 2.3 the existing systems, Section 2.4 compares them, and Sections 2.5 and 2.6 state the gaps and how the project responds.

## 2.2 Research Literature Review

**Timetabling and sectioning.** Schaerf surveys the formulations of the automated timetabling problem and the techniques used to solve it, from operations research and artificial intelligence, including genetic algorithms, tabu search and constraint satisfaction [@schaerf1999]. The survey shows that timetabling is a well-studied optimization problem whose input is a known set of courses and sections. It does not address how the number of sections is decided. Rudová, Müller and Murray describe the course timetabling system used at Purdue University, which handles a large and complicated real problem each term and relies on constraint-based search with soft constraints [@rudova2011]. Müller and Murray extend the same line of work to student sectioning, assigning students to course sections while respecting their requests, and they combine sectioning during timetabling, batch sectioning after it and online sectioning for later changes [@muller2010]. These works are mature and have been applied at scale. Their relevance to this project is as the consumer of its output: once a coordinator decides how many sections to open, such a system can schedule them. The project does not repeat this work, and the scope in Chapter 1 excludes timetabling for that reason.

**Enrollment and course-demand prediction.** Shao and colleagues study course enrollment prediction at San Diego State University using registration records from 2010 to 2019 and compare a heuristic that relies mainly on recent semesters with machine-learning methods, focusing on a large course with variable enrollment [@shao2022]. Khan and Polyzou propose estimating next-semester enrollment in each course by first running a course recommendation model for each student and then aggregating the recommendations, and they compare this approach with time-series, regression and baseline models [@khan2024]. Both studies work at one institution, learn from several years of past registration behavior, and treat the prediction as a statistical problem. They show that course-level demand can be estimated from records, and they motivate the use of historical rates in this project. They also show a limit that matters here: the approaches depend on long histories of how students actually registered, which the project did not have beyond one extract. The general toolbox for forecasting from historical series is described by Hyndman and Athanasopoulos [@hyndman2021]; the project uses only its basic idea of estimating rates from past observations, because the data is not a regular time series.

**Educational data and decision support.** Romero and Ventura survey educational data mining and learning analytics, including the data sources, methods and objectives that recur in the field, and show that institutional records are routinely used to support academic decisions [@romero2020]. This supports the premise of the project, that registration records can inform the offering decision, while also reminding that such uses involve student data and need careful handling, which Chapters 3 and 4 address.

**Explainable and human-centred AI.** Because a coordinator must defend a section decision, an unexplained number is of limited use. Guidotti and colleagues survey methods for explaining systems whose reasoning is hidden from the user, and note that opacity is both a practical and an ethical problem [@guidotti2018]. Amershi and colleagues propose eighteen guidelines for human-AI interaction, including making clear what the system can do and how well, and supporting efficient correction when it is wrong [@amershi2019]. Retrieval-augmented generation, introduced by Lewis and colleagues, combines a language model with a retrieval step over an external document index so that generated text can be grounded in retrieved passages [@lewis2020], and sentence embeddings of the kind described by Reimers and Gurevych make such retrieval practical [@reimers2019]. These works guide the design of the explanation layer in Chapter 4: the layer retrieves bylaw text and the forecast evidence and only describes them, and a human approves the decision.

## 2.3 Existing Systems and Applications

Four systems are relevant. The first is research-grade and open source, and three are commercial. The descriptions below come from the project and vendor pages, which were read in December 2026; capabilities stated by vendors are reported as claims.

**UniTime.** UniTime is an open-source university timetabling system covering course timetabling, examination timetabling, student scheduling, instructor scheduling and event management, and it grew out of the research at Purdue University described above [@unitime]. It takes a known course and section structure as input. It does not forecast how many sections are needed from the study plans and the prerequisite rules of a program.

**Ad Astra.** Ad Astra offers a student-demand forecasting module that, according to the vendor, predicts course demand from student pathway data and historical enrollment, and gives enrollment ranges and demand recommendations before registration opens [@adastra]. This is the closest commercial counterpart to the project. It is a proprietary product with quote-based pricing, and the public material does not describe how the bylaws of an individual institution are encoded.

**Coursedog.** Coursedog provides course demand projections that appear in its scheduling interface as a predicted demand per course, with demand shown as overfilled, underfilled or balanced, according to the vendor [@coursedog]. The same limits apply: the material is vendor-authored, the product is commercial, and it depends on integration with the institution's student information system.

**Ellucian Degree Works.** Degree Works is a degree audit and planning product in which students compare completed and planned courses with degree requirements, run what-if scenarios and build educational plans on templates [@degreeworks]. It addresses the student's view of requirements rather than the institution's section planning.

## 2.4 Comparative Analysis

{tbl:comparison} compares what the reviewed research and products cover with the needs of the project. A dash means that the sources reviewed do not describe the capability; it does not prove that the capability is absent.

Table: {tbl:comparison} Needs of the project compared with the research and the existing systems reviewed

| Need | Research reviewed | Existing systems reviewed | Status in ACOPS |
|---|---|---|---|
| Course-level demand estimate | Statistical and machine-learning prediction from several years of history [@shao2022; @khan2024] | Demand forecasting modules (vendor claims) [@adastra; @coursedog] | Implemented: rule-based forecast |
| Demand derived from official plan sheets and prerequisite chains | Not the focus | Pathway data (Ad Astra, vendor claim); degree audit for the student view [@degreeworks] | Implemented |
| Rules of two independent bylaws, including credit caps by CGPA | Not described | Not described in public material | Implemented |
| Implied number of lecture, tutorial and lab sections | Not the focus | Predicted demand per course; sections set by users | Implemented, with configurable class sizes |
| Human decision kept separate from the forecast, with audit | Human-AI guidelines [@amershi2019] | Not described in public material | Implemented |
| Per-student evidence for every number | Explainability surveys [@guidotti2018] | Not described in public material | Implemented (forecast lines) |
| Scheduling of the resulting sections | Mature [@schaerf1999; @rudova2011; @muller2010] | UniTime [@unitime] | Out of scope |
| Natural-language explanation grounded in bylaw text | Retrieval-augmented generation [@lewis2020] | Not described | Designed, not implemented |
| Works with letters-only grades and a single extract | Studies use several years of detailed history | Integrates with the institution's own system | Implemented |

## 2.5 Identified Gaps

In the research, demand prediction studies learn from several years of detailed registration history at one institution and report statistical accuracy [@shao2022; @khan2024]. Within the sources reviewed, none encodes the study-plan sheets and bylaw rules of an individual program as explicit, checkable logic, and none keeps a human decision separate from the forecast in an auditable way. The timetabling literature assumes that the sections to schedule are already decided [@schaerf1999; @rudova2011].

In the products, demand forecasting exists but is commercial, closed and tied to a student information system, and the public material does not show how the rules of a particular institution's bylaws are represented [@adastra; @coursedog]. For a program that keeps its records in spreadsheets, holds only letter grades, and operates under two independent bylaws, none of the reviewed systems is described as a fit that can be adopted and defended without extensive configuration. The gap is therefore not the absence of any forecasting tool but the absence of a transparent, rule-driven one for this program and this data.

## 2.6 How the Proposed Project Addresses the Gaps

Each gap maps to a part of the system. The need for a forecast that follows the program's own rules is met by the rules engine of Chapter 4, which reads the plan sheets, the prerequisites and the credit caps stored for each bylaw. The need for traceability is met by storing a forecast line for every student-course pair that contributes to a headcount, so a coordinator can see which rule produced each probability. The need for a human decision that does not overwrite the forecast is met by storing offering decisions in their own table, with the approver taken from the session and every save written to the audit log. The need for a system that works with the data the program actually has is met by an import pipeline built for the letters-only extract and by an explicit register of data gaps. The need for a grounded explanation is addressed by a designed retrieval-augmented layer that is not yet implemented, and this is stated as a limitation in Chapter 6.

## 2.7 Summary

The research shows that timetabling is mature and that course demand can be predicted from long registration histories, and the commercial products offer demand forecasting as closed, integrated services. What is missing for a program like Computer Science at Nile University is a transparent forecast driven by its own bylaws and plan sheets, working from the data it has, with the human decision kept separate and auditable. The next chapter turns this into requirements and a system design.
