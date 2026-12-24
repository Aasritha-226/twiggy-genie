import { test } from "node:test";
import assert from "node:assert/strict";
import { extractConversationRestrictions, mergeConversationRestrictions, mergeDietRestrictions } from "../utils/conversation-safety.js";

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

test("no egg narrows to vegetarian, while explicit egg allowance stays eggetarian", () => {
  assert.equal(extractConversationRestrictions("no eggs please").diet, "veg");
  assert.equal(extractConversationRestrictions("no meat but eggs are okay").diet, "eggetarian");
});
