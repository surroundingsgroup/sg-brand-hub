// Shared color system for pipeline stages. A cool → warm progression that
// reads as "heating up toward the close": Discovery (indigo) → Capabilities
// (teal) → Proposal (amber) → Negotiation (orange), plus Won (emerald) / Lost
// (rose) and a few others. Used by the sales card's stage bars AND the kanban
// board so a given stage is the same color everywhere. Matched by keyword, so
// label variants ("Discovery Set" vs "Discovery") all resolve to one color.

export type StageHue = { key: string; h: number; s: number; l: number };

// Olive → sage monochrome scale (the dopely "Garden" palette): deep olive for
// the earliest stages brightening to sage mist toward the close. One calm,
// earthy family that sits with the Warm Taupe accent instead of a rainbow.
//   Olive Black #1F261A · Deep Olive #4A543D · Muted Sage #8B9678
//   Sage Mist #D7DEC8 · Garden White #F5F7EF
const STAGE_MAP: { match: RegExp; color: StageHue }[] = [
  { match: /discov/i, color: { key: "discovery", h: 88, s: 16, l: 44 } }, // deep olive
  { match: /capab/i, color: { key: "capabilities", h: 84, s: 14, l: 55 } }, // muted sage
  { match: /propos/i, color: { key: "proposal", h: 81, s: 17, l: 66 } }, // light sage
  { match: /negoti/i, color: { key: "negotiation", h: 79, s: 23, l: 77 } }, // sage mist (hottest)
  { match: /won/i, color: { key: "won", h: 100, s: 24, l: 44 } }, // deep green-olive (distinct)
  { match: /lost/i, color: { key: "lost", h: 80, s: 5, l: 47 } }, // neutral gray
  { match: /nurtur/i, color: { key: "nurture", h: 82, s: 10, l: 70 } }, // pale sage
  { match: /intake|prospect/i, color: { key: "intake", h: 82, s: 8, l: 62 } }, // sage-gray
];

const FALLBACK: StageHue = { key: "other", h: 82, s: 8, l: 60 }; // sage-gray

export function stageColor(stage: string): StageHue {
  return STAGE_MAP.find((m) => m.match.test(stage))?.color ?? FALLBACK;
}

/** `hsl(...)` string for a stage, optionally with an alpha (0–1). */
export function stageHsl(stage: string, alpha?: number): string {
  const c = stageColor(stage);
  return alpha == null ? `hsl(${c.h} ${c.s}% ${c.l}%)` : `hsl(${c.h} ${c.s}% ${c.l}% / ${alpha})`;
}

/** The raw `h s% l%` triplet (for composing custom hsl with extra alpha math). */
export function stageHslParts(stage: string): string {
  const c = stageColor(stage);
  return `${c.h} ${c.s}% ${c.l}%`;
}
