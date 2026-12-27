import assert from "node:assert/strict";
import test from "node:test";
import { buildEmptyTurnResponse, assistantTextIsIncomplete } from "../utils/chat-response.js";
import { createSingleFlightCallCache, isExplicitCartClearRequest, mcpErrorDetails, needsRecommendationClarification, stableToolCallKey } from "../utils/chat-quality.js";

test("bare yes after multiple unselected recommendations asks once instead of choosing or mutating", () => {
  assert.equal(needsRecommendationClarification({ userText: "yes", assistantText: "I found two chicken dishes, both ₹184. Which would you like?", recommendationCount: 2 }), true);
  assert.equal(needsRecommendationClarification({ userText: "yes", assistantText: "My top pick is Chicken 65.", recommendationCount: 2 }), false);
  assert.equal(needsRecommendationClarification({ userText: "yes, add the first", assistantText: "I found two options.", recommendationCount: 2 }), false);
  assert.equal(needsRecommendationClarification({ userText: "yes", assistantText: "Which dish?", recommendationCount: 1 }), false);
});

test("basket clearing is allowed only when the latest request explicitly asks to clear or replace it", () => {
  assert.equal(isExplicitCartClearRequest("Please clear my basket"), true);
  assert.equal(isExplicitCartClearRequest("remove all items from the cart"), true);
  assert.equal(isExplicitCartClearRequest("Replace my basket with the new dishes"), true);
  for (const message of ["yes I approve", "I confirm", "I would like to proceed", "add another chicken dish"]) assert.equal(isExplicitCartClearRequest(message), false);
});

test("single-flight add cache prevents duplicate identical cart calls within a model turn", async () => {
  const cache = createSingleFlightCallCache<{ item_count: number }>();
  const keyA = stableToolCallKey("add_to_cart", { dish_id: "D0100", quantity: 1 });
  const keyB = stableToolCallKey("add_to_cart", { quantity: 1, dish_id: "D0100" });
  assert.equal(keyA, keyB, "argument key order must not allow duplicate mutations");
  let calls = 0;
  const first = cache.getOrStart(keyA, async () => { calls += 1; await Promise.resolve(); return { item_count: 1 }; });
  const second = cache.getOrStart(keyB, async () => { calls += 1; return { item_count: 2 }; });
  assert.deepEqual(await Promise.all([first, second]), [{ item_count: 1 }, { item_count: 1 }]);
  assert.deepEqual(await cache.getOrStart(keyA, async () => { calls += 1; return { item_count: 3 }; }), { item_count: 1 }, "a later model step reuses the first result too");
  assert.equal(calls, 1);
});

test("chat extracts the cart tool's actual safe error from MCP text content", () => {
  assert.deepEqual(mcpErrorDetails({ content: [{ type: "text", text: JSON.stringify({ code: "RESTAURANT_CONFLICT", error: "Your cart contains dishes from another restaurant." }) }] }), {
    code: "RESTAURANT_CONFLICT",
    message: "Your cart contains dishes from another restaurant.",
  });
  assert.deepEqual(mcpErrorDetails({ content: [{ type: "text", text: "not structured" }] }), {});
});

test("an incomplete preview stream is replaced with a complete response grounded in preview data", () => {
  assert.equal(assistantTextIsIncomplete("Here is your"), true);
  assert.equal(assistantTextIsIncomplete("Your full order preview is ready. Please confirm."), false);
  const response = buildEmptyTurnResponse({
    assistantText: "Here is your",
    hadSearch: false,
    everySearchWasEmpty: true,
    preview: { items: [{ dish_name: "Chicken 65", quantity: 1 }], total_amount: 184, restaurant_name: "Test Kitchen", delivery_address: "Banjara Hills", estimated_delivery_minutes: 27 },
  });
  assert.match(response ?? "", /Chicken 65/);
  assert.match(response ?? "", /Test Kitchen/);
  assert.match(response ?? "", /₹?184/);
  assert.match(response ?? "", /27 minutes/);
  assert.match(response ?? "", /No order has been placed yet/);
});
