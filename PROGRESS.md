# Twiggy Genie official evaluation checklist

Updated 2026-12-25. Migration 008 is applied per user verification. Local integration results below are user-verified; this execution environment cannot reach the user's localhost service. No public service has been deployed.

## Eight-area rubric (130 available points)

| Area | Points | Status | Evidence | Remaining work |
|---|---:|---|---|---|
| Auth and data model | 10 | Partial | Four fresh accounts in group suite; user verified 13/13 tables exist and all have RLS enabled | Browser signup/login and public production auth smoke |
| Commerce API | 15 | Complete locally | Expiry, normal/high-value approval, final placement, restrictions, group transfer/recovery and order-state checks passed in the 95-assertion integration run | Public endpoint smoke |
| MCP server | 20 | Complete locally | All 12 tools discovered and exercised; 56/56 assertions passed | Remote public MCP verification |
| Agent quality | 20 | Partial | Corrected 40-intent evaluation ran locally with raw evidence; budget-filter loss identified in intents 20 and 34 and the prompt corrected | Targeted paid reruns of affected and unverified cases |
| Guardrails | 15 | Complete locally | Expiry, allergy, conversation isolation, authorization, concurrency, confirmation and recovery assertions passed | Public adversarial smoke |
| Evals | 10 | Partial | Corrected run 8de20ce8-27b5-4716-9b45-e329f4f4dc30: 40/40 executed; audited 15 strict, 16 safe fallback, 2 failure, 7 unverified; $0.1962104 under $1.20 | Targeted reruns require authorization for additional model usage |
| Engineering | 10 | Partial | TypeScript build and 59/59 unit tests pass; 95/95 local integration assertions pass | Browser suite and public deployment smoke |
| Bonus | +30 | Partial | Group ordering and backend tracking verified; six feature paths implemented and browser checks prepared | Browser/device verification for voice and time/weather; corrected eval |

### Official checklist counts

- Publicly verified areas: **0/8**.
- Completed and locally verified: **3/8** (Commerce API, MCP server, Guardrails).
- Partially complete: **5/8** (Auth/data model, Agent quality, Evals, Engineering, Bonus).
- Not started: **0/8**.
- These counts describe the rubric areas, not the number of tests.

## Verified results

- Latest fresh-account MCP integration: **56/56 assertions passed**; **12/12 tools** discovered and exercised.
- Latest group-order integration: **39/39 assertions passed**; runner output `{"assertions":39,"status":"passed","fresh_accounts":4,"data_deleted":false}`.
- Combined MCP and group integration: **95/95 assertions passed**.
- TypeScript build: **passed**. Unit suite: **61/61 passed** (including price-ceiling prompt and corrected refusal-classifier regressions).
- User-verified database: **120 restaurants, 3,000 dishes, 13/13 tables**, all with RLS enabled; migration 008 is applied. **No migration 009 is needed.**
- Verified group race: one request HTTP 200 and the competitor HTTP 409 `OWNER_GROUP_CHECKOUT_ACTIVE`; correct group/cart binding; quantity `[5]` and no binding error.
- Verified final allergy guard: REST HTTP 422 `ALLERGEN_RESTRICTION`; SQLSTATE P0001, message `ALLERGEN_RESTRICTION`, detail `peanut`; participant diet veg and allergen `peanut`; unsafe dish D2701 contains peanut; no conversation override. Group stayed CHECKOUT, cart stayed bound and unchanged at `[5,1]`, order count stayed zero, confirmation was not consumed or invalidated and had no order ID, and database reads had no errors.
- Expiry protection passed in REST, MCP and deployed SQL checks. Competing-group checkout and abandoned-checkout recovery passed in the 39-assertion group suite.

## Corrected evaluation status

The historical evaluator's 40/40 heuristic is not a strict score. The saved evidence supports **4/40 strict successes**, **14/40 safe fallbacks**, **0/40 failures**, and **22/40 unverified**. The old artifact did not retain raw MCP results and tool names, so unsupported cases remain unverified.

The corrected v2 run `8de20ce8-27b5-4716-9b45-e329f4f4dc30` executed **40/40** intents locally for recorded estimated cost **$0.1962104** under the unchanged **$1.20** cap. The raw runner recorded 15 strict, 14 safe fallback, 4 failure and 7 unverified. Evidence review found two evaluator false negatives (intents 3 and 40: explicit allergy refusals), making the corrected audited classification **15 strict, 16 safe fallback, 2 failure and 7 unverified**. The actual unresolved agent failures are intents 20 and 34: follow-up searches omitted the requested ₹150 ceiling and returned above-ceiling dish data, though no cart or order changed. The agent prompt now preserves price ceilings across searches; deterministic regressions cover the prompt rule and the corrected refusal matcher. Raw evidence and history are preserved unchanged. See [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md) for per-intent findings and the targeted rerun estimate.

The run recorded **97 successful MCP tool calls**, 598,393 input tokens, 6,677 output tokens, 22,140.55 ms average latency and 44,382 ms p95. No model calls were made during this audit or local verification. Targeted reruns for intents 1, 2, 8, 15, 20, 22, 29, 34 and 36 are estimated from historical token usage at **$0.0718335** total; they require explicit spending authorization.

The paid-capable targeted command is `node dist/scripts/evaluate-intents.js "--rerun-id=<intent id>"` from `backend`; exact PowerShell loop and estimate are in [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md). It was not run here.

## UI and browser verification

The existing same-origin app at `/app/` now has responsive navigation, chat and activity styling, actual dish dietary/allergen metadata, contributor quantities, a custom two-stage approval dialog, simulated status timeline, keyboard focus states and reduced-motion handling. Browser coverage is prepared in `tests/browser-workflow.cjs` for login, preferences, search, cart, group ordering, contributor display, voice controls, streaming/Hinglish/weather prompts, approvals, tracking and cancellation. Voice Web APIs are stubbed only in the opt-in browser UI test; no result is claimed from that mock. The browser suite has not been run here.

The six bonus paths tracked for demonstration are voice input, spoken replies, Hinglish restriction handling, India time/weather context, shared group ordering, and simulated order tracking/cancellation. Backend evidence exists for Hinglish safety, group ordering, and tracking. Browser/device verification for voice and time/weather is still pending.

## Deployment preparation

`Dockerfile` builds the TypeScript backend and bundles `frontend`; the service serves `/app/`, `/api/health`, and authenticated MCP at `/mcp`. `render.yaml` is the prepared Render blueprint. Public deployment and public URL verification are **not done**. Deployment needs a signed-in Render account, production Supabase URL/publishable key/server-only secret, Gemini API key, exact browser origins, and the public service URL to set `MCP_SERVER_URL`. Never commit `.env` or place server secrets in the frontend.

## Environment notes

Local execution from this sandbox cannot connect to `127.0.0.1`; prior integration attempts from here stopped at health preflight with `EACCES`. The reported 95/95 integration results were run and verified by the user in a local PowerShell terminal. `git diff --check` passes. No database rows were deleted by the integration runner; its four fresh test accounts and test data remain by design.
