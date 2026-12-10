// Matching a client by name and domain, for the brand intake.
//
// Clients don't type their business name the way it's on the deal ("S.I.
// Yachts" vs "SI Yachts", "The Grove Apartments" vs "Grove Apartments"), and
// the email they use is often the best clue to who they are. These helpers
// are shared by the intake submit (lib/intake/match.ts) and the deal side
// (lib/intake/deal.ts) so both read a name the same way.

import { isEmailAllowed } from "@/lib/auth/domain";

// Words that don't tell two businesses apart.
const FILLER = new Set(["the", "inc", "llc", "ltd", "co", "corp", "corporation", "company", "and", "of"]);
// Words too common in our verticals to identify a client on their own.
const GENERIC = new Set([
  "yacht", "yachts", "boat", "boats", "marine", "marina", "group", "home", "homes", "realty", "real", "estate",
  "property", "properties", "apartment", "apartments", "living", "residences", "aviation", "jet", "jets", "air",
  "resort", "resorts", "hotel", "hotels", "club", "sales", "services", "management", "partners", "holdings",
  "international", "usa", "florida", "fl", "development", "brokerage", "charter", "charters", "studio", "studios",
]);

export function nameTokens(s: string | null | undefined): string[] {
  return (s || "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .split(/[^a-z0-9]+/)
    .filter((t) => t && !FILLER.has(t));
}

/** One key per business name: case, punctuation and filler words ignored. */
export function nameKey(s: string | null | undefined): string {
  return nameTokens(s).join("");
}

/** The same business name, written differently ("S.I. Yachts" = "SI Yachts"). */
export function sameName(a: string | null | undefined, b: string | null | undefined): boolean {
  const ka = nameKey(a);
  return ka.length > 1 && ka === nameKey(b);
}

/** A short and long form of the same name: every word of one is in the other
 *  ("FIM" / "FIM Yachts - Fabbrica Italiana Motoscafi"), and the shorter one
 *  has a word that actually identifies someone (not just "Yachts"). */
export function namesCompatible(a: string | null | undefined, b: string | null | undefined): boolean {
  if (sameName(a, b)) return true;
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return false;
  const [small, big] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (!small.some((t) => !GENERIC.has(t))) return false;
  return small.every((t) => big.includes(t));
}

const FREE_MAIL = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "hotmail.com", "outlook.com", "live.com", "msn.com",
  "aol.com", "icloud.com", "me.com", "mac.com", "protonmail.com", "proton.me", "comcast.net", "verizon.net",
  "att.net", "sbcglobal.net", "bellsouth.net", "cox.net", "charter.net", "earthlink.net", "mail.com", "gmx.com",
  "zoho.com", "hey.com", "fastmail.com", "optonline.net", "roadrunner.com", "frontier.com",
]);
// A "website" that's really a profile somewhere else says nothing about who they are.
const NOT_A_SITE = new Set([
  "instagram.com", "facebook.com", "fb.com", "linktr.ee", "linkedin.com", "youtube.com", "tiktok.com", "x.com",
  "twitter.com", "google.com", "goo.gl", "bit.ly", "yelp.com", "boattrader.com", "yachtworld.com", "zillow.com",
  "apartments.com", "dropbox.com", "drive.google.com", "canva.com",
]);

/** example.com from www.example.com / shop.example.com (example.co.uk stays). */
function baseDomain(host: string): string {
  const parts = host.toLowerCase().replace(/\.$/, "").split(".").filter(Boolean);
  if (parts.length <= 2) return parts.join(".");
  const sld = parts[parts.length - 2];
  const tld = parts[parts.length - 1];
  if (tld.length === 2 && ["co", "com", "org", "net", "ac", "gov"].includes(sld)) return parts.slice(-3).join(".");
  return parts.slice(-2).join(".");
}

/** The client's company domain from their email: null for Gmail and the like,
 *  and for our own team (someone filling it in for the client). */
export function companyEmailDomain(email: string | null | undefined): string | null {
  const e = (email || "").trim().toLowerCase();
  const host = e.split("@")[1]?.trim();
  if (!host || !host.includes(".")) return null;
  if (isEmailAllowed(e)) return null;
  const d = baseDomain(host);
  return FREE_MAIL.has(d) || FREE_MAIL.has(host) ? null : d;
}

/** The domain of a website they gave us (null for social profiles and the like). */
export function siteDomain(url: string | null | undefined): string | null {
  const s = (url || "").trim().toLowerCase();
  if (!s) return null;
  try {
    const host = new URL(/^https?:\/\//.test(s) ? s : `https://${s}`).hostname;
    if (!host.includes(".")) return null;
    const d = baseDomain(host);
    return NOT_A_SITE.has(d) || NOT_A_SITE.has(host.replace(/^www\./, "")) ? null : d;
  } catch {
    return null;
  }
}
