// Shared types for the native proposal tool. A proposal is a client-facing
// document built FROM a deal on the Monday Deals board; the deal id is the tie
// back and Monday stays the source of truth for client / services / value.

export type ProposalStatus = "draft" | "sent" | "viewed" | "accepted" | "declined";

export const PROPOSAL_STATUSES: ProposalStatus[] = ["draft", "sent", "viewed", "accepted", "declined"];

// A single priced line item. `recurring` marks retainer / monthly items so the
// client page can split one-time from recurring investment.
//
// Optional / selectable items let the client choose a package on the share page
// (e.g. individual projects vs. a bundle). `selectable` items show a checkbox;
// `selected` is the default checked state; `group` buckets them under a heading.
export type ProposalLineItem = {
  id: string;
  label: string;
  description?: string;
  qty: number;
  unitPrice: number;
  recurring: boolean;
  cadence?: string; // e.g. "per month" when recurring
  selectable?: boolean; // client can include/exclude this item
  selected?: boolean; // default checked state (defaults to true)
  group?: string; // optional group label (e.g. "Individual Projects")
};

// A narrative block on the proposal (Overview, Scope of Work, ...).
export type ProposalSection = {
  id: string;
  title: string;
  body: string;
};

export type ProposalContent = {
  intro?: string;
  sections: ProposalSection[];
  lineItems: ProposalLineItem[];
  terms?: string;
  notes?: string;
  // Protected-terms metadata (the `terms` text itself is what's shown/frozen):
  //   termsKind    "retainer" | "one_time" | "change_order" — which SOW was built
  //   termsVariant retainer term variant ("standard" | "six_sixty" | "six_thirty")
  //   termsCustom  true once a rep free-text-edits the terms away from the preset
  // These describe `terms`; they are not part of the content hash.
  termsKind?: string;
  termsVariant?: string;
  termsCustom?: boolean;
  // Retainer header fields that feed the composed terms (not part of the content
  // hash; they describe `terms`). clientAddress fills the "located at ..." clause;
  // nauticalBrandNote toggles the "delivered under the Nautical Network brand"
  // sentence (defaults on for Nautical proposals).
  clientAddress?: string;
  nauticalBrandNote?: boolean;
  // Retainer start date (YYYY-MM-DD). Written into the term clause as the
  // Effective Date and shown as the service term on the proposal.
  startDate?: string;
  // The client's chosen set of selectable line-item ids, recorded at acceptance.
  // Not part of the content hash (it is a choice, not the offered content).
  acceptedSelection?: string[];
  // Optional "offer valid through" date (YYYY-MM-DD). Shown on the client page
  // and the PDF; past it, the client page blocks acceptance and the accept
  // action refuses. Kept OUT of the content hash so a rep can extend the
  // deadline without having to re-send (it is not part of the offered scope).
  validUntil?: string;
};

export type ProposalTemplate = {
  id: string;
  name: string;
  deal_type: string | null;
  brand: string | null;
  description: string | null;
  content: ProposalContent;
  is_active: boolean;
  sort: number;
};

export type Proposal = {
  id: string;
  deal_id: string;
  template_id: string | null;
  client_brand_id: string | null;

  title: string;
  brand: string | null;
  accent_color: string | null;

  client_name: string | null;
  client_contact_name: string | null;
  client_contact_email: string | null;

  // An optional second contact — an additional person the proposal email is sent
  // to alongside the primary contact (e.g. two decision-makers on the client
  // side). Receives the email only; it does not sign. The signer (below) still
  // drives the accept page.
  secondary_contact_name: string | null;
  secondary_contact_email: string | null;

  // Signer, when the point of contact is not the one who signs. Optional; the
  // accept page pre-fills with the signer (falling back to the contact), and the
  // actual typed signature is still recorded in accepted_by_name / signature_name.
  signer_name: string | null;
  signer_email: string | null;

  status: ProposalStatus;
  content: ProposalContent;

  currency: string;
  subtotal: number;
  discount: number;
  total: number;
  recurring_total: number;

  share_token: string;
  content_hash: string | null;

  sent_at: string | null;
  first_viewed_at: string | null;
  last_viewed_at: string | null;
  view_count: number;

  accepted_at: string | null;
  accepted_by_name: string | null;
  accepted_by_email: string | null;
  signature_name: string | null;
  declined_at: string | null;
  decline_reason: string | null;

  countersigned_at: string | null;
  countersigned_by_name: string | null;
  countersign_signature: string | null;

  created_by: string | null;
  sent_by: string | null; // the rep who sent it (may differ from the creator)
  created_at: string;
  updated_at: string;
};

