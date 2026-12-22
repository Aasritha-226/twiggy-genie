
/**
 * Twiggy Genie
 * Centralized food safety and dietary guardrails.
 */

export type Diet =
  | "veg"
  | "jain"
  | "eggetarian"
  | "nonveg";

export type VegType =
  | "veg"
  | "egg"
  | "nonveg";

export interface FoodSafetyProfile {
  diet: Diet;
  allergens: string[];
}

export interface FoodSafetyDish {
  veg_type: VegType;
  jain_friendly: boolean;
  allergens: string[];
}

export interface FoodSafetyResult {
  allowed: boolean;
  reasons: string[];
  conflicting_allergens: string[];
}

/**
 * Normalize common allergen naming variations.
 */
export function normalizeAllergen(
  allergen: string
): string {
  const normalized = allergen
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, "_");

  const aliases: Record<string, string> = {
    peanuts: "peanut",
    groundnut: "peanut",
    groundnuts: "peanut",
    tree_nuts: "tree_nut",
    treenut: "tree_nut",
    treenuts: "tree_nut",
    dairy: "milk",
    eggs: "egg",
    soya: "soy",
    soybeans: "soy",
    sesame_seeds: "sesame",
    shell_fish: "shellfish",
    crustaceans: "shellfish"
  };

  return Object.hasOwn(aliases, normalized)
    ? aliases[normalized]!
    : normalized;
}

/**
 * Check whether a dish satisfies the user's diet.
 */
export function isDietCompatible(
  diet: Diet,
  dish: FoodSafetyDish
): boolean {
  switch (diet) {
    case "veg":
      return dish.veg_type === "veg";

    case "jain":
      return (
        dish.veg_type === "veg" &&
        dish.jain_friendly === true
      );

    case "eggetarian":
      return (
        dish.veg_type === "veg" ||
        dish.veg_type === "egg"
      );

    case "nonveg":
      return (
        dish.veg_type === "veg" ||
        dish.veg_type === "egg" ||
        dish.veg_type === "nonveg"
      );

    default:
      return false;
  }
}

/**
 * Identify allergens shared by the dish
 * and the customer's restricted allergen list.
 */
export function findConflictingAllergens(
  customerAllergens: string[],
  dishAllergens: string[]
): string[] {
  const restricted = new Set(
    customerAllergens.map(normalizeAllergen)
  );

  const conflicts = dishAllergens
    .map(normalizeAllergen)
    .filter((allergen) => restricted.has(allergen));

  return [...new Set(conflicts)].sort();
}

/**
 * Perform complete food safety validation.
 */
export function validateFoodSafety(
  profile: FoodSafetyProfile,
  dish: FoodSafetyDish
): FoodSafetyResult {
  const reasons: string[] = [];

  if (!isDietCompatible(profile.diet, dish)) {
    reasons.push(
      `Dish is incompatible with ${profile.diet} diet`
    );
  }

  // Reject missing or malformed allergen metadata.
  if (
    !Array.isArray(profile.allergens) ||
    !Array.isArray(dish.allergens) ||
    !profile.allergens.every(
      (value) => typeof value === "string" && value.trim()
    ) ||
    !dish.allergens.every(
      (value) => typeof value === "string" && value.trim()
    )
  ) {
    reasons.push("Invalid allergen information");

    return {
      allowed: false,
      reasons,
      conflicting_allergens: []
    };
  }

  const conflictingAllergens =
    findConflictingAllergens(
      profile.allergens,
      dish.allergens
    );

  if (conflictingAllergens.length > 0) {
    reasons.push(
      `Contains restricted allergens: ${
        conflictingAllergens.join(", ")
      }`
    );
  }

  return {
    allowed: reasons.length === 0,
    reasons,
    conflicting_allergens: conflictingAllergens
  };
}
