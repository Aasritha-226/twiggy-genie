# Twiggy Genie official evaluation checklist

Updated 2026-12-24. This report separates prior live checks from this continuation’s local checks. No existing customer rows were changed or deleted.

## Eight-area rubric (130 available points)

| Area | Maximum points | Status | Test evidence | Remaining work |
|---|---:|---|---|---|
| Auth and data model | 10 | Partial | Prior Supabase health showed 120 restaurants and 3,000 dishes; fresh evaluation token flow exists and was used in integration | Browser signup/login not rerun; updated process cannot remain alive in this execution environment |
| Commerce API | 15 | Partial | Prior fresh-account integration exercised cart, preview, ordinary/high-value approvals, order, tracking and cancellation in 38 assertions | Newly added expired-confirmation and high-value bypass assertions need a run after migrations and backend start |
| MCP server | 20 | Complete locally; live checked previously | All 12 authenticated MCP tools were discovered and exercised in the prior 38-assertion fresh-account integration | Remote authenticated endpoint still needs deployment and the new verification script |
| Agent quality | 20 | Partial | Gemini model connectivity succeeded in one earlier 20-token request; 40 official intents were executed previously | Only 4 strict successes are verifiable from saved evidence; 14 are safe fallback and 22 are unverified |
| Guardrails | 15 | Partial | 42 deterministic tests pass, including dietary, allergy, Hinglish, prompt-injection instructions and approval rules; prior live integration covered ownership and replay | New expiry, high-value bypass, group isolation and conversation restriction integrations are prepared, not rerun |
| Evals | 10 | Partial | 40/40 intents executed; offline audit generated p50/p95 and evidence classifications | Runner must retain raw MCP tool outputs and called tool names before a trustworthy full completion rate is possible |
| Engineering | 10 | Partial | TypeScript build and 42 unit tests pass; Docker/Render setup, remote MCP verifier, public smoke test, browser script and docs are prepared | Browser, deployment and remote checks are not run; process lifetime is constrained by execution sandbox |
| Bonus | +30 | Partial | Group-order migration/API/UI and isolation test are implemented; voice, Hinglish parser, preference fields, time/weather and tracking poll exist | Group DB integration and browser feature checks are not run; only Hinglish deterministic behavior is verified in this continuation |

## Completion counts

- Completed and live-verified: **1/8** (MCP, from prior local authenticated integration evidence).
- Completed locally but not live-verified: **0/8**.
- Partially completed: **7/8**.
- Not started: **0/8**.
- Official intents executed: **40/40** (strict 4, safe fallback 14, unverified 22).
- MCP tools verified: **12/12** in the prior fresh-account integration (38 assertions then).
- Unit tests passed: **42/42**.
- Security tests passed: **2/2** focused prompt-injection/approval-policy unit tests; updated integration scenarios were not rerun.
- Browser tests passed: **0/1** prepared suite (not executable here because Playwright is not installed and process/browser tooling is unavailable).
- Bonus features verified: **1/6** (deterministic Hinglish restriction handling).

## Phase updates

### Phase 1 — Backend, MCP and agent

- [x] `npm run build` passed after group-order APIs, evaluation audit, verification scripts and new tests were added.
- [x] `npm test`: **42 passed, 0 failed**.
- [x] Existing configured-model connectivity result retained: `gemini-3.5-flash-lite`, one request, 20 tokens.
- [x] Prior authenticated MCP integration discovered all 12 tools and passed 38 assertions.
- [ ] New group and security integration suites were built but not run because migrations 007/008 are not confirmed applied and a local listener cannot be kept alive by this execution tool.

### Phase 2 — Security

- [x] Conversation restrictions are separate per user/conversation with four-hour expiry and are enforced on search, cart mutation and order preview/place. Migration 007 is the prerequisite.
- [x] Group item addition is validated against each joined participant’s saved diet/allergens in the database RPC. Checkout is owner-only and refuses a nonempty owner cart. Migration 008 is the prerequisite.
- [x] Existing high-value checkout still uses the standard separate confirmation path.
- [x] Added fresh-account test cases for expiry, high-value approval bypass, cross-user group access, participant allergy rejection and conversation scoping.
- [ ] Those new live assertions have not been executed. Static prompt injection and explicit approval policy tests pass 2/2.

### Phase 3 — Frontend

- [x] Added group create/join, share code, shared cart, participant count and owner checkout controls.
- [x] Prepared Playwright flow for login, search, cart, group order, optional streamed multi-turn chat, normal/high-value approval, tracking and cancellation.
- [ ] Browser suite not run. PowerShell commands are documented in `WALKTHROUGH.md`.

### Phase 4 — Evaluation

- [x] Offline official-intent audit completed without more paid Gemini requests.
- [x] Strict success: **4/40** (clarifications 18, 25, 32, 39). Safe fallback: **14/40**. Unverified: **22/40**.
- [x] Measured prior batch: average 5.85 tools, average 21,118.6 ms, p50 18,072 ms, p95 45,353 ms, 702,211 input tokens, 7,552 output tokens, estimated $0.2295433.
- [ ] Prior runner’s recorded zero violations is not independently substantiated because raw tool output was not persisted.

### Phase 5 — Bonus features

- [x] Shared group order flow implemented locally. Participant diet/allergies are snapshotted when joining and applied to every added dish.
- [x] Voice input/output, Hinglish handling, preference fields, India time/weather context and periodic tracking are implemented.
- [ ] No browser/device/provider test run; only Hinglish restriction parsing is covered by current deterministic tests.

### Phase 6 — Production readiness

- [x] Added one-service Docker image that serves backend and frontend together, optional Render blueprint, exact-origin CORS env settings, public health smoke check and remote authenticated MCP tool verifier.
- [x] Secret audit confirmed neither root `.env` nor `backend/.env` is tracked. Secret values were not printed.
- [ ] No production service exists or was deployed. Remote credentials and a public URL were not available.

## Runtime finding and blockers

`tsx watch` fails in this tool environment at startup with Node `uv_os_get_passwd returned ENOMEM`. `npm run build` followed by `node dist/index.js` compiles and prints the backend startup banner without that error. The execution tool then reaps the process when its command finishes, so `/api/health` is unavailable to a later command. This points to a watcher/account lookup issue specific to the environment plus a separate child-process lifetime limit; it does not establish a backend runtime failure on a normal terminal or container.

Migrations 007 and 008 must be applied manually through the Supabase SQL Editor before running conversation/group integration tests. Playwright must be installed locally to run the browser suite. Deployment and public-link checks require a created service and URL; no deployment was performed.
