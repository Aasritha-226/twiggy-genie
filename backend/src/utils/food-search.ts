const spellingAliases: Record<string, string> = {
  idly: "idli",
  biriyani: "biryani",
  dosai: "dosa",
  panneer: "paneer",
};

export function normalizeFoodSearchText(value: string): string {
  return value
    .normalize("NFKC")
    .toLocaleLowerCase("en-US")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(/\s+/)
    .map((word) => spellingAliases[word] ?? word)
    .join(" ");
}

export function matchesFoodSearch(query: string, ...candidates: string[]): boolean {
  const needle = normalizeFoodSearchText(query);
  if (!needle) return true;
  return candidates.some((candidate) =>
    normalizeFoodSearchText(candidate).includes(needle)
  );
}
