# AI assistant contract

Status: **draft, not approved** (2026-12-05). Design and reasons: [docs/ai-assistant-design.md](../docs/ai-assistant-design.md).
Approvers: Backend B (REST and error envelope changes) and the project lead. Owners: integration lead (Node routes, tools, capability token, panel), AI A (retrieval), AI B (generation, validator).
Related: [errors.md](errors.md), [docs/api-contract.md](../docs/api-contract.md), [docs/evidence-format.md](../docs/evidence-format.md).

This contract replaces the planned `POST /api/explanations` and `POST /explain` once approved. Until then, `docs/api-contract.md` is still in force.

## Pending decisions

The contract below uses the proposed value. Each value is marked **(pending N)** where it is used. Changing a decision changes only those places.

| N | Decision | Proposed value in this draft |
|---|---|---|
| 1 | Student chat in Phase 1 | Yes, read-only |
| 2 | Advisor per-student Q&A in Phase 1 | Yes, assigned students only |
| 3 | Where multi-turn history lives | Sent by the browser on each request; nothing stored |
| 4 | What-if scope | Credit load above or below the normal cap only: highest or lowest stated cap of the season (backend #97) |
| 5 | Assistant timeout | 30 s, answer streamed over SSE |
| 6 | Assistant body limit | 64 KB on `POST /api/assistant/messages` only |

## Boundaries

- The browser calls only Node. Node calls FastAPI. FastAPI calls only Node's tool routes, the local model and the passage store.
- Identity, role and scope come from the session (`authenticate`, `requireRole`). Nothing in a body, a token sent by the browser or a model answer changes them.
- FastAPI computes no `p`, headcount, eligibility, cap, section count or approval, and writes no table. It reads `source_passage` with a read-only database role.
- The assistant performs no write. It returns links and drafts. A human saves through the existing route.
- The LLM is free and runs locally (Ollama, OpenAI-compatible `/v1`). No paid API. No student data leaves the server.

## 1. Browser to Node

### `POST /api/assistant/messages`

Roles: `student` (pending 1), `advisor`, `coordinator`, `admin`. Body limit 64 KB (pending 6). Rate limit: 10 requests per minute per user, in memory (proposal).

Request (strict schema; any other key is `400 VALIDATION_FAILED`):

```json
{
  "message": "Can I take CSCI 495 next term?",
  "language": "en",
  "history": [
    { "role": "user", "text": "What is my credit cap?" },
    { "role": "assistant", "text": "Your cap next term is 19 credits." }
  ],
  "context": {
    "route_id": "student.myCourses",
    "params": { "course_id": 41 },
    "entities": { "course_ids": [41], "student_id": null }
  }
}
```

| Field | Rule |
|---|---|
| `message` | 1-500 characters after trim |
| `language` | `en` or `ar`. The UI language. The answer uses it |
| `history` | Optional. At most 10 turns (pending 3). `role` is `user` or `assistant`; `text` 1-2,000 characters. **Untrusted:** the browser can write any text, including fake `assistant` turns. It is conversation only, never a grounding source and never a source of ids |
| `context.route_id` | Optional. A key from the route registry (below) that the role may open |
| `context.params` | Optional. Only `course_id`, `student_id`, `run_id`, `term_id`. Integers, except `run_id` (uuid) |
| `context.entities` | Optional. The `entities` of the previous response, sent back unchanged: `course_ids` (at most 20 integers), `student_id` (integer or null), `run_id` (uuid or null), `term_id` (integer or null). Lets follow-ups ("that course", "this student") resolve. Node checks them like `context.params` |

Checks Node runs before calling FastAPI:

1. A `student_id` in `context.params` or `context.entities` (the only places Node reads ids from): advisor must be assigned to that student, coordinator and admin may not name a student for student-level agents, student may only be themselves. Otherwise `403 FORBIDDEN`.
2. A `route_id` the role may not open: `400 VALIDATION_FAILED`.
3. A student whose `student.status` is not active is already signed out by the session rules.

Response `200`, JSON (or SSE, below):

```json
{
  "agent": "registration_eligibility",
  "language": "en",
  "answer": "Not yet. CSCI 495 needs 99 passed credits and you have 93.",
  "reasoning": [
    { "check": "CSCI 495 passed credits", "expected": "99", "value": "93", "result": "fail", "source": "requisite:CSCI 495" },
    { "check": "Offered next term", "expected": "decision saved", "value": "saved", "result": "pass", "source": "offering_decision:term 9" }
  ],
  "citations": [
    { "id": "passage:812", "kind": "passage", "label": "Old bylaw, Art. 12", "bylaw_code": "old_cs" },
    { "id": "requisite:CSCI 495", "kind": "row", "label": "CSCI 495 requisites", "bylaw_code": "old_cs" }
  ],
  "links": [
    { "route_id": "student.myCourses", "params": {}, "label": "Open my courses" }
  ],
  "drafts": [],
  "entities": { "course_ids": [41], "student_id": null, "run_id": null, "term_id": 9 },
  "data_basis": { "planning_term_id": 9, "forecast_run_id": null, "information_cutoff_term_id": 8 },
  "model": { "name": "qwen2.5:7b-instruct", "version": "q4_K_M" },
  "refusal": null
}
```

The numbers above are an example, not data.

| Field | Rule |
|---|---|
| `agent` | One agent key from the matrix below, or `router` for a refusal before routing |
| `answer` | Plain text or limited markdown (paragraphs, lists, bold, code). The panel renders it sanitized, never as raw HTML |
| `reasoning` | The deterministic trace from Node tools. `result` is `pass`, `fail` or `unknown`. `unknown` when a fact is null; a null is never shown as 0 |
| `citations` | Every `id` must come from this request's tool results or retrieved passages. `kind` is `passage` (from `source_passage`) or `row` (a Node tool row) |
| `links` | Only registry routes the role may open, with validated params. See Navigation |
| `drafts` | Only for coordinators. See Drafts. Empty for every other role |
| `entities` | The ids this answer is about, taken from tool results only. The browser sends them back as `context.entities` on the next message |
| `data_basis` | The planning term, forecast run and information cutoff the facts came from. Each null when not used |
| `model` | Name and version of the local model that wrote the answer |
| `refusal` | `null`, or `{ "code", "message" }`. With a refusal, `answer` holds only the refusal text and `reasoning`, `citations`, `drafts` are empty |

Refusal codes (a refusal is a `200`, not an error):

| `code` | When |
|---|---|
| `OUT_OF_SCOPE` | General chat or a topic no agent covers |
| `DECISION_REQUEST` | Asks the assistant to decide or act ("should I open a lab?", "approve this") |
| `NOT_ALLOWED_FOR_ROLE` | The question needs an agent or data the role may not use |
| `NOT_GROUNDED` | The validator removed a number, code, citation or link it could not ground, and nothing useful remained |

Errors (envelope from `errors.md`; new codes are added there in the same pull request):

| HTTP | `code` | When |
|---|---|---|
| 400 | `VALIDATION_FAILED` | Body does not match the schema |
| 400 | `PAYLOAD_TOO_LARGE` | Body over 64 KB on this route (pending 6) |
| 401 | `UNAUTHENTICATED` | No valid session |
| 403 | `FORBIDDEN` | Role may not use the route, or a scope check failed |
| 429 | `RATE_LIMITED` | Over the per-user limit |
| 503 | `ASSISTANT_UNAVAILABLE` (new) | FastAPI or the local model is not reachable. The panel shows "Not connected yet" |
| 503 | `ASSISTANT_BUSY` (new) | The model queue is full. "Busy, try again" |
| 504 | `ASSISTANT_TIMEOUT` (new) | No answer in 30 s (pending 5) |

#### Streaming (pending 5)

With `Accept: text/event-stream`, Node answers as SSE:

| Event | Data |
|---|---|
| `agent` | `{ "agent": "..." }` once routing is done |
| `token` | `{ "text": "..." }` answer text as it is written |
| `final` | The full JSON response above, after validation. It replaces the streamed text |
| `error` | `{ "code", "message" }` with an error code from the table above |

The panel must show the `final` answer. Streamed text is a preview, because the validator may change it.

### `POST /api/assistant/feedback`

Roles: same as messages. Body (strict):

```json
{ "agent": "registration_eligibility", "helpful": true, "refusal_code": null }
```

Returns `204`. Writes one structured app-log line (user role, agent, `helpful`, refusal code, model). Stores no question or answer text. No table.

## 2. Node to FastAPI

### `POST /agent`

FastAPI binds `127.0.0.1`. Headers: `X-Service-Key` (from the environment) and `X-Capability-Token`. Body limit 64 KB.

Body: the browser request plus what Node adds:

```json
{
  "message": "...", "language": "en", "history": [], "context": {},
  "role": "student",
  "agents": ["bylaw_rules", "graduation_progress", "electives", "registration_eligibility"]
}
```

`role` and `agents` come from the session and the matrix, never from the browser. The response is the browser response shape, before Node's final checks. FastAPI answers with its own status codes only; Node maps them into the error envelope (`ASSISTANT_UNAVAILABLE`, `ASSISTANT_BUSY`, `ASSISTANT_TIMEOUT`). The browser never sees a FastAPI body.

If the browser disconnects or aborts, Node aborts the `/agent` request, and FastAPI drops it from the queue or stops the model call, so the GPU is freed.

FastAPI keeps a queue of at most 4 waiting requests (proposal); a full queue answers `503`, which Node maps to `ASSISTANT_BUSY`.

### Capability token

A JWT signed by Node with the same secret handling as the session JWT, separate audience `acops-ai-tools`. Claims:

| Claim | Value |
|---|---|
| `sub` | `app_user.id` |
| `role` | Role read from the database |
| `student_id` | Only for a student account: their own `student.id` |
| `scope` | `{ "student_ids": [...] }` for an advisor (assigned students at mint time), else empty |
| `tools` | Tool names allowed for this role |
| `exp` | 30 s after mint (pending 5: the request timeout) |
| `jti` | Random id, logged with every tool call of the request |

The token is never sent to the browser.

## 3. FastAPI to Node tools

### `POST /internal/ai/tools/:name`

Headers: `X-Service-Key` and `X-Capability-Token`. Not under `/api`, not reachable from the browser: Node accepts it only from loopback, with a valid key and an unexpired token whose `tools` contains `:name`. Otherwise `401` or `403`.

Body: `{ "args": { ... } }`, strict per tool. Response: `{ "data": ..., "source": [ "<row id>", ... ], "data_basis": { ... } }`. Every scope check of the matching user route runs again (for example the advisor assignment check). Tools only read. Each tool call has a 5 s timeout (proposal); a timed-out tool counts as a missing fact (`unknown`), not as 0.

In Phase 1 (small-model mode) FastAPI calls the routed agent's fixed tool list once, then makes one model call. With a stronger model the model may choose tools from the same list. The contract is the same in both modes.

| Tool | Args | Built on (existing code) | Roles |
|---|---|---|---|
| `getCreditLimits` | `bylaw_code?` | credit-limit reads | all |
| `getRequisites` | `course_id` | `courseRules()` | all |
| `getElectivePools` | `bylaw_code?` | `bylawCache()` pools | student, advisor, coordinator |
| `getStudentPlan` | `student_id`, `term_id?` | `buildStudentPlan()` | student (self), advisor (assigned) |
| `getRemainingCourses` | `student_id` | `buildStudentPlan()` | student (self), advisor (assigned) |
| `checkEligibility` | `student_id`, `course_id`, `term_id?` | `buildStudentPlan()` evaluation | student (self), advisor (assigned) |
| `whatIf` | `student_id`, `term_id?`, `load` (`above_normal` or `below_normal`) | `whatIfLoad(buildStudentPlan(), load)` (backend #97): highest or lowest stated cap of the season, walked with the engine's cap walk; returns the scenario row, `within_current_cap`, `meets_minimum`, `fits`, `moved_later`. No new rule | student (self), advisor (assigned) |
| `getExpectedOfferings` | `term_id?` | student and advisor offering reads. Student result never has `predicted_headcount` | student, advisor |
| `getForecastCourse` | `run_id`, `course_id` | coordinator: forecast-run course read; advisor: `advisorOffering()` (newest run of the planning term, `run_id` ignored). Aggregates only, no student ids | coordinator, advisor (read-only) |
| `getClassSizes` | none | `classSizes()` | coordinator |
| `getDecisionHistory` | `course_id?`, `term_id?` | `decisionHistory()` | coordinator |
| `getAssignments` | `advisor_id?` | advisor-assignment reads | coordinator, admin |
| `getAdvisorSummary` | `advisor_id` | advisor dashboard read, aggregates only | coordinator, admin |
| `getDataGaps` | `status?` | `listDataGaps()` | coordinator, admin |
| `getImportBatches` | none | `listImports()` | admin |
| `getUsersSummary` | none | admin users summary read (counts only) | admin |
| `getTerms` | none | `coordinatorTerms()` (planning term, finalised flag, default cutoff) | coordinator, admin |
| `getCourses` | `bylaw_code?`, `q?` | admin course reads | coordinator, admin |
| `getPrograms` | `bylaw_code?` | admin program reads | admin |
| `getStudyPlans` | `template_id?` | `studyPlanBaseline()`, `studyPlanBaselineTemplate()` | coordinator, admin |
| `getSections` | `run_id`, `course_id?` | forecast-run course rows (`implied_lecture_sections`, `implied_tutorial_sections`, `implied_lab_sections`) | coordinator |
| `resolveRoute` | `route_id`, `params?` | route registry. No prefill: the only prefill is a coordinator draft (Drafts) | all |

## 4. Retrieval (FastAPI internal)

Interface shared by AI A (retrieval) and AI B (generation). Not an HTTP route.

`retrieve(question, language, bylaw_codes, role, k = 5) -> [passage]`

| Passage field | Rule |
|---|---|
| `id` | `source_passage.id`, cited as `passage:<id>` |
| `bylaw_code` | `old_cs` or `bylaw_2025`; only the codes asked for are returned |
| `source` | `old_bylaw_pdf`, `bylaw_2025_pdf`, `plan_sheet` or `decision_log` |
| `article` | Article or sheet label, for example `Art. 12`; null when none |
| `language` | `en` or `ar` (language of the text) |
| `visibility` | `all` or `staff`. A student gets only `all` |
| `source_version` | Version of the source file or decision the passage came from |
| `text` | The passage text, article text only (no tables) |
| `score` | Similarity score |

`source_passage` columns needed (Backend A owns the migration): the fields above plus `embedding vector(<dim of the chosen model>)` and `indexed_at`. Re-indexing replaces every passage of one source and `source_version` in one transaction, so retrieval never mixes old and new text. Ingestion is a script, not a route.

## Agents and roles

| Agent key | Tools | student | advisor | coordinator | admin |
|---|---|---|---|---|---|
| `router` | none | yes | yes | yes | yes |
| `bylaw_rules` | `getCreditLimits`, `getRequisites`, retrieval | yes | yes | yes | yes |
| `graduation_progress` | `getStudentPlan`, `getRemainingCourses` | self (pending 1) | assigned (pending 2) | no | no |
| `electives` | `getElectivePools`, `getStudentPlan`, retrieval | self (pending 1) | assigned (pending 2) | pools only | no |
| `registration_eligibility` | `checkEligibility`, `whatIf`, `getExpectedOfferings` | self (pending 1) | assigned (pending 2) | no | no |
| `forecast` | `getForecastCourse`, `getClassSizes`, `getSections` | no | read-only | yes | no |
| `offering_decisions` | `getDecisionHistory`, `getForecastCourse`, `getStudyPlans` | no | no | yes | no |
| `advisor_oversight` | `getAssignments`, `getAdvisorSummary`, `getUsersSummary` (admin only) | no | no | yes | yes |
| `data_quality` | `getDataGaps`, `getImportBatches`, `getCourses`, `getPrograms`, `getStudyPlans` | no | no | yes (gaps) | yes |

`resolveRoute` and `getTerms` (for `data_basis`) are available to every agent of a role that may use them.

Default bylaw: when `bylaw_code` is left out, a student's tools use that student's bylaw, and an advisor's tools use the bylaw of the student in `context`. Otherwise the answer covers both bylaws, each stated separately (the two bylaws are never added). Phase 2 (`custom_plan`) is not in this contract.

Visibility rules:

- A student sees no `predicted_headcount` and no forecast line, only saved offering decisions and their own record.
- No answer to any role carries a student id or name the role may not see. Forecast data is aggregates by rule only ([evidence-format.md](../docs/evidence-format.md)).

## Navigation

The route registry is the frontend `PATHS` map (`src/routes/paths.js`). A `route_id` is its dotted key, for example `advisor.studentCourses`. Node holds a copy of the keys and their path params and checks:

- the role may open the route: `student.*`, `advisor.*`, `coordinator.*`, `admin.*` by role, shared routes for everyone;
- every path param is present and passes the same scope check as `context.params`.

The panel turns a link into the path with the frontend's own `PATHS`, never from text in the answer.

## Drafts

Only `offering_decision` in Phase 1, only for coordinators:

```json
{
  "kind": "offering_decision",
  "route_id": "coordinator.decisions",
  "values": {
    "course_id": 31, "academic_term_id": 9,
    "lecture_open": true, "tutorial_open": false, "lab_open": null,
    "decision_notes": "Draft from the assistant: headcount 2.05, one lecture section"
  }
}
```

- `values` uses the field names of `PUT /api/offering-decisions`: `course_id` and `academic_term_id` (both required), `lecture_open`, `tutorial_open`, `lab_open` (true, false or null) and `decision_notes`. No other key; the frontend drops a draft with any other key (`src/pages/coordinator/assistantDraft.js`).
- The panel opens `coordinator.decisions` and passes the draft in router state (not in the URL; a reload drops it).
- The decision page shows the draft as unsaved and marked "From the assistant". Nothing is sent until the coordinator presses Save. The save is the existing audited route.

## Grounding rules (validator)

Run in FastAPI, then again in Node for links and drafts:

1. Every number in `answer` appears in the tool results or retrieved passages of this request. Arabic-Indic digits (٠-٩) and the Arabic decimal separator are normalised to ASCII before the check. History is never a grounding source.
2. Every course code, citation id, route id and draft field comes from this request's tool results or the registry.
3. A null fact is said as unknown, never 0. An incomplete forecast is called incomplete with its stored reasons.
4. No sentence states a decision or an approval as made by the assistant.

A failure removes the item. If nothing useful remains, the answer becomes the `NOT_GROUNDED` refusal.

## Logging

One log line per request: request id, role, agent, tool names, `jti`, latency, refusal code, model name and version. Never the message, history, answer, token or tool data. The existing pino redaction applies.

## Not in this contract

- Phase 2: custom plan agent, `student_plan`, `ai_proposal`, advising cases or messages.
- Stored conversations or answers (pending 3).
- Any write from the assistant, FastAPI or a tool route.
- A paid or remote LLM.
- Proactive alerts.
