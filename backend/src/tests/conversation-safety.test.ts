import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { effectiveDishPriceCeiling, extractConversationRestrictions, isWithinOrderTotalLimit, mergeConversationRestrictions, mergeDietRestrictions } from "../utils/conversation-safety.js";

test("additional allergen restriction is extracted from English", () => {
  assert.deepEqual(extractConversationRestrictions("Please avoid peanuts and dairy").allergens, ["milk", "peanut"]);
});

test("additional allergen restriction supports common Hinglish forms", () => {
  assert.deepEqual(extractConversationRestrictions("peanut nahi, mujhe allergy hai").allergens, ["peanut"]);
});

test("mentions without a restriction do not add an allergen", () => {
  assert.deepEqual(extractConversationRestrictions("I would like a peanut chutney").allergens, []);
});

test("vegan request adds milk restriction", () => {
  assert.deepEqual(extractConversationRestrictions("I want a vegan meal").allergens, ["milk"]);
});

test("additional dietary restrictions cannot weaken saved diet", () => {
  assert.equal(mergeDietRestrictions("veg", "eggetarian"), "veg");
  assert.equal(mergeDietRestrictions("jain", "nonveg"), "jain");
  assert.equal(mergeDietRestrictions("nonveg", "veg"), "veg");
});

test("conversation restrictions accumulate across turns without weakening diet", () => {
  const first = extractConversationRestrictions("Please avoid peanuts");
  const second = extractConversationRestrictions("Also no eggs, vegetarian please");
  assert.deepEqual(mergeConversationRestrictions(first, second), { allergens: ["egg", "peanut"], diet: "veg" });
  assert.deepEqual(mergeConversationRestrictions({ allergens: ["peanut"], diet: "jain" }, { allergens: [], diet: "nonveg" }), { allergens: ["peanut"], diet: "jain" });
});

test("per-dish price ceiling survives later searches that omit or raise max_price", () => {
  const first = extractConversationRestrictions("Find a dessert under ₹150");
  const followup = mergeConversationRestrictions(first, extractConversationRestrictions("Try another dessert"));
  assert.equal(followup.maxDishPrice, 150);
  assert.equal(effectiveDishPriceCeiling(undefined, followup.maxDishPrice), 150);
  assert.equal(effectiveDishPriceCeiling(500, followup.maxDishPrice), 150);
  assert.equal(effectiveDishPriceCeiling(100, followup.maxDishPrice), 100);
});

test("explicit per-dish price changes replace the old ceiling without changing order total", () => {
  const initial = extractConversationRestrictions("Find a dessert under ₹150");
  const changed = mergeConversationRestrictions(initial, extractConversationRestrictions("Increase my per-dish price limit to ₹300"));
  assert.equal(changed.maxDishPrice, 300);
  assert.equal(changed.maxOrderTotal, undefined);
  const cleared = mergeConversationRestrictions(changed, extractConversationRestrictions("Clear my per-dish price ceiling"));
  assert.equal(cleared.maxDishPrice, null);
});

test("per-dish ceiling and total order budget are extracted and merged independently", () => {
  const first = extractConversationRestrictions("Dessert under ₹150 and total order budget ₹900");
  assert.equal(first.maxDishPrice, 150);
  assert.equal(first.maxOrderTotal, 900);
  assert.equal(effectiveDishPriceCeiling(undefined, first.maxDishPrice), 150);
  assert.equal(isWithinOrderTotalLimit(500, first.maxOrderTotal), true);
  assert.equal(isWithinOrderTotalLimit(901, first.maxOrderTotal), false);
  const changed = mergeConversationRestrictions(first, extractConversationRestrictions("Raise my total cart budget to ₹1200"));
  assert.equal(changed.maxDishPrice, 150);
  assert.equal(changed.maxOrderTotal, 1200);
});

test("ordering intent does not turn a per-dish price cap into a total-order cap", () => {
  const first = extractConversationRestrictions("I want to order chicken below Rs 200");
  assert.equal(first.maxDishPrice, 200);
  assert.equal(first.maxOrderTotal, undefined);
  const raisedTotal = mergeConversationRestrictions(first, extractConversationRestrictions("Increase my total budget to Rs 500"));
  assert.equal(raisedTotal.maxDishPrice, 200);
  assert.equal(raisedTotal.maxOrderTotal, 500);
  assert.equal(isWithinOrderTotalLimit(368, raisedTotal.maxOrderTotal), true, "two Rs 184 units fit the explicit Rs 500 total budget");
});

test("price limits stay isolated when restriction snapshots use different user conversation keys", () => {
  const limits = new Map<string, ReturnType<typeof extractConversationRestrictions>>();
  limits.set("user-a:conversation-a", extractConversationRestrictions("Dishes under ₹150"));
  limits.set("user-a:conversation-b", extractConversationRestrictions("Total order budget ₹1200"));
  limits.set("user-b:conversation-a", extractConversationRestrictions(""));
  assert.equal(limits.get("user-a:conversation-a")?.maxDishPrice, 150);
  assert.equal(limits.get("user-a:conversation-b")?.maxDishPrice, undefined);
  assert.equal(limits.get("user-b:conversation-a")?.maxDishPrice, undefined);
});

test("database restriction lookup is scoped by both authenticated user and conversation", async () => {
  const source = await readFile(new URL("../../src/services/conversation-restrictions.service.ts", import.meta.url), "utf8");
  assert.match(source, /\.eq\("user_id", userId\)\.eq\("conversation_id", conversationId\)/);
  const migration = await readFile(new URL("../../../supabase/migrations/009_conversation_price_limits.sql", import.meta.url), "utf8");
  assert.match(migration, /ADD COLUMN IF NOT EXISTS max_dish_price/);
  assert.match(migration, /ADD COLUMN IF NOT EXISTS max_order_total/);
  assert.match(migration, /max_dish_price IS NULL OR max_dish_price BETWEEN 1 AND 100000/);
  assert.match(migration, /max_order_total IS NULL OR max_order_total BETWEEN 1 AND 100000/);
});

test("no egg narrows to vegetarian, while explicit egg allowance stays eggetarian", () => {
  assert.equal(extractConversationRestrictions("no eggs please").diet, "veg");
  assert.equal(extractConversationRestrictions("no meat but eggs are okay").diet, "eggetarian");
});
