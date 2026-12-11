import { allLineItems, type ProposalContent, type ProposalLineItem } from "./types";

export type ProposalTotals = {
  subtotal: number;      // one-time line items only
  recurring: number;     // recurring line items (per their cadence) summed
  discount: number;
  total: number;         // one-time subtotal minus discount
};

function lineTotal(li: ProposalLineItem): number {
  const n = (Number(li.qty) || 0) * (Number(li.unitPrice) || 0);
  return Number.isFinite(n) ? n : 0;
}

/** Whether a line item counts toward the total. Non-selectable items always do;
 *  a selectable item counts when it is in `selected` (or, with no selection
 *  given, when its default `selected` flag is on). */
export function isIncluded(li: ProposalLineItem, selected: Set<string> | null): boolean {
  if (!li.selectable) return true;
  return selected ? selected.has(li.id) : li.selected !== false;
}

/** The default set of checked selectable item ids (what the rep pre-selected). */
export function defaultSelection(content: ProposalContent): Set<string> {
  return new Set(allLineItems(content).filter((li) => li.selectable && li.selected !== false).map((li) => li.id));
}

/** Compute one-time vs recurring totals. When `selected` is given, only items in
 *  that set (plus every non-selectable item) count; otherwise the items' own
 *  default `selected` flags decide. */
export function computeTotals(content: ProposalContent, discount = 0, selected: Set<string> | null = null): ProposalTotals {
  let subtotal = 0;
  let recurring = 0;
  for (const li of allLineItems(content)) {
    if (!isIncluded(li, selected)) continue;
    if (li.recurring) recurring += lineTotal(li);
    else subtotal += lineTotal(li);
  }
  // Clamp to [0, subtotal]: a negative discount would otherwise inflate the total
  // above the subtotal while the discount row stays hidden by the `> 0` gate.
  const d = Math.min(Math.max(0, Number(discount) || 0), subtotal);
  return {
    subtotal,
    recurring,
    discount: d,
    total: Math.max(0, subtotal - d),
  };
}

/** Format money for display. Whole dollars unless cents are present. */
export function money(n: number, currency = "USD"): string {
  const hasCents = Math.round(n * 100) % 100 !== 0;
  try {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency,
      minimumFractionDigits: hasCents ? 2 : 0,
      maximumFractionDigits: hasCents ? 2 : 0,
    }).format(n || 0);
  } catch {
    return `$${Math.round(n || 0).toLocaleString()}`;
  }
}
