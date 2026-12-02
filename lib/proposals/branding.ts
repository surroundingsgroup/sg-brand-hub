// Per-brand theming for proposals. The deal's Brand (Surroundings / Nautical /
// Hive) drives the accent color and wordmark on both the editor preview and the
// client-facing page. Only Surroundings has a logo mark in the repo today; the
// others theme on name + accent until their marks are added under
// public/images/brand.

export type BrandKey = "surroundings" | "nautical" | "hive";

export type BrandTheme = {
  key: BrandKey;
  name: string;         // display name on the proposal
  legalName: string;    // matches the Monday Deals "Brand" option exactly
  accent: string;       // hex accent used across the page
  markLight: string | null; // logo on a dark/accent background
  markDark: string | null;  // logo on a light background
  from: string;         // "Prepared by" line
};

const SURROUNDINGS: BrandTheme = {
  key: "surroundings",
  name: "Surroundings Group",
  legalName: "Surroundings Group",
  accent: "#293B29",
  markLight: "/images/brand/s-mark-white.png",
  markDark: "/images/brand/s-mark-black.png",
  from: "Surroundings Group",
};

const NAUTICAL: BrandTheme = {
  key: "nautical",
  name: "Nautical Network",
  legalName: "Nautical Network",
  accent: "#163A5F",
  markLight: null,
  markDark: null,
  from: "Nautical Network",
};

const HIVE: BrandTheme = {
  key: "hive",
  name: "Hive Digital Marketing",
  legalName: "Hive Digital Marketing",
  accent: "#CE8A1E",
  markLight: null,
  markDark: null,
  from: "Hive Digital Marketing",
};

export const BRAND_THEMES: Record<BrandKey, BrandTheme> = {
  surroundings: SURROUNDINGS,
  nautical: NAUTICAL,
  hive: HIVE,
};

/** Resolve a Monday "Brand" label (or free text) to a theme. Defaults to Surroundings. */
export function brandTheme(brand: string | null | undefined): BrandTheme {
  const b = (brand ?? "").toLowerCase();
  if (b.includes("nautical")) return NAUTICAL;
  if (b.includes("hive")) return HIVE;
  return SURROUNDINGS;
}

/** White or near-black foreground for a given background hex (perceived luminance). */
export function readableOn(hex: string): string {
  const clean = (hex || "").replace("#", "");
  const r = parseInt(clean.slice(0, 2) || "00", 16);
  const g = parseInt(clean.slice(2, 4) || "00", 16);
  const b = parseInt(clean.slice(4, 6) || "00", 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.6 ? "#111111" : "#FFFFFF";
}
