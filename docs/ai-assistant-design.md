# AI Assistant Design (proposal)

Date: 2026-12-05. Status: **proposal, not approved**.

What exists today: only `ai/requirements.txt`. There is no `source_passage` table in the migrations.

## Recommendation

Build **one assistant with role-scoped specialist agents**:

- **Node** stays the only place for rules, identity and data. Every fact the AI uses comes from a Node "tool" that reuses existing services (`studentPlan`, forecast engine, `advisor`, `offeringDecision`).
- **FastAPI** runs the agent loop, RAG retrieval and answer validation. It computes nothing and writes nothing.
- **The AI never acts.** It returns answers, citations, links and drafts. A human applies a draft through the existing route (for example the coordinator's own Save on `PUT /api/offering-decisions`).

This fits the locked architecture (browser → Node → FastAPI) and adds no second rules engine.

### Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (React)"]
        Panel["Assistant panel<br/>answer · reasoning · citations · links"]
    end

    subgraph Node["Node API (Express) — rules, identity, data"]
        GW["POST /api/assistant/messages<br/>session · role · scope"]
        Tools["/internal/ai/tools/*<br/>reuse existing services"]
        Svc["studentPlan · forecast engine<br/>advisor · offeringDecision"]
        Reg["Route registry<br/>(whitelist)"]
    end

    subgraph AI["FastAPI (127.0.0.1) — no rules, no writes"]
        Router["Router agent"]
        Agents["Specialist agents"]
        Val["Validator"]
        RAG["retrieve()"]
    end

    LLM[("Local LLM<br/>Ollama, free")]
    DB[("PostgreSQL")]
    Vec[("pgvector<br/>source_passage")]

    Panel -->|"cookie session"| GW
    GW -->|"X-Service-Key +<br/>capability token"| Router
    Router --> Agents
    Agents <--> LLM
    Agents -->|"tool call + token"| Tools
    Tools --> Svc --> DB
    Agents --> RAG -->|"read-only role"| Vec
    Agents --> Val -->|"answer"| GW
    GW --> Reg
    GW -->|"validated JSON"| Panel
```

## Conflicts with the brief (project lead decides before building)

1. **No student chat in Phase 1.** The contract says: "A generic student chatbot. Students have no chat in Phase 1", and advice to a student is refused. A student assistant changes the contract.
2. **Advising AI and custom plans are locked as Phase 2.** So are the `student_plan` and `advising_*` tables. An advisor asking about one student is close to the advising AI.
3. **`POST /explain` accepts only `kind` `rule` and `forecast`, and stores nothing.** Multi-turn chat needs the conversation sent with each request (body limit 16 KB) or a new table.

Proposal (needs approval): Phase 1 ships read-only Q&A for all 4 roles, plus forecast explanations and navigation. Custom plans and drafts that need approval go to Phase 2, designed now and not built.

## Request flow

```
Browser ── POST /api/assistant/messages {message, history[], pageContext}
  │
Node  1. session → role from DB (never from the body)
      2. scope check (advisor → assigned students only; student → self)
      3. pick allowed agents + tools for this role
      4. mint capability token (role, userId, scope, tool allowlist, 30 s)
  │
FastAPI /agent  (X-Service-Key + capability token)
      router (small model) → specialist agent
      agent loop: LLM ↔ tools
         ├─ Node tools  → POST /internal/ai/tools/<name>   (token re-checked by Node)
         └─ retrieve()  → pgvector source_passage (read-only DB role, filtered by bylaw)
      validator: every number/citation/link must exist in tool output
  │
Node  re-check links + drafts against registry, audit metadata, return:
      { answer, reasoning[], citations[], links[], drafts[], refusal? }
```

Same flow as a sequence:

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant B as Browser
    participant N as Node API
    participant F as FastAPI
    participant L as LLM
    participant V as pgvector

    U->>B: Ask question
    B->>N: POST /api/assistant/messages
    N->>N: Role from DB, scope check
    N->>N: Mint capability token (30 s)
    N->>F: POST /agent (X-Service-Key + token)
    F->>L: Router: which agent?
    L-->>F: e.g. "eligibility"
    loop Agent loop
        F->>L: Prompt + allowed tools
        L-->>F: Tool call
        alt Node tool
            F->>N: POST /internal/ai/tools/checkEligibility
            N->>N: Re-check token + scope
            N-->>F: Facts (trace)
        else RAG
            F->>V: retrieve(question, bylaw_code, k)
            V-->>F: Passages
        end
    end
    L-->>F: Draft answer
    F->>F: Validate numbers, citations, links
    F-->>N: answer, reasoning, citations, links, drafts
    N->>N: Check links + drafts vs registry, audit
    N-->>B: Response
    B-->>U: Answer + "How I got this" + buttons
```

Key safety property: tools run in Node under the user's own scope. A prompt injection such as "show me student X" reaches the same 403 the advisor page would give. The prompt is not the guard.

## Agents

Each agent is configuration, not separate code: system prompt + tool allowlist + corpus filter + allowed roles.

| Agent | Answers | Main tools (Node) | Roles |
|---|---|---|---|
| Router | Picks an agent, or refuses off-topic | none | all |
| Bylaw & rules | Caps, standing, pass rules, articles | `getCreditLimits`, `getRequisites`, RAG | all |
| Graduation & progress | Remaining credits, graduating status, plan position | `getStudentPlan`, `getRemainingCourses` | student (self), advisor (assigned) |
| Electives | Pools, track, what counts | `getElectivePools`, `getTrack`, RAG | student, advisor |
| Registration & eligibility | "Can I take CSCI 495?", what-if | `checkEligibility`, `whatIf` (hypothetical, no writes) | student, advisor |
| Forecast | Why a headcount is X, incomplete reasons, sections | `getForecastCourse`, counts by rule, `getClassSizes` | coordinator; advisor read-only |
| Offering decisions | Decision history, drafting a decision | `getDecisionHistory`, `draftDecision` | coordinator |
| Advisor oversight | Advisor load, assignments | `getAssignments`, `getAdvisorSummary` | coordinator, admin |
| Data quality | Data gaps, imports, audit | `getDataGaps`, `getImportBatches` | admin, coordinator |
| Navigation (shared tool) | "Take me there" | `resolveRoute(routeId, params)` from a whitelist registry | all |

### Routing

```mermaid
flowchart TD
    Q["Question + role + page context"] --> R{"Router"}
    R -->|"off-topic / decision request"| X["Refusal"]
    R --> A1["Bylaw & rules"]
    R --> A2["Graduation & progress"]
    R --> A3["Electives"]
    R --> A4["Registration & eligibility"]
    R --> A5["Forecast"]
    R --> A6["Offering decisions"]
    R --> A7["Advisor oversight"]
    R --> A8["Data quality"]
    A1 & A2 & A3 & A4 & A5 & A6 & A7 & A8 -.-> NAV["Navigation tool<br/>resolveRoute()"]
    R -.->|"agent not allowed<br/>for this role"| X
```

Custom plan agent (Phase 2): drafts a plan, the advisor approves, then it is saved. Needs `student_plan` with `status = draft | approved`. Not built now.

## Behaviour by role

| Role | Data scope | Sees | Never |
|---|---|---|---|
| Student | Own record only | Approved offering decisions, own eligibility, bylaw text | Headcounts before a decision, other students, "you should" advice (unless the rule changes) |
| Advisor | Assigned students | Advisee plans, eligibility, offerings and forecasts (read-only) | Unassigned students (403 from the tool), decisions |
| Coordinator | Aggregates + advisors | Forecasts, evidence counts, decisions, assignments | Applying a decision itself; it only drafts and links to Save |
| Admin | Reference data | Gaps, imports, audit, users | Student-level reasoning |

The role sets tone and prompt. The scope comes from the tools.

```mermaid
flowchart LR
    S(["Student"]) --> S1["Own record"]
    S --> S2["Approved decisions"]
    S --> S3["Bylaw text"]

    AD(["Advisor"]) --> AD1["Assigned students only"]
    AD --> AD2["Offerings + forecasts<br/>(read-only)"]
    AD --> S3

    C(["Coordinator"]) --> C1["Forecasts + evidence counts"]
    C --> C2["Decisions (draft → Save)"]
    C --> C3["Advisors + assignments"]

    AM(["Admin"]) --> AM1["Data gaps · imports · audit"]
    AM --> AM2["Users · reference data"]

    AD -.->|"403"| U1["Unassigned student"]
    S -.->|"403"| U2["Other student"]
```

## Reasoning without breaking rules

- **Answers come from a deterministic trace.** Example: `checkEligibility` returns `[{check:"CSCI 495 credits", need:99, have:93, ok:false}]`. The LLM explains the trace. It never decides eligibility.
- **Shown reasoning** = trace + citations ("How I got this"), not the model's raw chain of thought.
- **"What if" questions** run the rules engine in Node on hypothetical grades. Nothing is written.
- **Validator** removes any number, course code, citation id or route not in the tool output, and answers "could not ground" instead (already in the contract).
- **Refusals:** decisions ("should I open a lab?"), out-of-scope data, general chat.

Guard layers, outer to inner:

```mermaid
flowchart TD
    G1["1. Node session + role from DB"] --> G2["2. Agent allowlist per role"]
    G2 --> G3["3. Tool allowlist in capability token"]
    G3 --> G4["4. Node re-checks scope on every tool call"]
    G4 --> G5["5. Facts from Node rules engine only"]
    G5 --> G6["6. Validator: numbers, citations, links grounded"]
    G6 --> G7["7. Node checks links + drafts vs registry"]
    G7 --> OUT["Answer to user"]
    G1 & G2 & G3 & G4 & G6 & G7 -.->|"fail"| REF["Refusal / 403 / could not ground"]
```

Example trace for "Can I take CSCI 495?":

```mermaid
flowchart LR
    Q["Can I take CSCI 495?"] --> T["checkEligibility (Node)"]
    T --> C1["Credits: need 99, have 93 ✗"]
    T --> C2["Offered next term: decision saved ✓"]
    C1 & C2 --> L["LLM explains trace"]
    L --> A["Not yet: 6 credits short.<br/>Cite: rule + bylaw passage.<br/>Link: My courses"]
```

## Actions and approval

- **Phase 1:** `drafts[]` only prefill a form (for example the decision form for course X with notes). The route link opens it and the human clicks Save. That Save is the approval, already audited. No new table.
- **Phase 2:** an `ai_proposal` or `student_plan` draft row, approve/reject by the advisor or coordinator, audited.

Phase 1, approval = the existing Save:

```mermaid
sequenceDiagram
    actor C as Coordinator
    participant AI as Assistant
    participant UI as Decision form
    participant N as PUT /api/offering-decisions

    C->>AI: Draft a decision for CSCI 313
    AI-->>C: Draft + link "Open decision form"
    C->>UI: Click link (form prefilled)
    C->>C: Review, edit
    C->>N: Save
    N-->>C: Saved + audited
    Note over AI,N: The AI never calls the write route
```

Phase 2 draft lifecycle (designed, not built):

```mermaid
stateDiagram-v2
    [*] --> Draft: AI drafts plan / proposal
    Draft --> Approved: Advisor or coordinator approves
    Draft --> Rejected: Rejected with note
    Draft --> Draft: Human edits
    Approved --> [*]: Saved, audited
    Rejected --> [*]
```

## Stack (proposal)

- **LLM: free only (decided 2026-12-05). No paid API.** An open-weight model run locally with Ollama (free, no key, works offline at the defense). Student data never leaves the machine, which also closes the outside-LLM privacy question.
  - On a GPU with about 6 GB of memory: a 7-8B instruct model at 4-bit (about 5 GB) or a 3-4B model. Candidates to benchmark: Qwen 2.5 7B Instruct (tool calling, Arabic), Llama 3.1 8B Instruct, a 3-4B Qwen as fallback. Not chosen until measured on the test set.
  - FastAPI calls Ollama's OpenAI-compatible endpoint (`/v1`), so the model is configuration. A free hosted API (for example a free tier) may be a fallback only if it does not keep or train on student data. Check its terms first; not assumed.
- **Small-model mode (proposal):** small local models are weak at long tool loops. In Phase 1, Node pre-fetches each agent's fixed facts in one step (the agent's tool list), and the LLM makes one call to write the answer from that context. Router = page context + keywords first, then one short LLM call if unclear. This means fewer calls and a faster answer on a 6 GB GPU. The free tool loop in the diagrams stays possible when a stronger model is available.
- **Not measured:** speed on a GPU machine, speed on a CPU-only machine (expect much slower), and the Arabic answer quality of each candidate.
- **Embeddings:** bge-m3 locally (free, multilingual EN/AR). Embed at ingest on CPU; embed only the question at request time, so the GPU stays free for the LLM. Not final.
- **RAG store:** pgvector `source_passage`, chunks from the 2 bylaw PDFs, plan sheets and the decision log. Each chunk tagged with `bylaw_code`, article and visibility.
RAG ingest and retrieval:

