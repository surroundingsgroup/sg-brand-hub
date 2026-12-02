import type { ProposalContent, ProposalLineItem } from "./types";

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

/** Compute one-time vs recurring totals from a proposal's line items. */
export function computeTotals(content: ProposalContent, discount = 0): ProposalTotals {
  let subtotal = 0;
  let recurring = 0;
  for (const li of content.lineItems ?? []) {
    if (li.recurring) recurring += lineTotal(li);
    else subtotal += lineTotal(li);
  }
  const d = Number(discount) || 0;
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
