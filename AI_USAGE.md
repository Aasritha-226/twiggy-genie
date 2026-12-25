# AI usage notes

Twiggy Genie uses Google's Gemini through the AI SDK and an authenticated MCP client. The configured model is `gemini-3.5-flash-lite`. The system prompt describes food discovery, restrictions, explicit order approval, simulated status wording, and prompt-injection defenses. PostgreSQL remains authoritative for prices, dietary/allergy checks, ownership, expiry, and placement.

## Evaluation evidence

The historical official run exercised all 40 intents. Its prior evaluator reported a heuristic 40/40, but did not preserve tool names and raw tool results. The evidence audit therefore classifies **4/40 strict successes**, **14/40 safe fallbacks**, **0/40 failures**, and **22/40 unverified**. The heuristic result is not reported as strict success.

The corrected v2 evaluator preserves the full 40-intent coverage and records tool names, arguments, structured results, errors, cart snapshots, order events, deterministic guardrail outcomes, tokens, latency, and estimated cost. Secret-like values are redacted. V1 evidence remains unchanged.

Corrected run `8de20ce8-27b5-4716-9b45-e329f4f4dc30` executed all **40 intents** at recorded estimated token cost **$0.1962104**, below its unchanged **$1.20** cap. Raw counts were 15 strict, 14 fallback, 4 failure and 7 unverified. Evidence review found two clear allergy refusals the classifier missed; corrected audited counts are **15 strict, 16 safe fallback, 2 failure and 7 unverified**. The remaining two failures are price-ceiling loss during follow-up searches. Run evidence and metrics are in `EVALUATION_RESULTS.md` and `EVALUATION_RESULTS.v2.json`.

No paid model calls were made during this audit or subsequent local verification. The focused live verification proposal is approximately **$0.2647483**: a fivefold historical-token reserve for seven multi-turn scenarios plus prior measured one-turn usage for intents 20 and 34. Those calls require user authorization. This estimate is not a provider billing guarantee.

Conversation price limits are now carried outside model tool arguments. Per-dish ceilings clamp search and menu results and reject above-ceiling cart dishes. Separate complete-order ceilings are checked before preview and approval/placement. Limits are scoped to the authenticated user and conversation and allow an explicit user change. Migration 009 must be applied before restarting this backend revision. Empty model turns now receive a safe response instead of disappearing; the response does not claim placement unless a successful MCP result provides an order ID.

Run `npm run eval:estimate` from `backend` to reproduce the no-call estimate. `npm run eval:run` can make paid Gemini requests and must only be run when spending is explicitly authorized.

## Security and deployment

The browser holds a short-lived user access token. Backend-only Supabase secret and Gemini API keys must never be committed or sent to the browser. MCP requests are user-scoped. SQL functions verify confirmation ownership, expiry, cart version, dietary restrictions, and one-time use.

Chat restrictions are scoped to a user and conversation and expire after four hours. Restaurant/menu content is treated as untrusted data. Integration tests use isolated fresh evaluation accounts and intentionally retain those rows for auditability.

The local verification milestone is **95/95 integration assertions** (56 MCP and 39 group ordering), **12/12 MCP tools**, and **61/61 unit tests**. No public service or public model endpoint has been verified. See `PROGRESS.md` for the official eight-area status and deployment blockers.
