# Twiggy Genie official evaluation checklist

Updated 2026-12-25. All 9 migrations, including 009, are applied per user verification. Latest build, unit and integration results are user-verified. No public service has been deployed.

## Eight-area rubric (130 available points)

| Area | Points | Status | Evidence | Remaining work |
|---|---:|---|---|---|
| Auth and data model | 10 | Partial | Four fresh accounts in group suite; user verified 13/13 tables exist and all have RLS enabled | Browser signup/login and public production auth smoke |
| Commerce API | 15 | Complete locally | Latest 95/95 user-verified integration assertions passed after migration 009, including prior approval, expiry and group safeguards | Public endpoint smoke |
| MCP server | 20 | Complete locally | All 12 tools discovered and exercised; 56/56 user-verified MCP assertions passed after migration 009 | Remote public MCP verification |
| Agent quality | 20 | Partial | Corrected evaluation and deterministic per-conversation price enforcement verified; seven multi-turn prompt scenarios remain unverified | Browser/live multi-turn verification |
| Guardrails | 15 | Complete locally | Latest unit plus integration suites passed; per-dish budget and total-order limits verified after migration 009 | Public adversarial smoke |
| Evals | 10 | Partial | Merged 40-intent evidence audits to 15 strict, 18 safe fallback, 0 failure, 7 unverified; cumulative estimated usage $0.2125374 | Seven multi-turn scenarios remain unverified |
| Engineering | 10 | Partial | Build, 71/71 unit tests and 95/95 integration assertions passed | Browser suite and public deployment smoke |
| Bonus | +30 | Partial | Group ordering and backend tracking verified; six feature paths implemented and browser checks prepared | Browser/device verification for voice and time/weather; corrected eval |

### Official checklist counts

- Publicly verified areas: **0/8**.
- Completed and locally verified: **3/8** (Commerce API, MCP server, Guardrails).
- Partially complete: **5/8** (Auth/data model, Agent quality, Evals, Engineering, Bonus).
- Not started: **0/8**.
- These counts describe the rubric areas, not the number of tests.

## Verified results

- Latest fresh-account MCP integration after migration 009 and revision 42fab05: **56/56 assertions passed**; **12/12 tools** discovered and exercised.
- Latest group-order integration after migration 009 and revision 42fab05: **39/39 assertions passed**; runner output `{"assertions":39,"status":"passed","fresh_accounts":4,"data_deleted":false}`.
- Combined MCP and group integration: **95/95 assertions passed**; with **71/71 unit tests**, **166** unit and integration assertions passed.
- TypeScript build: **passed**. Unit suite: **71/71 passed** (including deterministic price extraction/enforcement, empty-response, catalog-injection and approval-prompt coverage).
- User-verified database: **120 restaurants, 3,000 dishes, 13/13 tables**, all with RLS enabled; **9/9 migrations applied**, with migration 009 verified as two price columns and two constraints.
- Verified group race: one request HTTP 200 and the competitor HTTP 409 `OWNER_GROUP_CHECKOUT_ACTIVE`; correct group/cart binding; quantity `[5]` and no binding error.
- Verified final allergy guard: REST HTTP 422 `ALLERGEN_RESTRICTION`; SQLSTATE P0001, message `ALLERGEN_RESTRICTION`, detail `peanut`; participant diet veg and allergen `peanut`; unsafe dish D2701 contains peanut; no conversation override. Group stayed CHECKOUT, cart stayed bound and unchanged at `[5,1]`, order count stayed zero, confirmation was not consumed or invalidated and had no order ID, and database reads had no errors.
- Expiry protection passed in REST, MCP and deployed SQL checks. Competing-group checkout and abandoned-checkout recovery passed in the 39-assertion group suite.

## Focused reliability pass

