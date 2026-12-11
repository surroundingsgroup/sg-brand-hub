// Per-brand theming for client-facing proposals. These palettes and fonts are
// the real brand systems, pulled from each brand's own website design tokens, so
// a proposal reads like it came from that brand (not the internal hub's chrome).
//   Surroundings Group  cream / ink / Signature Amber, Archivo + DM Sans
//   Nautical Network    ivory / deep navy, Red Hat Display + Inter
//   Hive Digital Mktg   placeholder (no real assets yet) — confirm with Billy
// Sources: ~/Claude/sg-website/app/globals.css, ~/Claude/Nautical Network
// Website/src/app/globals.css.

export type BrandKey = "surroundings" | "nautical" | "hive";

export type BrandTheme = {
  key: BrandKey;
  name: string; // display name on the proposal
  legalName: string; // matches the Monday Deals "Brand" option exactly
  entity: string; // legal contracting entity used in the contract terms

  // Palette
  canvas: string; // page background
  ink: string; // primary text
  muted: string; // secondary text
  line: string; // hairline borders
  accent: string; // signature accent for fills (buttons, hero eyebrow on dark)
  accentText: string; // accent used as TEXT on the canvas (contrast-safe)
  accentBold: string; // vivid, saturated accent as TEXT on canvas — bolder than accentText
  heroBg: string; // hero band background
  heroFg: string; // text on the hero band
  headingColor: string; // section headlines (brand navy / ink)

  // Investment table (matches the brand's own proposal budget table)
  tableHeadBg: string; // header row fill (QTY / PRICE columns)
  tableHeadFg: string; // header row text
  tableTotalBg: string; // TOTAL row fill
  discountText: string; // discount figure color

  // Type
  headingFont: string; // CSS font-family for headlines
  bodyFont: string; // CSS font-family for body
  headingUppercase: boolean;
  fontsHref: string | null; // Google Fonts stylesheet to load on the client page

  // Assets
  markLight: string | null; // logo on a dark background
  markDark: string | null; // logo on a light background
  from: string; // "Prepared by" line
};

const SURROUNDINGS: BrandTheme = {
  key: "surroundings",
  name: "Surroundings Group",
  legalName: "Surroundings Group",
  entity: "Surroundings Group LLC",
  canvas: "#f7f4f0",
  ink: "#0f0f0f",
  muted: "#6d6760",
  line: "#e5e1da",
  accent: "#ffbd83", // Signature Amber (on dark)
  accentText: "#6e4d12", // deep amber (amber text on cream, ~7:1)
  accentBold: "#b5600c", // vivid burnt amber — saturated, still readable on cream (~5:1)
  heroBg: "#0f0f0f",
  heroFg: "#f7f4f0",
  headingColor: "#0f0f0f",
  tableHeadBg: "#0f0f0f",
  tableHeadFg: "#f7f4f0",
  tableTotalBg: "#3a3530", // warm charcoal
  discountText: "#9a4a2a",
  headingFont: '"Archivo", ui-sans-serif, system-ui, sans-serif',
  bodyFont: '"DM Sans", ui-sans-serif, system-ui, sans-serif',
  headingUppercase: true,
  fontsHref: "https://fonts.googleapis.com/css2?family=Archivo:wght@500;600;700;800&family=DM+Sans:opsz,wght@9..40,400;9..40,500;9..40,600&display=swap",
  markLight: "/images/brand/s-mark-white.png",
  markDark: "/images/brand/s-mark-black.png",
  from: "Surroundings Group",
};

const NAUTICAL: BrandTheme = {
  key: "nautical",
  name: "Nautical Network",
  legalName: "Nautical Network",
  entity: "Surroundings Group LLC, doing business as Nautical Network",
  canvas: "#f8f6f2",
  ink: "#242b33", // neutral dark for body (headings carry the navy)
  muted: "#5b6478",
  line: "#e2ddd4",
  accent: "#183e51", // brand teal-navy (from Nautical Network proposal collateral)
  accentText: "#183e51",
  accentBold: "#183e51", // navy already reads boldly on cream
  heroBg: "#183e51",
  heroFg: "#f8f6f2",
  headingColor: "#183e51",
  tableHeadBg: "#183e51",
  tableHeadFg: "#ffffff",
  tableTotalBg: "#4a4b4f", // charcoal
  discountText: "#b5452f",
  headingFont: '"Red Hat Display", ui-sans-serif, system-ui, sans-serif',
  bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
  headingUppercase: true,
  fontsHref: "https://fonts.googleapis.com/css2?family=Red+Hat+Display:wght@500;600;700;800;900&family=Inter:wght@400;500;600&display=swap",
  markLight: null,
  markDark: null,
  from: "Nautical Network",
};

// Placeholder until Hive's real brand assets are provided.
const HIVE: BrandTheme = {
  key: "hive",
  name: "Hive Digital Marketing",
  legalName: "Hive Digital Marketing",
  entity: "Surroundings Group LLC",
  canvas: "#faf9f6",
  ink: "#1a1a1a",
  muted: "#666666",
  line: "#e6e4df",
  accent: "#ce8a1e", // honey gold (placeholder)
  accentText: "#8a5a0f",
  accentBold: "#a8670f", // vivid honey gold
  heroBg: "#1a1a1a",
  heroFg: "#faf9f6",
  headingColor: "#1a1a1a",
  tableHeadBg: "#1a1a1a",
  tableHeadFg: "#faf9f6",
  tableTotalBg: "#2a2a2a",
  discountText: "#9a4a2a",
  headingFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
  bodyFont: '"Inter", ui-sans-serif, system-ui, sans-serif',
  headingUppercase: false,
  fontsHref: "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap",
  markLight: null,
  markDark: null,
  from: "Hive Digital Marketing",
};

export const BRAND_THEMES: Record<BrandKey, BrandTheme> = {
  surroundings: SURROUNDINGS,
  nautical: NAUTICAL,
  hive: HIVE,
};

// Brands reps can pick today. Hive is withheld until it has real brand assets,
// so no one ships an off-brand Hive proposal.
export const BRAND_PICKER_THEMES: BrandTheme[] = [SURROUNDINGS, NAUTICAL];

/** Resolve a Monday "Brand" label (or free text) to a theme. Nautical maps to its
 *  theme; everything else (including Hive, which is hidden for now) falls back to
 *  Surroundings so a proposal is never rendered with placeholder branding. */
export function brandTheme(brand: string | null | undefined): BrandTheme {
  const b = (brand ?? "").toLowerCase();
  if (b.includes("nautical")) return NAUTICAL;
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
