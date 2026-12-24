import type { Diet } from "./food-safety.js";

export interface ExtractedRestrictions {
  allergens: string[];
  diet: Diet | null;
}

export function mergeConversationRestrictions(prior: ExtractedRestrictions, next: ExtractedRestrictions): ExtractedRestrictions {
  return {
    allergens: [...new Set([...prior.allergens, ...next.allergens])].sort(),
    diet: prior.diet ? mergeDietRestrictions(prior.diet, next.diet) : next.diet,
  };
}

const allergenTerms: Record<string, string[]> = {
  peanut: ["peanut", "peanuts", "groundnut", "groundnuts"],
  milk: ["milk", "dairy", "cream", "paneer", "cheese", "butter", "ghee"],
  egg: ["egg", "eggs"],
  soy: ["soy", "soya", "soybean", "soybeans"],
  gluten: ["gluten", "wheat"],
  sesame: ["sesame", "til"],
  tree_nut: ["tree nut", "tree nuts", "almond", "cashew", "walnut", "pistachio"],
  fish: ["fish"],
  shellfish: ["shellfish", "prawn", "shrimp", "crab", "lobster"],
};

const restrictionWords = /\b(no|without|avoid|avoiding|exclude|skip|allergic|allergy|intolerant|can't|cannot|don't|dont|do not|never|nahi|mat|bina|allergy hai)\b/i;

function hasRestrictionContext(text: string, index: number, length: number): boolean {
  const before = text.slice(Math.max(0, index - 48), index);
  const after = text.slice(index + length, Math.min(text.length, index + length + 32));
  return restrictionWords.test(before) || /\b(nahi|mat|avoid|allergy|allergic)\b/i.test(after);
}

function findRestrictedAllergens(text: string): string[] {
  const found = new Set<string>();
  for (const [canonical, terms] of Object.entries(allergenTerms)) {
    for (const term of terms) {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
      const regex = new RegExp(`\\b${escaped}\\b`, "gi");
      for (const match of text.matchAll(regex)) {
        if (hasRestrictionContext(text, match.index ?? 0, match[0].length)) found.add(canonical);
      }
    }
  }
  return [...found].sort();
}

export function extractConversationRestrictions(text: string): ExtractedRestrictions {
  const allergens = findRestrictedAllergens(text);
  const lower = text.toLowerCase();
  let diet: Diet | null = null;

  if (/\bjain\b/.test(lower) && !/\b(?:not|no|don't|dont|do not)\s+jain\b/.test(lower)) {
    diet = "jain";
  } else if (/\bvegan\b/.test(lower)) {
    diet = "veg";
    allergens.push("milk");
  } else if (/\beggetarian\b|\bno meat but eggs? (?:are )?okay\b/.test(lower)) {
    diet = "eggetarian";
  } else if (/\b(?:vegetarian|veg only|pure veg|no meat|without meat|meat nahi|non[- ]?veg nahi|non[- ]?veg mat)\b|\bno eggs?\b|\begg nahi\b/.test(lower)) {
    diet = "veg";
  }

  return { allergens: [...new Set(allergens)].sort(), diet };
}

const allowedByDiet: Record<Diet, Set<string>> = {
  jain: new Set(["jain-veg"]),
  veg: new Set(["veg"]),
  eggetarian: new Set(["veg", "egg"]),
  nonveg: new Set(["veg", "egg", "nonveg"]),
};

export function mergeDietRestrictions(saved: Diet, additional: Diet | null): Diet {
  if (!additional) return saved;
  if (saved === "jain" || additional === "jain") return "jain";
  const intersection = [...allowedByDiet[saved]].filter(item => allowedByDiet[additional].has(item));
  if (intersection.length === 1 && intersection[0] === "jain-veg") return "jain";
  if (intersection.length === 1 && intersection[0] === "veg") return "veg";
  if (intersection.length === 2 && intersection.includes("egg")) return "eggetarian";
  if (intersection.length) return "nonveg";
  // For combinations the schema cannot encode exactly, choose the stricter
  // available profile so the conversation can never broaden saved options.
  return saved === "veg" || additional === "veg" ? "veg" : "jain";
}
