// The business "Type" — one flat, universal list of seven, the same everywhere
// (Monday "Type" columns on Deals/Prospects/Contacts, the /deal form, and the
// brand profile). Narrowed 2026-11-26 from 52 vertical-specific types; Type is
// no longer cascaded by vertical, so the vertical argument is ignored.

export const TYPES = [
  "Dealer / Broker / Agent",
  "Builder / Developer / Designer",
  "Operator / Service",
  "Brand / Goods",
  "Technology / Platform",
  "Association / Group",
  "Other",
] as const;

export type BrandType = (typeof TYPES)[number];

/** The seven types to pick from (vertical is ignored — kept for call-site compatibility). */
export function typesFor(_vertical?: string | null): string[] {
  return [...TYPES];
}
