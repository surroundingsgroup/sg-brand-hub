import { createHash } from "crypto";
import type { ProposalContent } from "./types";

// A stable fingerprint of the parts of a proposal a client agrees to: the
// narrative, the priced line items, and the discount. Computed at send and
// re-checked at acceptance so an accepted proposal provably matches what went
// out. Key order is fixed (not JSON.stringify of the whole object) so the hash
// is independent of property insertion order.
export function hashProposalContent(content: ProposalContent, discount: number): string {
  const canonical = {
    intro: (content.intro ?? "").trim(),
    sections: (content.sections ?? []).map((s) => ({
      title: (s.title ?? "").trim(),
      body: (s.body ?? "").trim(),
    })),
    lineItems: (content.lineItems ?? []).map((li) => ({
      label: (li.label ?? "").trim(),
      description: (li.description ?? "").trim(),
      qty: Number(li.qty) || 0,
      unitPrice: Number(li.unitPrice) || 0,
      recurring: !!li.recurring,
      cadence: (li.cadence ?? "").trim(),
      selectable: !!li.selectable,
      selected: li.selectable ? li.selected !== false : false,
      group: (li.group ?? "").trim(),
    })),
    terms: (content.terms ?? "").trim(),
    discount: Number(discount) || 0,
    // Only when set, so proposals without a start date hash exactly as before.
    ...(content.startDate ? { startDate: content.startDate } : {}),
  };
  return createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
}
