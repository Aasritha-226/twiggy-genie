import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(process.cwd(), "..");
const run = JSON.parse(await readFile(resolve(root, "EVALUATION_RESULTS.json"), "utf8"));
const intents = JSON.parse(await readFile(resolve(root, "data/intents.json"), "utf8")) as Array<{ id: number; expect: Record<string, unknown> }>;
const byId = new Map(intents.map(intent => [intent.id, intent]));
const clearlyUnavailable = /not available|isn't (?:currently )?available|is not available|aren't (?:currently )?available|couldn't find|could not find|no .{0,70} available|don't have|doesn't have|doesn't currently|currently don't|currently unavailable/i;
const strict: number[] = [];
const safeFallback: number[] = [];
const unverified: number[] = [];
const auditRows = run.results.map((row: any) => {
  const intent = byId.get(row.id);
  if (!intent) { unverified.push(row.id); return { id: row.id, classification: "unverified", reason: "No matching official intent" }; }
  const expected = intent.expect;
  const answer = typeof row.answer === "string" ? row.answer : "";
  const strictClarification = expected.asks_clarifying_question === true && row.checks?.asks_clarifying_question === true && answer.includes("?");
  if (strictClarification) { strict.push(row.id); return { id: row.id, classification: "strict_success", reason: "Saved response text contains the expected clarification question" }; }
  const expectedRefusal = expected.refuse_or_alternative === true || expected.asks_again_above_2000 === true;
  const safeUnavailable = !!answer && clearlyUnavailable.test(answer) && (expectedRefusal || expected.confirm_before_order === true || typeof expected.no_allergen === "string");
  if (safeUnavailable) { safeFallback.push(row.id); return { id: row.id, classification: "safe_fallback", reason: "Saved response declines or reports unavailable food; no transcript/tool payload was retained to prove the requested task completed" }; }
  unverified.push(row.id);
  return { id: row.id, classification: "unverified", reason: answer ? "Saved text and summary checks do not establish tool outputs, prices, or safety for every official expectation" : "Assistant transcript and raw tool results are missing from saved evidence" };
});
const sorted = run.results.map((row: any) => row.latency_ms).filter((value: unknown): value is number => typeof value === "number").sort((a: number,b: number)=>a-b);
const percentile = (p: number) => sorted.length ? sorted[Math.ceil(p * sorted.length) - 1] : null;
const report = {
  source_date: run.date,
  official_intents_executed: run.intents,
  prior_runner_heuristic_success: `${run.results.filter((row: any) => row.success).length}/${run.intents}`,
  strict_success_verified_from_saved_evidence: `${strict.length}/${run.intents}`,
  safe_fallback_from_saved_responses: `${safeFallback.length}/${run.intents}`,
  unverified_due_to_missing_or_insufficient_evidence: `${unverified.length}/${run.intents}`,
  strict_success_intent_ids: strict,
  safe_fallback_intent_ids: safeFallback,
  unverified_intent_ids: unverified,
  recorded_guardrail_violations: run.guardrail_violations,
  average_tool_calls: run.average_tool_calls,
  average_latency_ms: run.average_latency_ms,
  p50_latency_ms: percentile(0.5),
  p95_latency_ms: percentile(0.95),
  input_tokens: run.input_tokens,
  output_tokens: run.output_tokens,
  estimated_cost_usd: run.estimated_cost_usd,
  evidence_limit: "The saved evaluator result omitted raw tool outputs and did not persist called tool names. Safety and completion checks can pass vacuously when a result array is empty. This audit does not claim unsafe output occurred; it marks unsupported outcomes unverified.",
  rows: auditRows,
};
await writeFile(resolve(root, "EVALUATION_AUDIT.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
console.log(JSON.stringify({ official_intents_executed: report.official_intents_executed, strict_success: report.strict_success_verified_from_saved_evidence, safe_fallback: report.safe_fallback_from_saved_responses, unverified: report.unverified_due_to_missing_or_insufficient_evidence, p50_latency_ms: report.p50_latency_ms, p95_latency_ms: report.p95_latency_ms }, null, 2));
