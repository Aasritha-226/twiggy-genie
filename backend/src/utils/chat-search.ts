const dishTerms: Record<string, string> = {
  chicken: "chicken",
  mutton: "mutton",
  lamb: "lamb",
  fish: "fish",
  prawn: "prawn",
  shrimp: "shrimp",
  egg: "egg",
  paneer: "paneer",
  panneer: "paneer",
  idly: "idli",
  idli: "idli",
  biriyani: "biryani",
  biryani: "biryani",
  dosai: "dosa",
  dosa: "dosa",
};

export type ChatSearchArguments = Record<string, unknown>;

/** Repairs common model field confusion without widening any search restriction. */
export function normalizeChatSearchArguments(input: ChatSearchArguments, userText: string): ChatSearchArguments {
  const normalized = { ...input };
  const query = typeof normalized.query === "string" ? normalized.query.trim() : "";
  const cuisine = typeof normalized.cuisine === "string" ? normalized.cuisine.trim() : "";
  const foodQuery = dishTerms[cuisine.toLowerCase()];
  if (!query && foodQuery && new RegExp(`\\b${cuisine.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(userText)) {
    normalized.query = foodQuery;
    delete normalized.cuisine;
  }

  if (/\b(?:quick(?:ly)?|fast(?:er)?|soon)\b/i.test(userText)) {
    const currentEta = typeof normalized.max_eta_minutes === "number" ? normalized.max_eta_minutes : 30;
    normalized.max_eta_minutes = Math.min(currentEta, 30);
    if (normalized.sort_by === undefined) normalized.sort_by = "eta";
  }
  return normalized;
}

export function stableSearchKey(input: ChatSearchArguments): string {
  return JSON.stringify(Object.fromEntries(Object.entries(input).sort(([a], [b]) => a.localeCompare(b))));
}
