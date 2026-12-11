import { createHash } from "crypto";
import type { ProposalContent } from "./types";

// A stable fingerprint of the parts of a proposal a client agrees to: the
// narrative, the priced line items, and the discount. Computed at send and
// re-checked at acceptance so an accepted proposal provably matches what went
// out. Key order is fixed (not JSON.stringify of the whole object) so the hash
// is independent of property insertion order.
export function hashProposalContent(content: ProposalContent, discount: number): string {
  const canonSection = (s: { title?: string; body?: string }) => ({
    title: (s.title ?? "").trim(),
    body: (s.body ?? "").trim(),
  });
  const canonItem = (li: ProposalContent["lineItems"][number]) => ({
    label: (li.label ?? "").trim(),
    description: (li.description ?? "").trim(),
    qty: Number(li.qty) || 0,
    unitPrice: Number(li.unitPrice) || 0,
    recurring: !!li.recurring,
    cadence: (li.cadence ?? "").trim(),
    selectable: !!li.selectable,
    selected: li.selectable ? li.selected !== false : false,
    group: (li.group ?? "").trim(),
  });
  const canonical = {
    intro: (content.intro ?? "").trim(),
    sections: (content.sections ?? []).map(canonSection),
    lineItems: (content.lineItems ?? []).map(canonItem),
    terms: (content.terms ?? "").trim(),
    discount: Number(discount) || 0,
    // Only when set, so proposals without a start date hash exactly as before.
    ...(content.startDate ? { startDate: content.startDate } : {}),
    // Only when tabbed, so flat proposals hash exactly as before. A tabbed
    // proposal's scope/items live here instead of the (empty) top-level arrays.
    ...(content.tabs && content.tabs.length
      ? {
          tabs: content.tabs.map((t) => ({
            label: (t.label ?? "").trim(),
            sections: (t.sections ?? []).map(canonSection),
            lineItems: (t.lineItems ?? []).map(canonItem),
            // Only when explicitly set, so a tabbed proposal that leaves the kind
            // inferred hashes the same whether or not this key is present.
            ...(t.termsKind ? { termsKind: t.termsKind } : {}),
          })),
        }
      : {}),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