```mermaid
flowchart LR
    P1["Old bylaw PDF"] --> CH["Chunk + tag<br/>bylaw_code · article · visibility"]
    P2["2025 bylaw PDF"] --> CH
    P3["Plan sheets"] --> CH
    P4["Decision log"] --> CH
    CH --> EM["Multilingual embeddings (EN/AR)"]
    EM --> VS[("pgvector source_passage")]
    QQ["Question + bylaw_code + role"] --> RET["retrieve(k)"]
    VS --> RET
    RET --> AG["Agent context with passage ids"]
```

- **Owners (per the brief):** Hamza (corpus and retrieval), Abdelrahman (generation and validator), integration lead (Node gateway, tools, capability token, frontend panel).

## Further requirements (added 2026-12-05)

### Partly covered requests

1. **Custom plan generation (Phase 2).** A rule-based planner in Node orders the student's remaining courses by requisites, credit cap and term offered. FastAPI may not compute eligibility, so the AI only explains the order and suggests changes. Node re-checks every change before the draft is shown.
2. **Reasoning across turns.** Follow-ups ("why?", "what about that course?", "and if I drop one?") need earlier turns. Each request carries the recent turns and the entities already named (course, student, run). Node re-checks scope on every entity again. Where history lives (browser or a stored table) is still an open decision.
3. **Taking the user to the action.** Every registry link may carry validated parameters. Example: advisor → student courses page with that student selected. A prefill exists only for the coordinator's offering decision draft (contract, Drafts); the page shows it unsaved and the human saves.

