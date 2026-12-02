// Pure parsing helpers for folder names. Shared by the indexer and the ranking
// test so the search_text they build is identical.

import { normalizeText, squashText } from "./match";

// Most project folders end in " Created On MM.DD.YYYY"; older ones do not.
const CREATED_ON = /\s*created on\s+(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{2,4})\s*$/i;

// The project name without its "Created On ..." suffix, for display and search.
export function stripCreatedOn(folderName: string): string {
  return folderName.replace(CREATED_ON, "").trim();
}

// The creation date parsed from a "Created On MM.DD.YYYY" suffix, as YYYY-MM-DD,
// or null when there is no such suffix or it does not parse.
export function parseCreatedOn(folderName: string): string | null {
  const m = folderName.match(CREATED_ON);
  if (!m) return null;
  let [, mm, dd, yy] = m;
  let year = Number(yy);
  if (yy.length === 2) year += 2000;
  const month = Number(mm);
  const day = Number(dd);
  if (month < 1 || month > 12 || day < 1 || day > 31 || year < 2000 || year > 2100) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// A 4-digit year when the folder level is a bare year (so category folders like
// "Listings" index with a null year).
export function parseYear(levelName: string): number | null {
  const t = levelName.trim();
  if (/^\d{4}$/.test(t)) {
    const y = Number(t);
    if (y >= 2000 && y <= 2100) return y;
  }
  return null;
}

// What search ranks against: client + project (suffix stripped) + the matched
// monday project name + creator names, normalized. Returns both the spaced and
// the spaceless (squash) form.
export function buildSearchText(parts: {
  client: string;
  project: string;
  mondayName?: string | null;
  creators?: string[];
}): { search_text: string; search_squash: string } {
  const pieces = [
    parts.client,
    stripCreatedOn(parts.project),
    parts.mondayName ?? "",
    ...(parts.creators ?? []),
  ].filter(Boolean);
  const joined = pieces.join(" ");
  return { search_text: normalizeText(joined), search_squash: squashText(joined) };
}
