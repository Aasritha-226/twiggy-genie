import test from "node:test";
import assert from "node:assert/strict";
import { matchesFoodSearch, normalizeFoodSearchText } from "../utils/food-search.js";

test("common idli, biryani, dosa, and paneer spellings share canonical search terms", () => {
  const variants = [
    ["idly", "Idli Sambar"],
    ["idli", "Idly Sambar"],
    ["biriyani", "Paneer Biryani"],
    ["biryani", "Paneer Biriyani"],
    ["dosai", "Masala Dosa"],
    ["dosa", "Masala Dosai"],
    ["panneer", "Chilli Paneer"],
    ["paneer", "Chilli Panneer"],
  ] as const;
  for (const [query, dish] of variants) {
    assert.equal(matchesFoodSearch(query, dish), true, `${query} should match ${dish}`);
  }
});

test("food search is case insensitive and retains partial substring matching", () => {
  assert.equal(matchesFoodSearch("IDLY", "Idli Sambar"), true);
  assert.equal(matchesFoodSearch("pane", "Paneer Butter Masala"), true);
  assert.equal(matchesFoodSearch("South Indian", "Masala Dosa", "Dosa Express", "South Indian"), true);
  assert.equal(matchesFoodSearch("lobster", "Idli Sambar", "South Indian"), false);
  assert.equal(normalizeFoodSearchText("Paneer-BIRiyani"), "paneer biryani");
});
