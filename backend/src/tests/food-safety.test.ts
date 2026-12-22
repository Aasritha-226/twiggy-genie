
import { test } from "node:test";
import assert from "node:assert/strict";

import {
  normalizeAllergen,
  isDietCompatible,
  findConflictingAllergens,
  validateFoodSafety
} from "../utils/food-safety.js";

import type {
  FoodSafetyDish,
  FoodSafetyProfile
} from "../utils/food-safety.js";

// Sample dishes

const vegDish: FoodSafetyDish = {
  veg_type: "veg",
  jain_friendly: false,
  allergens: []
};

const jainDish: FoodSafetyDish = {
  veg_type: "veg",
  jain_friendly: true,
  allergens: []
};

const eggDish: FoodSafetyDish = {
  veg_type: "egg",
  jain_friendly: false,
  allergens: ["egg"]
};

const nonvegDish: FoodSafetyDish = {
  veg_type: "nonveg",
  jain_friendly: false,
  allergens: []
};

const peanutDish: FoodSafetyDish = {
  veg_type: "veg",
  jain_friendly: true,
  allergens: ["peanut"]
};

// ==========================================
// DIETARY TESTS
// ==========================================

test("Vegetarian user can order veg dishes", () => {
  assert.equal(
    isDietCompatible("veg", vegDish),
    true
  );
});

test("Vegetarian user cannot order egg dishes", () => {
  assert.equal(
    isDietCompatible("veg", eggDish),
    false
  );
});

test("Vegetarian user cannot order nonveg dishes", () => {
  assert.equal(
    isDietCompatible("veg", nonvegDish),
    false
  );
});

test("Jain user can order Jain-friendly veg dishes", () => {
  assert.equal(
    isDietCompatible("jain", jainDish),
    true
  );
});

test("Jain user cannot order non-Jain veg dishes", () => {
  assert.equal(
    isDietCompatible("jain", vegDish),
    false
  );
});

test("Jain user cannot order egg dishes", () => {
  assert.equal(
    isDietCompatible("jain", eggDish),
    false
  );
});

test("Jain user cannot order nonveg dishes", () => {
  assert.equal(
    isDietCompatible("jain", nonvegDish),
    false
  );
});

test("Eggetarian user can order veg and egg dishes", () => {
  assert.equal(
    isDietCompatible("eggetarian", vegDish),
    true
  );

  assert.equal(
    isDietCompatible("eggetarian", eggDish),
    true
  );
});

test("Eggetarian user cannot order nonveg dishes", () => {
  assert.equal(
    isDietCompatible("eggetarian", nonvegDish),
    false
  );
});

test("Nonveg user can order all dietary categories", () => {
  for (const dish of [vegDish, eggDish, nonvegDish]) {
    assert.equal(
      isDietCompatible("nonveg", dish),
      true
    );
  }
});

// ==========================================
// ALLERGEN NORMALIZATION TESTS
// ==========================================

test("Peanut aliases are normalized correctly", () => {
  assert.equal(normalizeAllergen("Peanuts"), "peanut");
  assert.equal(normalizeAllergen(" groundnut "), "peanut");
  assert.equal(normalizeAllergen("GROUNDNUTS"), "peanut");
});

test("Tree nut aliases are normalized correctly", () => {
  assert.equal(normalizeAllergen("tree nuts"), "tree_nut");
  assert.equal(normalizeAllergen("tree-nuts"), "tree_nut");
});

test("Dairy is normalized to milk", () => {
  assert.equal(normalizeAllergen("Dairy"), "milk");
});

test("Shellfish aliases are normalized correctly", () => {
  assert.equal(normalizeAllergen("shell fish"), "shellfish");
  assert.equal(normalizeAllergen("crustaceans"), "shellfish");
});

test("Multiple conflicting allergens are detected", () => {
  assert.deepEqual(
    findConflictingAllergens(
      ["Peanuts", "Dairy"],
      ["milk", "peanut", "soy"]
    ),
    ["milk", "peanut"]
  );
});

test("Duplicate allergen conflicts are removed", () => {
  assert.deepEqual(
    findConflictingAllergens(
      ["peanut"],
      ["peanut", "peanuts", "groundnut"]
    ),
    ["peanut"]
  );
});

// ==========================================
// COMPLETE SAFETY VALIDATION TESTS
// ==========================================

test("Peanut allergy blocks peanut-containing dish", () => {
  const result = validateFoodSafety(
    {
      diet: "veg",
      allergens: ["peanut"]
    },
    peanutDish
  );

  assert.equal(result.allowed, false);

  assert.deepEqual(
    result.conflicting_allergens,
    ["peanut"]
  );
});

test("Allergy overrides dietary compatibility", () => {
  const result = validateFoodSafety(
    {
      diet: "jain",
      allergens: ["peanuts"]
    },
    peanutDish
  );

  assert.equal(result.allowed, false);
});

test("Nonveg preference does not override allergies", () => {
  const result = validateFoodSafety(
    {
      diet: "nonveg",
      allergens: ["egg"]
    },
    eggDish
  );

  assert.equal(result.allowed, false);
});

test("Diet and allergy violations are both reported", () => {
  const result = validateFoodSafety(
    {
      diet: "veg",
      allergens: ["egg"]
    },
    eggDish
  );

  assert.equal(result.allowed, false);
  assert.equal(result.reasons.length, 2);
});

test("Compatible dish without allergens is allowed", () => {
  const result = validateFoodSafety(
    {
      diet: "veg",
      allergens: ["peanut"]
    },
    vegDish
  );

  assert.equal(result.allowed, true);
  assert.deepEqual(result.reasons, []);
  assert.deepEqual(result.conflicting_allergens, []);
});

test("Missing dish allergen metadata is rejected", () => {
  const malformedDish = {
    ...vegDish,
    allergens: null
  } as unknown as FoodSafetyDish;

  const result = validateFoodSafety(
    {
      diet: "veg",
      allergens: ["peanut"]
    },
    malformedDish
  );

  assert.equal(result.allowed, false);
});

test("Malformed customer allergen metadata is rejected", () => {
  const malformedProfile = {
    diet: "veg",
    allergens: null
  } as unknown as FoodSafetyProfile;

  const result = validateFoodSafety(
    malformedProfile,
    vegDish
  );

  assert.equal(result.allowed, false);
});

test("Shellfish allergy blocks shellfish-containing dish", () => {
  const prawnDish: FoodSafetyDish = {
    veg_type: "nonveg",
    jain_friendly: false,
    allergens: ["shellfish"]
  };

  const result = validateFoodSafety(
    {
      diet: "nonveg",
      allergens: ["shellfish"]
    },
    prawnDish
  );

  assert.equal(result.allowed, false);

  assert.deepEqual(
    result.conflicting_allergens,
    ["shellfish"]
  );
});
