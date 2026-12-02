// The Footage Finder matcher. PURE and importable (no DB, no network) so it is
// unit-testable on its own and so the same ranking runs live and in the test.
//
// Real folder names are messy and people type half-sentences ("pull the mystic
// 5200 content links from 2025"), so matching has to lean on the DISTINCTIVE
// words (client names, boat/model numbers) and ignore filler and words that
// appear in almost every project ("content", "shoot", a year). A result that
// only matched common words is not a real match and is dropped. See the known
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

// Words that must not drive a match on their own: articles/prepositions, the
// command verbs people type ("pull", "find", "links"), and the ubiquitous
// footage-domain words that appear in a large share of project folder names
// ("content", "shoot", "created", …). Stripping these focuses scoring on the
// distinctive tokens.
const STOP = new Set([
  "the", "a", "an", "and", "or", "for", "of", "to", "in", "on", "at", "by", "with", "from", "into", "out", "over", "x",
  "it", "its", "this", "that", "these", "those", "i", "we", "us", "our", "my", "me", "you", "your", "is", "are", "be",
  "pull", "get", "got", "find", "grab", "give", "show", "need", "needs", "want", "wants", "looking", "look", "search",
  "see", "open", "share", "send", "download", "link", "links", "please", "all", "any", "some", "latest", "recent",
  "content", "shoot", "shoots", "shots", "footage", "video", "videos", "photo", "photos", "photography", "photoshoot",
  "project", "projects", "created", "final", "finals", "raw", "edit", "edits", "selects", "asset", "assets", "media",
  "file", "files", "folder", "deliverables", "deliverable",
]);

function isYear(t: string): boolean {
  return /^(19|20)\d{2}$/.test(t);
}

// How much a query token is worth. Numbers that are not years (model/boat
// numbers like 5200, 435, 120) are the most distinctive; years are common
// (every project has one in its path and date); long words lean distinctive.
function tokenWeight(t: string): number {
  if (isYear(t)) return 0.4;
  if (/^\d+$/.test(t)) return 1.7; // a bare number: usually a model / boat number
  if (/\d/.test(t)) return 1.4; // alphanumeric like "m5200", "120ft"
  if (t.length >= 7) return 1.3;
  if (t.length <= 3) return 0.85;
  return 1.0;
}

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

// Score one candidate against the query. 0 means not worth showing.
export function scoreMatch(query: string, cand: Scorable): number {
  const tokens = queryTokens(query);
  if (tokens.length === 0) return 0;
  const text = normalizeText(cand.search_text);
  const squash = cand.search_squash ? cand.search_squash : squashText(cand.search_text);

  let hitW = 0;
  let totW = 0;
  let distinctiveHitW = 0; // weight of non-year tokens that hit
  let distinctiveTotW = 0; // weight of all non-year tokens
  for (const t of tokens) {
    const w = tokenWeight(t);
    totW += w;
    const yr = isYear(t);
    if (!yr) distinctiveTotW += w;
    // A token counts if it appears as a substring of the normalized text, or
    // anywhere in the spaceless squash ("san lorenzo" -> sanlorenzo).
    if (text.includes(t) || squash.includes(t)) {
      hitW += w;
      if (!yr) distinctiveHitW += w;
    }
  }

  // If the query had distinctive words and NONE of them matched, this is not a
  // real match — matching only a year or a common word is noise. Fall back to a
  // whole-query trigram check for typos / word-order, but only when it is strong.
  if (distinctiveTotW > 0 && distinctiveHitW === 0) {
    const sim = trigramSimilarity(normalizeText(query), text);
    return sim >= 0.5 ? sim * 0.4 : 0;
  }

  const coverage = totW > 0 ? hitW / totW : 0;
  const distinctiveCoverage = distinctiveTotW > 0 ? distinctiveHitW / distinctiveTotW : 0;
  const sim = trigramSimilarity(normalizeText(query), text);
  const allBonus = hitW >= totW - 1e-9 ? 0.25 : 0;
  // Distinctive coverage carries the most weight; overall coverage and trigram
  // similarity refine it; the all-tokens bonus floats exact-ish hits to the top.
  return distinctiveCoverage * 0.5 + coverage * 0.25 + sim * 0.2 + allBonus;
}

export type RankInput<T extends Scorable> = T;

// Rank candidates best-first, keeping only those clearly above the floor.
export function rankMatches<T extends Scorable>(
  query: string,
  candidates: T[],
  limit = 30
): Array<T & { score: number }> {
  const scored = candidates
    .map((c) => ({ ...c, score: scoreMatch(query, c) }))
    .filter((c) => c.score >= 0.15)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}