// Lean shape for list views.
export type ProposalListItem = {
  id: string;
  deal_id: string;
  title: string;
  brand: string | null;
  client_name: string | null;
  status: ProposalStatus;
  total: number;
  recurring_total: number;
  currency: string;
  view_count: number;
  sent_at: string | null;
  last_viewed_at: string | null;
  accepted_at: string | null;
  updated_at: string;
};

// A proposal as surfaced on the client profile's Agreement tile: enough to show
// its state and link straight to the client-facing share page (the agreement).
export type ProposalAgreement = {
  id: string;
  title: string;
  status: ProposalStatus;
  shareToken: string;
  total: number;
  recurringTotal: number;
  currency: string;
  sentAt: string | null;
  acceptedAt: string | null;
  countersignedAt: string | null;
  updatedAt: string;
};

// Aggregated per-section engagement for the internal tracking view.
export type SectionEngagement = {
  sectionId: string;
  title: string;
  seconds: number;
  samples: number;
};

// A "deliverables" section — the Scope of Services / What's Included list. Its
// body is a deterministic bulleted deliverables list (not AI prose), so the AI
// draft skips it and it reads the same way across proposals. Matched by id
// ("scope" / "deliverables") or a scope/deliverables-type title.
export function isDeliverablesSection(s: { id?: string; title?: string | null }): boolean {
  if (s.id === "scope" || s.id === "deliverables") return true;
  return /deliver|includ|\bscope\b|what'?s? (you get|included)/i.test(s.title ?? "");
}

// Normalize whatever JSON is stored in `content` into a safe ProposalContent.
export function normalizeContent(raw: unknown): ProposalContent {
  const c = (raw ?? {}) as Partial<ProposalContent>;
  return {
    intro: typeof c.intro === "string" ? c.intro : "",
    sections: Array.isArray(c.sections)
      ? c.sections.map((s, i) => ({
          id: (s && typeof s.id === "string" && s.id) || `s${i}`,
          title: (s && typeof s.title === "string" && s.title) || "Section",
          body: (s && typeof s.body === "string" && s.body) || "",
        }))
      : [],
    lineItems: Array.isArray(c.lineItems)
      ? c.lineItems.map((li, i) => ({
          id: (li && typeof li.id === "string" && li.id) || `li${i}`,
          label: (li && typeof li.label === "string" && li.label) || "",
          description: li && typeof li.description === "string" ? li.description : "",
          qty: li && Number.isFinite(Number(li.qty)) ? Number(li.qty) : 1,
          unitPrice: li && Number.isFinite(Number(li.unitPrice)) ? Number(li.unitPrice) : 0,
          recurring: !!(li && li.recurring),
          cadence: li && typeof li.cadence === "string" ? li.cadence : undefined,
          selectable: !!(li && li.selectable),
          selected: li && li.selectable ? li.selected !== false : undefined,
          group: li && typeof li.group === "string" && li.group.trim() ? li.group.trim() : undefined,
        }))
      : [],
    terms: typeof c.terms === "string" ? c.terms : "",
    notes: typeof c.notes === "string" ? c.notes : "",
    termsKind: typeof c.termsKind === "string" ? c.termsKind : undefined,
    termsVariant: typeof c.termsVariant === "string" ? c.termsVariant : undefined,
    termsCustom: c.termsCustom === true ? true : undefined,
    clientAddress: typeof c.clientAddress === "string" ? c.clientAddress : undefined,
    nauticalBrandNote: c.nauticalBrandNote === true ? true : undefined,
    startDate: typeof c.startDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.startDate) ? c.startDate : undefined,
    acceptedSelection: Array.isArray(c.acceptedSelection)
      ? c.acceptedSelection.filter((x): x is string => typeof x === "string")
      : undefined,
    validUntil: typeof c.validUntil === "string" && /^\d{4}-\d{2}-\d{2}$/.test(c.validUntil) ? c.validUntil : undefined,
  };
}
