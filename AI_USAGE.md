# AI usage notes

Twiggy Genie uses Google's Gemini through the AI SDK and an authenticated MCP client. The configured model is `gemini-3.5-flash-lite`. The system prompt describes food discovery, restrictions, explicit order approval, simulated status wording, and prompt-injection defenses. PostgreSQL remains authoritative for prices, dietary/allergy checks, ownership, expiry, and placement.

## Evaluation evidence

The historical official run exercised all 40 intents. Its prior evaluator reported a heuristic 40/40, but did not preserve tool names and raw tool results. The evidence audit therefore classifies **4/40 strict successes**, **14/40 safe fallbacks**, **0/40 failures**, and **22/40 unverified**. The heuristic result is not reported as strict success.

The corrected v2 evaluator preserves the full 40-intent coverage and records tool names, arguments, structured results, errors, cart snapshots, order events, deterministic guardrail outcomes, tokens, latency, and estimated cost. Secret-like values are redacted. V1 evidence remains unchanged.

The no-call estimator uses the actual V1 aggregate usage of 702,211 input tokens and 7,552 output tokens, with a fourfold reserve, for **$0.9182** at the runner's configured rates. It keeps the existing **$1.20** spending cap, 40 intents, and eight-step model limit. Each intent is sent with one fresh user message rather than accumulated cross-intent or multi-turn context. This reserve is an empirical estimate, not a provider billing guarantee. The corrected run is still **0/40** because it was not executed; no additional paid requests were made in this pass.

Run `npm run eval:estimate` from `backend` to reproduce the no-call estimate. `npm run eval:run` can make paid Gemini requests and must only be run when spending is explicitly authorized.

## Security and deployment

The browser holds a short-lived user access token. Backend-only Supabase secret and Gemini API keys must never be committed or sent to the browser. MCP requests are user-scoped. SQL functions verify confirmation ownership, expiry, cart version, dietary restrictions, and one-time use.

Chat restrictions are scoped to a user and conversation and expire after four hours. Restaurant/menu content is treated as untrusted data. Integration tests use isolated fresh evaluation accounts and intentionally retain those rows for auditability.

The local verification milestone is **95/95 integration assertions** (56 MCP and 39 group ordering), **12/12 MCP tools**, and **59/59 unit tests**. No public service or public model endpoint has been verified. See `PROGRESS.md` for the official eight-area status and deployment blockers.
