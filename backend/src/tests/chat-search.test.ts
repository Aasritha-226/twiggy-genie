import test from "node:test";
import assert from "node:assert/strict";
import { normalizeChatSearchArguments, stableSearchKey } from "../utils/chat-search.js";

test("dish/protein model field confusion becomes one constrained food search", () => {
  const args = normalizeChatSearchArguments(
    { cuisine: "Chicken", max_price: 200, sort_by: "eta", exclude_allergens: ["peanut"] },
    "order me Chicken under Rs 200 and it should come quickly",
  );
  assert.deepEqual(args, { max_price: 200, sort_by: "eta", exclude_allergens: ["peanut"], query: "chicken", max_eta_minutes: 30 });
});

test("quick searches keep a stricter requested delivery ceiling", () => {
  assert.deepEqual(
    normalizeChatSearchArguments({ cuisine: "paneer", max_price: 200, max_eta_minutes: 18 }, "paneer quickly under Rs 200"),
    { max_price: 200, max_eta_minutes: 18, query: "paneer", sort_by: "eta" },
  );
});

test("actual cuisine searches are not rewritten as dish searches", () => {
  assert.deepEqual(
    normalizeChatSearchArguments({ cuisine: "South Indian", max_price: 200 }, "South Indian food under Rs 200, quickly"),
    { cuisine: "South Indian", max_price: 200, max_eta_minutes: 30, sort_by: "eta" },
  );
});

test("equivalent search arguments share a stable cache key", () => {
  assert.equal(stableSearchKey({ query: "chicken", max_price: 200 }), stableSearchKey({ max_price: 200, query: "chicken" }));
});

test("the observed cuisine=chicken then query=chicken retries collapse to one search", () => {
  const prompt = "order me Chicken under Rs 200 and it should come quickly";
  const mistakenFirstCall = normalizeChatSearchArguments({ cuisine: "chicken", max_price: 200, sort_by: "eta" }, prompt);
  const correctedRetry = normalizeChatSearchArguments({ query: "chicken", max_price: 200, max_eta_minutes: 30, sort_by: "eta" }, prompt);
  assert.equal(stableSearchKey(mistakenFirstCall), stableSearchKey(correctedRetry));
});