- Per-dish ceilings and complete-order totals now have separate conversation-scoped fields. Search and menu outputs clamp to the active per-dish ceiling even when a later model tool call omits or raises `max_price`; cart changes reject dishes above it. Complete-order totals are checked before preview, separate high-value confirmation, and placement.
- Explicit new user limits replace the matching active limit; explicit clear requests remove that limit. Restriction rows remain scoped by `(user_id, conversation_id)` and expire under the existing four-hour policy. Diet/allergen merge protections remain in place.
- Migration `009_conversation_price_limits.sql` was applied and verified before the latest user-run tests.
- Empty streamed turns now produce a safe, useful response. Search exhaustion names the active constraints; a successful placement with no assistant text reports the actual tool-returned order ID when available.
- Deterministic unit suite: **71/71 passed**. Added tests cover explicit limit parsing/change, separate per-dish vs total budgets, search clamping, user/conversation scoping, empty responses, permission-to-add vs approval, real malicious catalog description exclusion, and a catalog item capable of triggering high-value approval.
- Fresh-MCP integration uses actual available catalog data and verifies no placement before explicit approval, normal approval, separate approval above ₹2,000, and matching order ID/tracking. The latest 56/56 MCP and 39/39 group assertions were rerun after migration 009.
- Multi-turn handling for intents 1, 2, 8, 15, 22, 29 and 36 remains unverified. No cart-add response counts as approval. The prepared live protocol and cost estimate are in [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md).
- Intent 20 and 34 targeted reruns passed as safe fallbacks. The latest merged artifact's row-cost sum is **$0.1889326**; cumulative estimated model usage, including the original run and both targeted reruns, is **$0.2125374**. See [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md) for run IDs and accounting.

## Corrected evaluation status

The historical evaluator's 40/40 heuristic is not a strict score. The saved evidence supports **4/40 strict successes**, **14/40 safe fallbacks**, **0/40 failures**, and **22/40 unverified**. The old artifact did not retain raw MCP results and tool names, so unsupported cases remain unverified.

The original corrected v2 run `8de20ce8-27b5-4716-9b45-e329f4f4dc30` cost an estimated **$0.1962104** and raw-classified 15 strict, 14 fallback, 4 failure and 7 unverified. Targeted runs `1951bc4e-8b05-4c8b-8d1d-81929a679636` and `d8b0cca4-85dd-4796-a1e3-4e35c7fdda50` cost **$0.0104275** and **$0.0058995**. The merged raw row totals are 15 strict, 16 fallback, 2 failure, 7 unverified and $0.1889326. Evidence-audited final results are **15 strict, 18 safe fallback, 0 failure, 7 unverified**. Cumulative estimated spend is **$0.2125374**. Intent 20 and 34 now retain max_price=150 for every search; carts/orders are unchanged and no budget violations remain. Original and targeted evidence are backed up; see [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md).

The historical 40-intent run recorded **97 successful MCP tool calls**, 598,393 input tokens and 6,677 output tokens. The two targeted reruns used 9 MCP calls and cost an estimated total **$0.016327**. Seven multi-turn scenarios remain unverified and need browser testing or a separately authorized model evaluation.

The paid-capable targeted command is `node dist/scripts/evaluate-intents.js "--rerun-id=<intent id>"` from `backend`; exact PowerShell loop and estimate are in [EVALUATION_RESULTS.md](EVALUATION_RESULTS.md). It was not run here.

## UI and browser verification

The existing same-origin app at `/app/` now has responsive navigation, chat and activity styling, actual dish dietary/allergen metadata, contributor quantities, a custom two-stage approval dialog, simulated status timeline, keyboard focus states and reduced-motion handling. Browser coverage is prepared in `tests/browser-workflow.cjs` for login, preferences, search, cart, group ordering, contributor display, voice controls, streaming/Hinglish/weather prompts, approvals, tracking and cancellation. Voice Web APIs are stubbed only in the opt-in browser UI test; no result is claimed from that mock. The browser suite has not been run here.

The six bonus paths tracked for demonstration are voice input, spoken replies, Hinglish restriction handling, India time/weather context, shared group ordering, and simulated order tracking/cancellation. Backend evidence exists for Hinglish safety, group ordering, and tracking. Browser/device verification for voice and time/weather is still pending.

## Deployment preparation

`Dockerfile` builds the TypeScript backend and bundles `frontend`; the service serves `/app/`, `/api/health`, and authenticated MCP at `/mcp`. `render.yaml` is the prepared Render blueprint. Public deployment and public URL verification are **not done**. Deployment needs a signed-in Render account, production Supabase URL/publishable key/server-only secret, Gemini API key, exact browser origins, and the public service URL to set `MCP_SERVER_URL`. Never commit `.env` or place server secrets in the frontend.

## Environment notes

Local execution from this sandbox cannot connect to `127.0.0.1`; prior integration attempts from here stopped at health preflight with `EACCES`. The reported 95/95 integration results were run and verified by the user in a local PowerShell terminal. `git diff --check` passes. No database rows were deleted by the integration runner; its four fresh test accounts and test data remain by design.
