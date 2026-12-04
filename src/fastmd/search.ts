export interface TextMatch {
  textIndex: number;
  start: number;
  length: number;
}

export function findTextMatches(texts: string[], query: string): TextMatch[] {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) return [];

  const escapedQuery = normalizedQuery.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(escapedQuery, "giu");
  const matches: TextMatch[] = [];
  texts.forEach((text, textIndex) => {
    for (const match of text.matchAll(pattern)) {
      matches.push({ textIndex, start: match.index, length: match[0].length });
    }
  });
  return matches;
}
