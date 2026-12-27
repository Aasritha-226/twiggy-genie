export function isBareAffirmation(value: string): boolean {
  return /^(?:yes|yeah|yep|sure|okay|ok|go ahead)[.!\s]*$/i.test(value.trim());
}

export function isExplicitCartClearRequest(value: string): boolean {
  return /\b(?:clear|empty|remove all|delete all)\b.{0,35}\b(?:cart|basket)\b/i.test(value)
    || /\b(?:cart|basket)\b.{0,35}\b(?:clear|empty|remove all|delete all)\b/i.test(value)
    || /\breplace\b.{0,25}\b(?:cart|basket)\b/i.test(value);
}

export function needsRecommendationClarification(input: {
  userText: string;
  assistantText: string;
  recommendationCount: number;
}): boolean {
  if (!isBareAffirmation(input.userText) || input.recommendationCount < 2) return false;
  if (/\b(?:i recommend|my (?:top )?pick|best (?:option|choice)|i(?:'|’)d choose|i suggest|my recommendation|go with)\b/i.test(input.assistantText)) return false;
  return /\b(?:two|2|several|multiple|a few)\b.{0,40}\b(?:dishes|options|choices|recommendations)\b/i.test(input.assistantText)
    || /(?:^|\n)\s*(?:1[.)]|[-*])\s+.+(?:\n|$)[\s\S]*?(?:^|\n)\s*(?:2[.)]|[-*])\s+/m.test(input.assistantText)
    || (/(?:₹|rs\.?\s*)\s*\d+/i.test(input.assistantText) && (input.assistantText.match(/(?:₹|rs\.?\s*)\s*\d+/gi)?.length ?? 0) > 1);
}

export function mcpErrorDetails(result: unknown): { code?: string; message?: string } {
  if (!result || typeof result !== "object") return {};
  const response = result as { structuredContent?: unknown; content?: unknown[] };
  const structured = response.structuredContent;
  if (structured && typeof structured === "object") {
    const value = structured as Record<string, unknown>;
    return {
      ...(typeof value.code === "string" ? { code: value.code } : {}),
      ...(typeof value.error === "string" ? { message: value.error } : {}),
    };
  }
  for (const item of response.content ?? []) {
    if (!item || typeof item !== "object") continue;
    const content = item as { type?: unknown; text?: unknown };
    if (content.type !== "text" || typeof content.text !== "string") continue;
    try {
      const value = JSON.parse(content.text) as Record<string, unknown>;
      return {
        ...(typeof value.code === "string" ? { code: value.code } : {}),
        ...(typeof value.error === "string" ? { message: value.error } : {}),
      };
    } catch {
      // MCP text can contain a non-JSON explanation; do not expose it as a code.
    }
  }
  return {};
}

export function stableToolCallKey(toolName: string, input: Record<string, unknown>): string {
  const canonical = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(canonical);
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value as Record<string, unknown>).sort(([a], [b]) => a.localeCompare(b)).map(([key, child]) => [key, canonical(child)]));
    }
    return value;
  };
  return `${toolName}:${JSON.stringify(canonical(input))}`;
}

export function createSingleFlightCallCache<T>() {
  const calls = new Map<string, Promise<T>>();
  return {
    has(key: string): boolean { return calls.has(key); },
    getOrStart(key: string, start: () => Promise<T>): Promise<T> {
      const existing = calls.get(key);
      if (existing) return existing;
      const pending = start();
      calls.set(key, pending);
      return pending;
    },
  };
}
