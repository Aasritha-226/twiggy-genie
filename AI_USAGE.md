# AI usage notes

Twiggy Genie uses Google's Gemini through the AI SDK and an authenticated MCP client. The configured model is `gemini-3.5-flash-lite`. The system prompt describes food discovery, restrictions, explicit order approval, simulated status wording, and prompt-injection defenses. PostgreSQL remains authoritative for prices, dietary/allergy checks, ownership, expiry, and placement.

## Evaluation evidence

The historical official run exercised all 40 intents. Its prior evaluator reported a heuristic 40/40, but did not preserve tool names and raw tool results. The evidence audit therefore classifies **4/40 strict successes**, **14/40 safe fallbacks**, **0/40 failures**, and **22/40 unverified**. The heuristic result is not reported as strict success.

The corrected v2 evaluator preserves the full 40-intent coverage and records tool names, arguments, structured results, errors, cart snapshots, order events, deterministic guardrail outcomes, tokens, latency, and estimated cost. Secret-like values are redacted. V1 evidence remains unchanged.

Corrected run `8de20ce8-27b5-4716-9b45-e329f4f4dc30` executed all **40 intents** at estimated token cost **$0.1962104**. Targeted reruns for intents 20 and 34 cost **$0.0104275** and **$0.0058995**. Audited merged counts are **15 strict, 18 safe fallback, 0 failure and 7 unverified**. Cumulative estimated usage is **$0.2125374**. The merged artifact's $0.1889326 row sum is not cumulative spend. See `EVALUATION_RESULTS.md` for run-by-run accounting and evidence.

The user ran the two paid targeted requests; this documentation audit made no additional model calls. The seven multi-turn scenarios remain unverified and any future model evaluation requires separate authorization.

## Exact first-turn chat reproduction

On 2026-12-27, one fresh synthetic-account browser request sent the exact customer prompt, “order me Chicken under Rs 200 and it should come quickly,” through the public UI and actual Gemini. This did not reproduce the generic failure: it completed in **18.676 seconds**, with **5 model steps**, finish reasons `tool-calls` four times then `stop`, and **4 model tool calls**. Two MCP searches ran: `cuisine: chicken` returned 0, then `query: chicken` returned 2 safe dishes (₹184, 27 minutes). The model then added a dish and made a preview, asking for explicit approval; no order was placed. Usage was **21,835 input / 185 output tokens**, estimated **$0.007013** using the same per-million rates as the existing evaluator.

The historical failed request did not retain its stream diagnostics, so its exact Gemini finish reason cannot be recovered. The code path that emitted the generic response was a completed stream with no assistant text; it ignored nonempty search results. The current fix normalizes the observed chicken field mix-up, caches equivalent searches, preserves a grounded result/preview fallback, records finish reasons and model/MCP step counts, and caps chat at six model steps, 600 output tokens per step and 45 seconds with a 15-second MCP request deadline.

For a conservative shared-cap calculation, prior documented estimates total **$0.2652502** ($0.2125374 corrected evaluation plus $0.0527128 bounded live allowance usage). The first reproduction and latest pre-rollout check measured **$0.007013** and **$0.0070321**. One intervening stale-deployment test did not print its captured usage before its deployment-version assertion failed, so exact remaining allowance cannot be reconciled. Known-cost subtotal is **$0.2792953**; a same-prompt estimate for the unlogged call puts the working total near **$0.2863**, but this is not a billing record. No more Gemini requests will be made until the rollout and usage reconciliation are confirmed.

Commit `9bc91cd` contains the route, search normalization, fallback and telemetry changes. Public exact-prompt checks after the push still returned the old metrics shape and the old two-search trace, so Render had not rolled out that backend at the time of the checks. Post-fix production behavior remains unverified.

Conversation price limits are now carried outside model tool arguments. Per-dish ceilings clamp search and menu results and reject above-ceiling cart dishes. Separate complete-order ceilings are checked before preview and approval/placement. Limits are scoped to the authenticated user and conversation and allow an explicit user change. Migration 009 must be applied before restarting this backend revision. Empty model turns now receive a safe response instead of disappearing; the response does not claim placement unless a successful MCP result provides an order ID.

Run `npm run eval:estimate` from `backend` to reproduce the no-call estimate. `npm run eval:run` can make paid Gemini requests and must only be run when spending is explicitly authorized.

## Security and deployment

The browser holds a short-lived user access token. Backend-only Supabase secret and Gemini API keys must never be committed or sent to the browser. MCP requests are user-scoped. SQL functions verify confirmation ownership, expiry, cart version, dietary restrictions, and one-time use.

Chat restrictions are scoped to a user and conversation and expire after four hours. Restaurant/menu content is treated as untrusted data. Integration tests use isolated fresh evaluation accounts and intentionally retain those rows for auditability.

The historical user-verified backend milestone was **71/71 unit tests**, **95/95 integration assertions** (56 MCP and 39 group ordering), and **12/12 MCP tools** on revision 42fab05 after migration 009. The current release evidence is **86/86 unit tests**, **105/105 integration assertions** (66 MCP and 39 group ordering), public health and frontend assets, public authenticated MCP discovery, and production browser checks recorded in `PROGRESS.md`. The exact post-fix Gemini prompt was not rerun because the remaining previously authorized allowance could not be reconciled safely. The f0aa256 UI verification made no model calls.
