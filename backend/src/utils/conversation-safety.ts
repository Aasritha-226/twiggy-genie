import type { Diet } from "./food-safety.js";

export interface ExtractedRestrictions {
  allergens: string[];
  diet: Diet | null;
  /** Hard per-dish ceiling. Undefined means this turn did not change it; null clears it. */
  maxDishPrice?: number | null;
  /** Hard complete-order total ceiling, independent from per-dish search price. */
  maxOrderTotal?: number | null;
}

export function mergeConversationRestrictions(prior: ExtractedRestrictions, next: ExtractedRestrictions): ExtractedRestrictions {
  const merged: ExtractedRestrictions = {
    allergens: [...new Set([...prior.allergens, ...next.allergens])].sort(),
    diet: prior.diet ? mergeDietRestrictions(prior.diet, next.diet) : next.diet,
  };
  const maxDishPrice = next.maxDishPrice !== undefined ? next.maxDishPrice : prior.maxDishPrice;
  const maxOrderTotal = next.maxOrderTotal !== undefined ? next.maxOrderTotal : prior.maxOrderTotal;
  if (maxDishPrice !== undefined) merged.maxDishPrice = maxDishPrice;
  if (maxOrderTotal !== undefined) merged.maxOrderTotal = maxOrderTotal;
  return merged;
}

const amountPattern = /(?:₹|rs\.?\s*)?(\d{1,3}(?:,\d{3})+|\d{1,6})(?:\.\d{1,2})?\s*(?:rupees?)?/gi;
const budgetLanguage = /\b(?:under|below|less than|at most|no more than|up to|maximum|max|price ceiling|price limit|budget|spend|limit|cap)\b/i;

export function extractPriceRestrictions(text: string): Pick<ExtractedRestrictions, "maxDishPrice" | "maxOrderTotal"> {
  const result: Pick<ExtractedRestrictions, "maxDishPrice" | "maxOrderTotal"> = {};
  const clearDish = /\b(?:remove|clear|unset|no longer use)\b.{0,30}\b(?:dish|item|per[- ]dish|per[- ]item)\b.{0,25}\b(?:price )?(?:limit|ceiling|cap|budget)\b/i.test(text);
  const clearTotal = /\b(?:remove|clear|unset|no longer use)\b.{0,30}\b(?:order|cart|overall|total)\b.{0,25}\b(?:budget|limit|ceiling|cap)\b/i.test(text);
  if (clearDish) result.maxDishPrice = null;
  if (clearTotal) result.maxOrderTotal = null;

  for (const match of text.matchAll(amountPattern)) {
    const index = match.index ?? 0;
    const before = text.slice(Math.max(0, index - 55), index);
    const after = text.slice(index + match[0].length, Math.min(text.length, index + match[0].length + 20));
    const directlyAfter = /^\s+(?:max|maximum|limit|ceiling|budget|total|overall|order|cart)\b/i.test(after) ? after : "";
    const context = `${before} ${directlyAfter}`;
    if (!budgetLanguage.test(context)) continue;
    const amount = Number(match[1].replaceAll(",", ""));
    if (!Number.isFinite(amount) || amount < 1 || amount > 100000) continue;
    const explicitTotalScope = /\b(?:total|overall|whole order|entire order|cart total|(?:order|cart)\s+budget|spend(?:ing)?\s+(?:limit|budget)|total\s+budget)\b/i.test(context);
    const explicitDishScope = /\b(?:per[- ]dish|per[- ]item|each dish|each item|single dish|dish price|item price)\b/i.test(context);
    const totalScope = explicitTotalScope && !explicitDishScope;
    if (totalScope) result.maxOrderTotal = amount;
    else result.maxDishPrice = amount;
  }
  return result;
}

export function effectiveDishPriceCeiling(requestedMaxPrice: number | undefined, conversationMaxDishPrice: number | null | undefined): number {
  return Math.min(requestedMaxPrice ?? 100000, conversationMaxDishPrice ?? 100000);
}

export function isWithinOrderTotalLimit(totalAmount: number, maxOrderTotal: number | null | undefined): boolean {
  return maxOrderTotal === undefined || maxOrderTotal === null || totalAmount <= maxOrderTotal;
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

  return { allergens: [...new Set(allergens)].sort(), diet, ...extractPriceRestrictions(text) };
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