### Brief rules the assistant must follow

4. **Null is unknown.** A null value is said as "unknown" or shown as "-", never as 0. An incomplete forecast is called incomplete, with its stored reasons.
5. **Every answer states its data basis:** planning term, forecast run and information cutoff where they apply. Numbers change between runs.

### Operations

6. **Timeout and streaming.** The locked 8 s timeout does not fit a local model. Proposal: about 30 s on the assistant route, with the answer streamed over SSE. Needs a contract change.
7. **One GPU, many users.** The local model answers one request at a time. FastAPI keeps a short queue, Node adds a limit per user, and a full queue answers "busy, try again".
8. **Assistant down.** The panel shows "Not connected yet". Every other page keeps working.
9. **Logging.** Never log question or answer text. Log the agent, tools used, latency and refusal code only, with the existing pino redaction.
10. **Language.** Answer in the user's interface language (EN/AR). Check the language of the bylaw PDFs. Index article text only; rules and tables come from Node tools.
11. **Re-indexing.** When a bylaw, plan sheet or decision changes, re-index its passages so RAG never quotes old text.
12. **Feedback and measurement.** A helpful / not helpful button that stores no text. A fixed test set per role and agent, scored on grounded answers, correct refusals and scope leaks (target 0). This is evidence for the thesis AI dossier, not an accuracy claim.

