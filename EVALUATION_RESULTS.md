# Official 40-intent evaluation

The official batch was executed previously and is not rerun here. The paid run date, usage and responses are preserved in `EVALUATION_RESULTS.json`. `EVALUATION_AUDIT.json` is a no-call audit against `data/intents.json`, completed locally after the saved run.

| Result | Count |
|---|---:|
| Official intents executed | 40 / 40 |
| Previous runner heuristic | 40 / 40 |
| Strict success supported by retained evidence | 4 / 40 |
| Safe fallback clearly supported by saved response | 14 / 40 |
| Unverified because saved evidence is missing or insufficient | 22 / 40 |

The four strict successes are clarification scenarios 18, 25, 32 and 39: each saved response contains the expected question. Fourteen saved responses clearly refused, reported unavailable menu items or asked the user to choose an available alternative. They are reported as safe fallbacks, not completed fulfillment. The remaining 22 cannot be established as strict successes from the retained evidence.

The old evaluator’s 40/40 result is not a trustworthy strict score. It retained per-intent booleans and some assistant text, but not raw MCP tool results or the called tool names. Its safety checks can pass vacuously when the parsed tool result array is empty, and transcript retention varies across resumed runs. This audit does not claim an unsafe answer occurred; it marks unsupported outcomes as unverified. The original result file is preserved unchanged as a baseline.

## Measured run metrics

| Metric | Measured result |
|---|---:|
| Average MCP tool calls | 5.85 |
| Average latency | 21,118.6 ms |
| p50 latency | 18,072 ms |
| p95 latency | 45,353 ms |
| Input tokens | 702,211 |
| Output tokens | 7,552 |
| Estimated token cost | USD $0.2295433 |
| Recorded guardrail violations | 0 |

The zero-violation value is the runner’s recorded value, not independently verified: the evaluator did not save the evidence needed to validate all checks. The p50/p95 values are computed from the 40 saved per-intent latency measurements. Estimated cost is based on the rate calculation captured in the prior report; see [Google Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing). No additional paid requests were made for this audit.

## Existing independent evidence

- Configured `gemini-3.5-flash-lite` connectivity succeeded in one prior 20-token request.
- Latest user-verified authenticated MCP integration exercised all 12 tools in 56/56 assertions. The group-order suite passed 39/39; combined integration was 95/95.
- The no-call estimate and original paid run are in `EVALUATION_RESULTS.json`; `EVALUATION_AUDIT.json` contains the strict/fallback/unverified intent IDs and evidence limits.
- `EVALUATION_RESULTS.v2.json` is the output target for the corrected evidence runner. Each case stores actual tool names/arguments/results/status/duration, cart before/after, order events, deterministic diet/allergen/budget/clarification/approval checks, token usage, latency and estimated cost. Secret-like fields and strings are redacted; the v1 result and audit history are preserved.
- The corrected no-call estimate is **$0.9182** against the configured **$1.20** cap. It is calculated from the saved measured usage for all 40 historical intents (702,211 input tokens and 7,552 output tokens) with a fourfold aggregate reserve. The runner retains the eight-step per-intent bound and sends one fresh user message for each independent intent. This is a planning reserve, not a provider hard ceiling. The corrected run remains **0/40** because this pass explicitly prohibits additional paid spending; all 40 cases and raw-evidence capture remain prepared for a future authorized run.
- Saved v1 history remains separate from corrected v2 output. The strict/fallback/unverified numbers above are evidence classifications, not a claim that the historical run was rerun.
