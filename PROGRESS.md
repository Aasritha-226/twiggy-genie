# Twiggy Genie official evaluation checklist

Updated 2026-12-24. This report separates prior live checks from this continuation’s local checks. No existing customer rows were changed or deleted.

## Eight-area rubric (130 available points)

| Area | Maximum points | Status | Test evidence | Remaining work |
|---|---:|---|---|---|
| Auth and data model | 10 | Partial | Earlier fresh-account integration and current compiled auth/profile paths; no customer data changed | Browser signup/login and latest migration schema need live verification |
| Commerce API | 15 | Partial | Prior isolated integration exercised cart, preview, both approval levels, placement, tracking and cancellation | Expiry, replay and high-value bypass suite has not been rerun against the current database |
| MCP server | 20 | Complete locally only | Prior authenticated fresh-account run discovered and exercised all 12 tools in 38 assertions | Public remote MCP endpoint and production auth not verified |
| Agent quality | 20 | Partial | Configured Gemini connectivity passed in a prior one-request/20-token check; historical 40-intent batch retained | Corrected eval has not run; historical strict 4, safe fallback 14, failure 0, unverified 22 |
| Guardrails | 15 | Partial | Current 42 unit tests pass, including prompt-injection policy and conversation restriction parsing | Live adversarial, expiry, cross-user, concurrent group and high-value bypass suites pending migrations/backend |
| Evals | 10 | Partial | Historical results audited without paid calls; corrected evidence runner builds and enforces a budget cap | Corrected run is blocked by its $1.2434 estimate above the $1.20 cap |
| Engineering | 10 | Partial | Build/tests pass; same-service deployment config, health, remote MCP and public smoke scripts are prepared | Browser execution and public deployment verification are outstanding |
| Bonus | +30 | Partial | Six bonus implementations exist; group transfer/final placement guards are implemented locally | Only Hinglish restriction parsing is unit-verified; browser/group/provider checks remain outstanding |

## Completion counts

- Completed and publicly live-verified: **0/8**. No public endpoint was tested.
- Completed locally only: **1/8** (MCP; prior authenticated fresh-account run verified 12 tools in 38 assertions).
- Partially completed: **7/8**.
- Not started: **0/8**.
- Official intents executed: **40/40 historical** (strict 4, safe fallback 14, failure 0, unverified 22 from the saved v1 evidence audit). Corrected v2 run: **0/40**.
- MCP tools verified: **12/12** in the prior fresh-account integration (38 assertions then).
- Unit tests passed: **42/42**.
- Security tests passed: **9/9** conversation-safety and agent-safety unit assertions; current live adversarial integration scenarios were not rerun.
- Browser tests passed: **0/1** prepared suite; frontend JavaScript syntax checks pass, but browser execution was unavailable.
- Bonus features verified: **1/6** (deterministic Hinglish restriction handling).

## Phase updates

### Phase 1 — Backend, MCP and agent

- [x] `npm run build` passed after group-order APIs, evaluation audit, verification scripts and new tests were added.
- [x] `npm test`: **42 passed, 0 failed**.
- [x] Existing configured-model connectivity result retained: `gemini-3.5-flash-lite`, one request, 20 tokens.
- [x] Prior authenticated MCP integration discovered all 12 tools and passed 38 assertions.
- [ ] New group and security integration suites compile but were not run because migrations 007/008 are not confirmed applied and this sandbox cannot keep the local listener alive.

### Phase 2 — Security

- [x] Conversation restrictions are separate per user/conversation with four-hour expiry and are enforced on search, cart mutation and order preview/place. Migration 007 is the prerequisite.
- [x] Group item addition is validated against each joined participant’s saved diet/allergens in the database RPC. Checkout is owner-only and refuses a nonempty owner cart. Migration 008 is the prerequisite.
- [x] Existing high-value checkout still uses the standard separate confirmation path.
- [x] Added fresh-account test cases for expiry, high-value approval bypass, cross-user group access, participant allergy rejection and conversation scoping.
- [x] Group checkout writes combined participant restrictions in the owner conversation in the same transaction as transfer. An order insert trigger validates every final cart dish against active group participants; an after-insert trigger marks the group ordered. Both are in the order transaction.
- [ ] Those new live assertions have not been executed. Static prompt injection and explicit approval policy tests pass 2/2.

### Phase 3 — Frontend

- [x] Added group create/join, share code, shared cart, participant count and owner checkout controls.
- [x] Prepared Playwright flow for login, search, cart, group order, optional streamed multi-turn chat, normal/high-value approval, tracking and cancellation.
- [x] Chat now has clearer primary layout, message bubbles, streaming state, near-chat MCP status/duration, responsive voice controls, immediate cart refresh, signed-out disabling and budget load/save.
- [ ] Browser suite not run. Exact PowerShell commands are in `WALKTHROUGH.md`.

### Phase 4 — Evaluation

- [x] Offline official-intent audit completed without more paid Gemini requests.
- [x] Strict success: **4/40** (clarifications 18, 25, 32, 39). Safe fallback: **14/40**. Unverified: **22/40**.
- [x] Measured prior batch: average 5.85 tools, average 21,118.6 ms, p50 18,072 ms, p95 45,353 ms, 702,211 input tokens, 7,552 output tokens, estimated $0.2295433.
- [x] Corrected runner records tool names, arguments, structured results, errors/duration, cart snapshots, order events, deterministic safety/budget/clarification/approval checks, tokens, latency and cost; sensitive fields and strings are redacted. V1 is untouched.
- [ ] Corrected batch not run: no-call estimate **$1.2434** exceeds configured **$1.20**. Runner refuses to start; no additional paid requests were made. V1 zero-violation remains unaudited.

### Phase 5 — Bonus features

- [x] Shared group order flow implemented locally. Participant restrictions are checked on join, every add, transfer and final SQL order placement.
- [x] Voice input/output, Hinglish handling, preference fields, India time/weather context and periodic tracking are implemented.
- [ ] No browser/device/provider test run; only Hinglish restriction parsing is covered by current deterministic tests.

### Phase 6 — Production readiness

- [x] Added one-service Docker image that serves backend and frontend together, optional Render blueprint, exact-origin CORS env settings, public health smoke check and remote authenticated MCP tool verifier.
- [x] Secret audit confirmed neither root `.env` nor `backend/.env` is tracked. Secret values were not printed.
- [ ] No production service exists or was deployed. Remote credentials and a public URL were not available.

## Runtime finding and blockers

`tsx watch` fails in this tool environment at startup with Node `uv_os_get_passwd returned ENOMEM`. `npm run build` followed by `node dist/index.js` compiles and prints the backend startup banner without that error. The execution tool then reaps the process when its command finishes, so `/api/health` is unavailable to a later command. This points to a watcher/account lookup issue specific to the environment plus a separate child-process lifetime limit; it does not establish a backend runtime failure on a normal terminal or container.

Migrations 007 and 008 must be applied manually through the Supabase SQL Editor before running conversation/group integration tests. Playwright must be installed locally to run the browser suite. Deployment and public-link checks require a created service and URL; no deployment was performed.
