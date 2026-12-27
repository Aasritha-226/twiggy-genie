const APPROVALS = new Set([
  "yes", "yeah", "yep", "sure", "confirm", "confirm order",
  "place order", "place the order", "go ahead", "please do", "do it",
]);

export function isExplicitOrderApproval(value: string): boolean {
  const normalized = value.toLowerCase().trim().replace(/[.!]+$/g, "").replace(/\s+/g, " ").replace(/[,;]/g, "");
  return APPROVALS.has(normalized)
    || /^(?:yes\s+)?i\s+(?:approve|confirm)(?:\s+(?:this|the)\s+(?:order|preview))?$/.test(normalized)
    || /^(?:yes|yeah|yep|sure)\s+(?:i\s+)?(?:approve|confirm)(?:\s+(?:this|the)\s+(?:order|preview))?$/.test(normalized)
    || /^(?:i\s+)?(?:approve|confirm)\s+(?:this|the)\s+(?:order|preview)$/.test(normalized);
}

export function assistantRequestedOrderApproval(value: string): boolean {
  return /\b(?:confirm|approve)\s+(?:this\s+|the\s+)?(?:order|preview)\b/i.test(value)
    || /\b(?:place|proceed with)\s+(?:this\s+|the\s+)?order\b/i.test(value)
    || /\b(?:would you like|do you want|are you ready)\s+to\s+(?:place|confirm|approve)\b/i.test(value);
}

export function assistantRequestedSeparateApproval(value: string): boolean {
  return /\b(separate|additional|second|again|above|over)\b/i.test(value)
    && /\b(confirm|approval|approve|order|₹?\s*2,?000)\b/i.test(value);
}

export function isBestRatedSelection(value: string): boolean {
  return /\b(?:best[- ]rated|highest[- ]rated|best rating|highest rating)\b/i.test(value)
    && /\b(?:one|option|dish|rating|rated)\b/i.test(value);
}

export function chooseBestRatedRecommendation<T extends { dish_id: string; restaurant_rating: number | null; rating?: number | null; eta_minutes?: number; price?: number }>(
  candidates: T[],
  recommendedDishIds: string[],
): T | undefined {
  const allowed = new Set(recommendedDishIds);
  return candidates.filter(candidate => allowed.has(candidate.dish_id)).sort((a, b) =>
    (b.restaurant_rating ?? -1) - (a.restaurant_rating ?? -1)
    || (b.rating ?? -1) - (a.rating ?? -1)
    || (a.eta_minutes ?? Number.MAX_SAFE_INTEGER) - (b.eta_minutes ?? Number.MAX_SAFE_INTEGER)
    || (a.price ?? Number.MAX_SAFE_INTEGER) - (b.price ?? Number.MAX_SAFE_INTEGER)
    || a.dish_id.localeCompare(b.dish_id)
  )[0];
}
