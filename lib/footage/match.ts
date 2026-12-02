// The Footage Finder matcher. PURE and importable (no DB, no network) so it is
// unit-testable on its own and so the same ranking runs live and in the test.
//
// Real folder names are messy, so matching is loose: query tokens are matched
// against both the normalized text ("san lorenzo") and a squashed, spaceless
// version ("sanlorenzo") so "Sanlorenzo" finds a "San Lorenzo" folder, and a
// trigram similarity catches word order and small typos. See the five known
// answers in scripts/footage-match-test.mjs.

export function normalizeText(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function squashText(s: string): string {
  return (s || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
}

// Stopwords that should not drive a match on their own.
const STOP = new Set(["the", "and", "for", "of", "a", "an", "to", "x", "with"]);

export function queryTokens(query: string): string[] {
  return normalizeText(query)
    .split(" ")
    .filter((t) => t.length > 0)
    .filter((t) => /[0-9]/.test(t) || (t.length >= 2 && !STOP.has(t)));
}

// Trigram set of a normalized string (padded, like pg_trgm).
function trigrams(s: string): Set<string> {
  const padded = `  ${s} `;
  const out = new Set<string>();
  const clean = padded.replace(/\s+/g, " ");
  for (let i = 0; i < clean.length - 2; i++) out.add(clean.slice(i, i + 3));
  return out;
}

// Dice similarity of two normalized strings' trigram sets (0..1).
export function trigramSimilarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let inter = 0;
  for (const g of ta) if (tb.has(g)) inter++;
  return (2 * inter) / (ta.size + tb.size);
}

export type Scorable = { search_text: string; search_squash?: string };

// Score one candidate against the query. 0 means no match worth showing.
export function scoreMatch(query: string, cand: Scorable): number {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return 0;
  const text = normalizeText(cand.search_text);
  const squash = cand.search_squash ? cand.search_squash : squashText(cand.search_text);

  let hits = 0;
  for (const t of tokens) {
    // A token counts if it appears as a word-ish substring of the normalized
    // text, or anywhere in the spaceless squash ("san lorenzo" -> sanlorenzo).
    if (text.includes(t) || squash.includes(t)) hits++;
  }
  const coverage = hits / tokens.length;
  if (hits === 0) {
    // Nothing matched by token; only keep it if the whole query is trigram-close.
    const sim = trigramSimilarity(normalizeText(query), text);
    return sim >= 0.45 ? sim * 0.5 : 0;
  }

  const sim = trigramSimilarity(normalizeText(query), text);
  const allBonus = hits === tokens.length ? 0.3 : 0;
  // Token coverage carries most of the weight; trigram similarity breaks ties
  // and rewards close word order; the all-tokens bonus floats exact-ish hits up.
  return coverage * 0.62 + sim * 0.25 + allBonus;
}

export type RankInput<T extends Scorable> = T;

// Rank candidates best-first, keeping only those above a small floor.
export function rankMatches<T extends Scorable>(
  query: string,
  candidates: T[],
  limit = 30
): Array<T & { score: number }> {
  const scored = candidates
    .map((c) => ({ ...c, score: scoreMatch(query, c) }))
    .filter((c) => c.score > 0.08)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}