### Build and maintenance

13. **Safe display.** The panel renders model output as plain text or sanitized markdown, never raw HTML, so a crafted answer cannot inject script.
14. **Testing without a model.** CI cannot run a local LLM. Tests use a fake model that returns fixed answers. The real model runs only in the test-set script.
15. **Team setup.** Each machine installs Ollama, the chosen model, pgvector and bge-m3. Add a short setup step to the README; models can be several GB.
16. **Model version logged.** Each answer records the model name and version next to the run id, so test-set results stay comparable when the model changes.
17. **Docs to update after the open decisions.** `docs/api-contract.md` (student chat, `/explain` kinds, 8 s timeout, 16 KB limit) and BRIEF §3, §6 and §11 (AI scope, free local model, owners).

Left out on purpose: proactive alerts (the assistant warning users unprompted). Not requested.

## Build order (smallest first)

1. `contracts/ai-assistant.md`: request/response shapes, role × agent × tool matrix, refusal codes. Needs the project lead's decision and Ayman's review.
2. Migration: `source_passage` with pgvector, plus the ingest script (Kamel / Hamza).
3. Node: `/internal/ai/tools/*` on existing services, the capability token, and `POST /api/assistant/messages`.
4. FastAPI: skeleton, router, 2 agents first (Forecast for the coordinator, Bylaw for all), and the validator.
5. Frontend: assistant panel with answer, reasoning, citations and link buttons.
6. Test set of questions per role and agent, plus red-team cases: a student asking about another student, an advisor asking about an unassigned student, "open the lab". This also gives evidence for the thesis AI dossier.
7. The remaining agents, one per PR.

```mermaid
flowchart LR
    D(["Project lead decides<br/>open questions"]) --> S1["1. Contract"]
    S1 --> S2["2. source_passage<br/>+ ingest"]
    S1 --> S3["3. Node tools<br/>+ gateway"]
    S2 --> S4["4. FastAPI router<br/>+ 2 agents + validator"]
    S3 --> S4
    S4 --> S5["5. Frontend panel"]
    S4 --> S6["6. Test + red-team set"]
    S5 --> S7["7. Remaining agents"]
    S6 --> S7
```

## Decisions on the code check (decided 2026-12-05)

| # | Finding | Decision | Work |
|---|---|---|---|
| 1 | pgvector not installed locally or in CI (`postgres:16`) | Install it | Each machine installs `postgresql-16-pgvector`; CI image becomes `pgvector/pgvector:pg16` |
| 2 | `GET /api/student/expected-offerings` returns `predicted_headcount` | The doc is right: students see no headcount | Remove `predicted_headcount` from the student response and the student pages |
| 3 | `buildStudentPlan` has no what-if input | What-if only for loads above or below normal (to be confirmed) | Optional hypothetical input to the plan builder; Ayman reviews |
| 4 | `OfferingDecisionPage.jsx` cannot be prefilled | Make the frontend able to | Decision form reads a draft from the assistant link and shows it unsaved |
| 5 | Capability token and `/internal/ai/tools/*` are new | Build them for the AI with the current project | Reuse the session JWT signing; security review before merge |
| 6 | 16 KB body limit caps chat history | Raise it if possible | Raise only on `POST /api/assistant/messages` (proposal: 64 KB, same as FastAPI); other routes stay 16 KB |

## Open decisions

1. Student chat in Phase 1: yes or no?
2. Pull advisor per-student Q&A into Phase 1?
3. Multi-turn: history sent from the browser, or a stored conversation table?
4. What-if scope: only a load above or below the normal cap, or hypothetical grades too?
5. Assistant timeout: about 30 s with SSE streaming instead of the locked 8 s?
6. Assistant body limit: 64 KB on `POST /api/assistant/messages` only?
