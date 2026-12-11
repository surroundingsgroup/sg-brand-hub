// Data access for the proposal tool. Internal reads/writes use the caller's
// (RLS-authenticated) server client; the public share / tracking / accept paths
// use the service-role admin client, since the share token is the auth there.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { fetchDealDetail } from "@/lib/monday/pipeline-board";
import { fetchContactDetail } from "@/lib/monday/contacts";
import { aiProposalTitle, aiDraftProposal } from "./draft";
import { brandTheme } from "./branding";
import { computeTotals, defaultSelection } from "./totals";
import { hashProposalContent } from "./content-hash";
import { statementOfWork, contractKind, DEAL_VALUE_MONTHS } from "./contract-terms";
import {
  allLineItems,
  isDeliverablesSection,
  normalizeContent,
  type Proposal,
  type ProposalAgreement,
  type ProposalContent,
  type ProposalListItem,
  type ProposalSection,
  type ProposalStatus,
  type ProposalTemplate,
  type SectionEngagement,
} from "./types";

type Db = SupabaseClient;

// Deliverables per Deals-board service: a bold group heading + concrete bullets.
// This is the scope-as-deliverables format the real decks use. Rendered as the
// Scope section body so scope reads the same across proposals instead of as AI
// prose. Keep aligned with the Deals board's service options.
const SERVICE_DELIVERABLES: Record<string, { heading: string; items: string[] }> = {
  Content: {
    heading: "Content Production",
    items: ["Monthly photo and video shoots", "Professional editing and color", "A growing library of on-brand assets"],
  },
  "Social Media": {
    heading: "Social Media Management",
    items: ["Channel strategy and a monthly content calendar", "Posting and scheduling across your channels", "Community management and engagement", "Monthly performance reporting"],
  },
  Website: {
    heading: "Website",
    items: ["Design and build", "Ongoing updates and maintenance"],
  },
  "Brand Strategy": {
    heading: "Brand Strategy",
    items: ["Positioning and messaging", "Visual direction and brand guidelines"],
  },
  Distribution: {
    heading: "Distribution",
    items: ["Amplification across the right channels and partners"],
  },
  Events: {
    heading: "Event Coverage",
    items: ["On-site coverage and production", "Edited recap assets"],
  },
  "Paid Ads": {
    heading: "Paid Media",
    items: ["Campaign strategy and creative", "Management across Meta and Google", "Performance reporting"],
  },
  "Travel Quote": {
    heading: "Travel and Experiences",
    items: ["Planning, booking, and quoting"],
  },
  Influencer: {
    heading: "Influencer Partnerships",
    items: ["Sourcing and vetting creators", "Briefing and coordination", "Partnership management"],
  },
};

// The section id used for an injected "What's Included" list (only when the
// template has no scope section of its own). The AI draft skips deliverables
// sections so the bullet list stands.
export const DELIVERABLES_SECTION_ID = "deliverables";

/** A grouped, bulleted deliverables list from the deal's services, in the
 *  editor's bullet syntax (a bold group heading per service, then "- " bullets).
 *  Empty string when there are no services. */
function deliverableBullets(services: string[]): string {
  const groups = services.map((s) => SERVICE_DELIVERABLES[s] ?? { heading: s, items: [`${s} services`] });
  return groups.map((g) => [g.heading, ...g.items.map((it) => `- ${it}`)].join("\n")).join("\n\n");
}

/** Seed the template's Scope section body with the services' deliverables, so
 *  scope reads as a consistent bulleted list instead of AI prose. No-op when the
 *  deal lists no services or the template has no scope section. Mutates content. */
function seedScopeDeliverables(content: ProposalContent, services: string[]): void {
  if (!services.length) return;
  const scope = content.sections.find((s) => isDeliverablesSection(s));
  if (scope) scope.body = deliverableBullets(services);
}

/** A standalone "What's Included" deliverables section — used only when the
 *  template has no scope section of its own (so we never duplicate one). Returns
 *  null when there are no services or a scope section already exists. */
function deliverablesSection(services: string[], existing: ProposalSection[]): ProposalSection | null {
  if (!services.length) return null;
  if (existing.some((s) => isDeliverablesSection(s))) return null;
  return { id: DELIVERABLES_SECTION_ID, title: "What's Included", body: deliverableBullets(services) };
}

const PROPOSAL_COLS =
  "id, deal_id, template_id, client_brand_id, title, brand, accent_color, client_name, client_contact_name, client_contact_email, secondary_contact_name, secondary_contact_email, signer_name, signer_email, status, content, currency, subtotal, discount, total, recurring_total, share_token, content_hash, sent_at, first_viewed_at, last_viewed_at, view_count, accepted_at, accepted_by_name, accepted_by_email, signature_name, declined_at, decline_reason, countersigned_at, countersigned_by_name, countersign_signature, created_by, sent_by, created_at, updated_at";

const LIST_COLS =
  "id, deal_id, title, brand, client_name, status, total, recurring_total, currency, view_count, sent_at, last_viewed_at, accepted_at, updated_at";

function rowToProposal(r: any): Proposal {
  return {
    id: r.id,
    deal_id: r.deal_id,
    template_id: r.template_id ?? null,
    client_brand_id: r.client_brand_id ?? null,
    title: r.title,
    brand: r.brand ?? null,
    accent_color: r.accent_color ?? null,
    client_name: r.client_name ?? null,
    client_contact_name: r.client_contact_name ?? null,
    client_contact_email: r.client_contact_email ?? null,
    secondary_contact_name: r.secondary_contact_name ?? null,
    secondary_contact_email: r.secondary_contact_email ?? null,
    signer_name: r.signer_name ?? null,
    signer_email: r.signer_email ?? null,
    status: r.status as ProposalStatus,
    content: normalizeContent(r.content),
    currency: r.currency ?? "USD",
    subtotal: Number(r.subtotal) || 0,
    discount: Number(r.discount) || 0,
    total: Number(r.total) || 0,
    recurring_total: Number(r.recurring_total) || 0,
    share_token: r.share_token,
    content_hash: r.content_hash ?? null,
    sent_at: r.sent_at ?? null,
    first_viewed_at: r.first_viewed_at ?? null,
    last_viewed_at: r.last_viewed_at ?? null,
    view_count: Number(r.view_count) || 0,
    accepted_at: r.accepted_at ?? null,
    accepted_by_name: r.accepted_by_name ?? null,
    accepted_by_email: r.accepted_by_email ?? null,
    signature_name: r.signature_name ?? null,
    declined_at: r.declined_at ?? null,
    decline_reason: r.decline_reason ?? null,
    countersigned_at: r.countersigned_at ?? null,
    countersigned_by_name: r.countersigned_by_name ?? null,
    countersign_signature: r.countersign_signature ?? null,
    created_by: r.created_by ?? null,
    sent_by: r.sent_by ?? null,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function rowToListItem(r: any): ProposalListItem {
  return {
    id: r.id,
    deal_id: r.deal_id,
    title: r.title,
    brand: r.brand ?? null,
    client_name: r.client_name ?? null,
    status: r.status as ProposalStatus,
    total: Number(r.total) || 0,
    recurring_total: Number(r.recurring_total) || 0,
    currency: r.currency ?? "USD",
    view_count: Number(r.view_count) || 0,
    sent_at: r.sent_at ?? null,
    last_viewed_at: r.last_viewed_at ?? null,
    accepted_at: r.accepted_at ?? null,
    updated_at: r.updated_at,
  };
}

function rowToTemplate(r: any): ProposalTemplate {
  return {
    id: r.id,
    name: r.name,
    deal_type: r.deal_type ?? null,
    brand: r.brand ?? null,
    description: r.description ?? null,
    content: normalizeContent(r.content),
    is_active: !!r.is_active,
    sort: Number(r.sort) || 0,
  };
}

// ── Templates ─────────────────────────────────────────────────────────────────

export async function listTemplates(opts: { activeOnly?: boolean } = {}): Promise<ProposalTemplate[]> {
  const db = createSupabaseServerClient();
  let q = db.from("proposal_templates").select("*").order("sort", { ascending: true });
  if (opts.activeOnly) q = q.eq("is_active", true);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  return (data ?? []).map(rowToTemplate);
}

export async function getTemplate(id: string, db: Db = createSupabaseServerClient()): Promise<ProposalTemplate | null> {
  const { data, error } = await db.from("proposal_templates").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToTemplate(data) : null;
}

export async function saveTemplate(
  input: { id?: string; name: string; deal_type?: string | null; brand?: string | null; description?: string | null; content: ProposalContent; is_active?: boolean; sort?: number },
  createdBy: string | null
): Promise<ProposalTemplate> {
  const db = createSupabaseServerClient();
  const row = {
    name: input.name,
    deal_type: input.deal_type ?? null,
    brand: input.brand ?? null,
    description: input.description ?? null,
    content: input.content,
    is_active: input.is_active ?? true,
    sort: input.sort ?? 0,
  };
  if (input.id) {
    const { data, error } = await db.from("proposal_templates").update(row).eq("id", input.id).select("*").single();
    if (error) throw new Error(error.message);
    return rowToTemplate(data);
  }
  const { data, error } = await db
    .from("proposal_templates")
    .insert({ ...row, created_by: createdBy })
    .select("*")
    .single();
  if (error) throw new Error(error.message);
  return rowToTemplate(data);
}

// Pick a sensible default template for a deal type (falls back to the first active one).
async function defaultTemplateForDealType(dealType: string, db: Db): Promise<ProposalTemplate | null> {
  const { data } = await db.from("proposal_templates").select("*").eq("is_active", true).order("sort", { ascending: true });
  const all = (data ?? []).map(rowToTemplate);
  if (all.length === 0) return null;
  const match = all.find((t) => (t.deal_type ?? "").toLowerCase() === dealType.toLowerCase());
  return match ?? all[0];
}

// ── Proposals (internal) ──────────────────────────────────────────────────────

export async function listProposals(): Promise<ProposalListItem[]> {
  const db = createSupabaseServerClient();
  const { data, error } = await db.from("proposals").select(LIST_COLS).order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map(rowToListItem);
}

export async function listProposalsForDeal(dealId: string): Promise<ProposalListItem[]> {
  const db = createSupabaseServerClient();
  const { data, error } = await db
    .from("proposals")
    .select(LIST_COLS)
    .eq("deal_id", dealId)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map(rowToListItem);
}

// Proposals for a deal, lean + with the share token, for the client profile's
// Agreement tile. Newest first; the caller surfaces the signed one.
export async function listDealAgreements(dealId: string): Promise<ProposalAgreement[]> {
  const db = createSupabaseServerClient();
  const { data, error } = await db
    .from("proposals")
    .select("id, title, status, share_token, total, recurring_total, currency, sent_at, accepted_at, countersigned_at, updated_at")
    .eq("deal_id", dealId)
    .order("updated_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []).map((r: any) => ({
    id: r.id,
    title: r.title,
    status: r.status as ProposalStatus,
    shareToken: r.share_token,
    total: Number(r.total) || 0,
    recurringTotal: Number(r.recurring_total) || 0,
    currency: r.currency ?? "USD",
    sentAt: r.sent_at ?? null,
    acceptedAt: r.accepted_at ?? null,
    countersignedAt: r.countersigned_at ?? null,
    updatedAt: r.updated_at,
  }));
}

export async function getProposal(id: string): Promise<Proposal | null> {
  const db = createSupabaseServerClient();
  const { data, error } = await db.from("proposals").select(PROPOSAL_COLS).eq("id", id).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToProposal(data) : null;
}

/** Build a new proposal from a Monday deal. Pulls client / services / value off
 *  the deal and seeds content from a template. */
export async function createProposalFromDeal(
  dealId: string,
  opts: { templateId?: string | null; brand?: string | null; brief?: string | null; createdBy: string | null }
): Promise<Proposal> {
  const db = createSupabaseServerClient();
  const deal = await fetchDealDetail(dealId);
  if (!deal) throw new Error("Deal not found on the Deals board.");

  const template = opts.templateId
    ? await getTemplate(opts.templateId, db)
    : await defaultTemplateForDealType(deal.dealType || "", db);

  const clientName = deal.property || deal.company || deal.name;
  // The rep can pick the brand when creating; otherwise it comes from the deal.
  const effectiveBrand = opts.brand || deal.brand;
  const theme = brandTheme(effectiveBrand);
  // Retainer vs one-time follows the chosen template, falling back to the deal.
  // One classifier drives BOTH the seeded line item and the contract clauses, so
  // they can never disagree (the old split regexes let "renewal"/"mix" diverge).
  const dealType = template?.deal_type || deal.dealType || "";
  const kind = contractKind({ dealType, templateName: template?.name });
  const isRetainer = kind === "retainer";

  let content: ProposalContent = template
    ? JSON.parse(JSON.stringify(template.content))
    : { intro: "", sections: [], lineItems: [], terms: "" };

  // Seed a single line item from the deal's value + services so totals are live
  // immediately. The rep (or the AI draft) refines this.
  if (!content.lineItems || content.lineItems.length === 0) {
    const label = deal.service.length ? deal.service.join(", ") : isRetainer ? "Monthly retainer" : "Project";
    // The deal value is the ANNUAL contract value. A retainer line item is priced
    // per month, so seed the monthly figure (annual / 12) — not the full year's
    // value as the monthly price. A one-time project seeds the value as-is.
    const dealValue = deal.value || 0;
    const unitPrice = isRetainer ? Math.round((dealValue / DEAL_VALUE_MONTHS) * 100) / 100 : dealValue;
    content.lineItems = [
      {
        id: "li0",
        label,
        description: "",
        qty: 1,
        unitPrice,
        recurring: isRetainer,
        cadence: isRetainer ? "per month" : undefined,
      },
    ];
  }

  // Personalize the template: fill {{client}} and {{brand}} tokens in the intro,
  // section bodies, and terms so a new proposal reads for this client and brand.
  const fill = (s: string | undefined) => (s ?? "").replaceAll("{{client}}", clientName).replaceAll("{{brand}}", theme.name).replaceAll("{{entity}}", theme.entity);
  content.intro = fill(content.intro);
  content.sections = content.sections.map((sec) => ({ ...sec, body: fill(sec.body) }));
  // Protected terms always come from the canonical contract module (the real
  // Statement of Work), not the template's placeholder. For retainers, the
  // "delivered under the Nautical Network brand" sentence defaults on for Nautical
  // proposals; the client address starts blank for the rep to fill.
  const nauticalBrandNote = theme.key === "nautical";
  content.clientAddress = "";
  content.nauticalBrandNote = nauticalBrandNote;
  content.terms = fill(statementOfWork(kind, { retainerVariant: "standard", nauticalBrandNote, clientAddress: "" }));
  content.termsKind = kind;
  content.termsVariant = "standard";
  content.termsCustom = false;

  // Scope reads as consistent bulleted deliverables (not AI prose): seed the
  // template's Scope section from the deal's services. The AI draft skips scope
  // sections, so these bullets stand.
  seedScopeDeliverables(content, deal.service);

  const totals = computeTotals(content, 0);

  // Pull the point-of-contact from the deal's linked Contacts record so the rep
  // doesn't retype what Monday already knows. Best-effort: a missing or
  // unreadable contact just leaves the fields blank for the rep to fill in.
  let contactName = (deal.primaryContactName ?? "").trim();
  let contactEmail = "";
  if (deal.primaryContactId) {
    try {
      const contact = await fetchContactDetail(deal.primaryContactId);
      if (contact) {
        contactName = (contact.name || contactName).trim();
        contactEmail = (contact.email || "").trim();
      }
    } catch {
      /* contact lookup is best-effort; the proposal is created regardless */
    }
  }

  // AI first pass: draft the section narrative for this client AND name the
  // proposal, so a new proposal opens already written instead of making the rep
  // click "Draft with AI" and start from template boilerplate. Both run in
  // parallel — the draft only rewrites section bodies, so it doesn't change the
  // section titles, line-item labels, or totals the title is built from. Both
  // are best-effort: with no API key or on failure, the filled-in template copy
  // and the deal-based title stand (creation never fails on the AI step).
  //
  // Name follows the house convention ("Client | What it is (Mon YYYY)"); the
  // Deals board already uses "Client | Description", so the deal name is the
  // fallback.
  let title = (deal.name ?? "").trim() || clientName || "Proposal";
  const brief = (opts.brief ?? "").trim();
  const [drafted, named] = await Promise.all([
    // Only draft when there are sections to write (a template-less proposal has none).
    content.sections.length
      ? aiDraftProposal({ ...deal, brand: effectiveBrand || deal.brand }, content, brief)
      : Promise.resolve(null),
    aiProposalTitle({
      client: clientName,
      dealName: (deal.name ?? "").trim(),
      dealType: deal.dealType,
      brand: effectiveBrand || theme.name,
      sections: content.sections.map((s) => s.title),
      lineItems: content.lineItems.map((li) => li.label),
      oneTimeTotal: totals.total,
      recurringTotal: totals.recurring,
      brief,
    }),
  ]);
  if (drafted) content = drafted.content;
  if (named.ok && named.title) title = named.title;

  // Fallback for templates with no Scope section of their own (e.g. Change
  // Order): drop in a "What's Included" deliverables section from the deal's
  // services, right after the opening section. Templates that DO have a Scope
  // section had it seeded above instead, so this no-ops for them.
  const deliverables = deliverablesSection(deal.service, content.sections);
  if (deliverables) {
    content.sections = content.sections.length
      ? [content.sections[0], deliverables, ...content.sections.slice(1)]
      : [deliverables];
  }

  const insertRow = {
    deal_id: dealId,
    template_id: template?.id ?? null,
    title,
    brand: effectiveBrand || theme.legalName,
    accent_color: theme.accent,
    client_name: clientName,
    client_contact_name: contactName || null,
    client_contact_email: contactEmail || null,
    status: "draft" as ProposalStatus,
    content,
    currency: "USD",
    subtotal: totals.subtotal,
    discount: 0,
    total: totals.total,
    recurring_total: totals.recurring,
    created_by: opts.createdBy,
  };

  const { data, error } = await db.from("proposals").insert(insertRow).select(PROPOSAL_COLS).single();
  if (error) throw new Error(error.message);
  return rowToProposal(data);
}

export type ProposalPatch = Partial<{
  title: string;
  brand: string | null;
  accent_color: string | null;
  client_name: string | null;
  client_contact_name: string | null;
  client_contact_email: string | null;
  secondary_contact_name: string | null;
  secondary_contact_email: string | null;
  signer_name: string | null;
  signer_email: string | null;
  content: ProposalContent;
  discount: number;
  status: ProposalStatus;
  template_id: string | null;
}>;

/** Update a proposal. When content or discount changes, totals are recomputed
 *  server-side so the stored subtotal/total can be trusted by list + reporting. */
export async function updateProposal(id: string, patch: ProposalPatch): Promise<Proposal> {
  const db = createSupabaseServerClient();

  const row: Record<string, any> = {};
  for (const k of ["title", "brand", "accent_color", "client_name", "client_contact_name", "client_contact_email", "secondary_contact_name", "secondary_contact_email", "signer_name", "signer_email", "status", "template_id"] as const) {
    if (patch[k] !== undefined) row[k] = patch[k];
  }

  if (patch.content !== undefined || patch.discount !== undefined) {
    const current = patch.content === undefined ? await getProposal(id) : null;
    const content = patch.content ?? current?.content ?? { sections: [], lineItems: [] };
    const discount = patch.discount ?? current?.discount ?? 0;
    const totals = computeTotals(content, discount);
    row.content = content;
    row.discount = totals.discount;
    row.subtotal = totals.subtotal;
    row.total = totals.total;
    row.recurring_total = totals.recurring;
  }

  const { data, error } = await db.from("proposals").update(row).eq("id", id).select(PROPOSAL_COLS).single();
  if (error) throw new Error(error.message);
  return rowToProposal(data);
}

/** Mark a proposal as sent (first time it leaves draft). `sentBy` is the rep who
 *  sent it — recorded once (like sent_at) so the accept/decline notifications can
 *  reach the sender, who may not be the creator. */
export async function markProposalSent(id: string, sentBy?: string | null): Promise<Proposal> {
  const db = createSupabaseServerClient();
  const current = await getProposal(id);
  if (!current) throw new Error("Proposal not found.");
  // Freeze the content at send: store the hash the acceptance will be checked
  // against, so an accepted proposal provably matches what the client saw.
  const row: Record<string, unknown> = {
    status: "sent",
    content_hash: hashProposalContent(current.content, current.discount),
  };
  if (!current.sent_at) row.sent_at = new Date().toISOString();
  const sender = (sentBy ?? "").trim();
  if (sender && !current.sent_by) row.sent_by = sender;
  const { data, error } = await db.from("proposals").update(row).eq("id", id).select(PROPOSAL_COLS).single();
  if (error) throw new Error(error.message);
  return rowToProposal(data);
}

/** Re-open a sent proposal for editing: back to draft, clearing the frozen
 *  hash. It must be re-sent (new hash) before it can be accepted again. */
export async function reviseProposal(id: string): Promise<Proposal> {
  const db = createSupabaseServerClient();
  const { data, error } = await db
    .from("proposals")
    .update({ status: "draft", content_hash: null })
    .eq("id", id)
    .select(PROPOSAL_COLS)
    .single();
  if (error) throw new Error(error.message);
  return rowToProposal(data);
}

/** Agency countersignature. Allowed only after the client has accepted, and
 *  once. Status stays "accepted"; the countersign fields record the SG side. */
export async function countersignProposal(
  id: string,
  name: string,
  signature: string
): Promise<{ ok: true; proposal: Proposal } | { ok: false; error: string }> {
  const db = createSupabaseServerClient();
  const current = await getProposal(id);
  if (!current) return { ok: false, error: "Proposal not found." };
  if (current.status !== "accepted") return { ok: false, error: "A proposal can be countersigned only after the client accepts it." };
  if (current.countersigned_at) return { ok: false, error: "This proposal is already countersigned." };
  const { data, error } = await db
    .from("proposals")
    .update({
      countersigned_at: new Date().toISOString(),
      countersigned_by_name: name,
      countersign_signature: signature,
    })
    .eq("id", id)
    .eq("status", "accepted")
    .is("countersigned_at", null)
    .select(PROPOSAL_COLS)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!data) return { ok: false, error: "This proposal was already countersigned." };
  return { ok: true, proposal: rowToProposal(data) };
}

export async function deleteProposal(id: string): Promise<void> {
  const db = createSupabaseServerClient();
  const { error } = await db.from("proposals").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

// ── Public (admin client — token is the auth) ─────────────────────────────────

export async function getProposalByToken(token: string): Promise<Proposal | null> {
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin.from("proposals").select(PROPOSAL_COLS).eq("share_token", token).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? rowToProposal(data) : null;
}

// The agreement share token for a deal — the executed/accepted proposal if there
// is one, else the most recent. Uses the admin client so it's safe in no-session
// contexts (the Closed-Won webhook). Returns null (never throws) when there's no
// proposal or the lookup fails, so a handoff email still sends without the link.
export async function agreementShareTokenForDeal(dealId: string): Promise<string | null> {
  try {
    const admin = createSupabaseAdminClient();
    const { data, error } = await admin
      .from("proposals")
      .select("share_token, status, countersigned_at, accepted_at, updated_at")
      .eq("deal_id", dealId)
      .order("updated_at", { ascending: false });
    if (error || !data?.length) return null;
    const rows = data as Array<{ share_token: string; status: string; countersigned_at: string | null; accepted_at: string | null }>;
    const signed = rows.find((r) => r.countersigned_at || r.status === "accepted");
    return (signed ?? rows[0])?.share_token ?? null;
  } catch {
    return null;
  }
}

/** Record a client open. Increments view_count, stamps first/last view, and on
 *  the first view bumps status sent -> viewed. Best-effort: never throws. */
export async function recordProposalView(token: string, meta: { userAgent?: string | null; referrer?: string | null }): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin
    .from("proposals")
    .select("id, status, view_count, first_viewed_at")
    .eq("share_token", token)
    .maybeSingle();
  if (!data) return;
  const now = new Date().toISOString();
  const update: Record<string, unknown> = {
    view_count: (Number(data.view_count) || 0) + 1,
    last_viewed_at: now,
  };
  if (!data.first_viewed_at) update.first_viewed_at = now;
  if (data.status === "sent") update.status = "viewed";
  await admin.from("proposals").update(update).eq("id", data.id);
  await admin.from("proposal_views").insert({
    proposal_id: data.id,
    user_agent: meta.userAgent ?? null,
    referrer: meta.referrer ?? null,
  });
}

/** Append per-section dwell samples flushed from the client page. Only tracked
 *  while the proposal is live (sent/viewed). Best-effort: never throws. */
export async function recordSectionViews(
  token: string,
  entries: Array<{ sectionId: string; title?: string | null; seconds: number }>
): Promise<void> {
  if (!entries.length) return;
  const admin = createSupabaseAdminClient();
  const { data } = await admin.from("proposals").select("id, status").eq("share_token", token).maybeSingle();
  if (!data) return;
  if (data.status !== "sent" && data.status !== "viewed") return;
  const rows = entries
    .filter((e) => e.sectionId && Number(e.seconds) > 0)
    .map((e) => ({
      proposal_id: data.id,
      section_id: e.sectionId,
      section_title: e.title ?? null,
      seconds: Math.round(Number(e.seconds)),
    }));
  if (!rows.length) return;
  await admin.from("proposal_section_views").insert(rows);
}

/** Aggregated per-section engagement (total seconds + sample count) for the
 *  internal tracking view, most-read section first. */
export async function getSectionEngagement(proposalId: string): Promise<SectionEngagement[]> {
  const db = createSupabaseServerClient();
  const { data, error } = await db
    .from("proposal_section_views")
    .select("section_id, section_title, seconds")
    .eq("proposal_id", proposalId);
  if (error) throw new Error(error.message);
  const rows = (data ?? []) as Array<{ section_id: string; section_title: string | null; seconds: number }>;
  const map = new Map<string, SectionEngagement>();
  for (const r of rows) {
    const cur = map.get(r.section_id) ?? { sectionId: r.section_id, title: r.section_title ?? "", seconds: 0, samples: 0 };
    cur.seconds += Number(r.seconds) || 0;
    cur.samples += 1;
    if (!cur.title && r.section_title) cur.title = r.section_title;
    map.set(r.section_id, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.seconds - a.seconds);
}

// ── Nudges (cron) ─────────────────────────────────────────────────────────────
// The two nudge markers (countersign_nudged_at, follow_up_nudged_at) live ONLY
// in these functions, not in PROPOSAL_COLS, so a lagging migration can't break
// any user-facing proposal read — only this internal cron path.

export type NudgeBatch = { countersign: Proposal[]; stale: Proposal[] };

/** Proposals that need a reminder email, for the nudge cron:
 *   • countersign — accepted 24h+ ago, not yet countersigned, not yet reminded
 *   • stale       — opened (viewed) 2 days+ ago, still unsigned, not yet reminded
 *  Each is nudged once (the marker is stamped by markCountersignNudged /
 *  markFollowUpNudged after the email is sent). */
export async function findProposalsToNudge(now: Date = new Date()): Promise<NudgeBatch> {
  const admin = createSupabaseAdminClient();
  const cols = `${PROPOSAL_COLS}, countersign_nudged_at, follow_up_nudged_at`;
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const twoDaysAgo = new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000).toISOString();

  const { data: cs, error: csErr } = await admin
    .from("proposals")
    .select(cols)
    .eq("status", "accepted")
    .is("countersigned_at", null)
    .is("countersign_nudged_at", null)
    .lte("accepted_at", dayAgo)
    .limit(100);
  if (csErr) throw new Error(csErr.message);

  const { data: st, error: stErr } = await admin
    .from("proposals")
    .select(cols)
    .eq("status", "viewed")
    .is("accepted_at", null)
    .is("declined_at", null)
    .is("follow_up_nudged_at", null)
    .lte("first_viewed_at", twoDaysAgo)
    .limit(100);
  if (stErr) throw new Error(stErr.message);

  return { countersign: (cs ?? []).map(rowToProposal), stale: (st ?? []).map(rowToProposal) };
}

export async function markCountersignNudged(id: string): Promise<void> {
  const admin = createSupabaseAdminClient();
  await admin.from("proposals").update({ countersign_nudged_at: new Date().toISOString() }).eq("id", id);
}

export async function markFollowUpNudged(id: string): Promise<void> {
  const admin = createSupabaseAdminClient();
  await admin.from("proposals").update({ follow_up_nudged_at: new Date().toISOString() }).eq("id", id);
}

/** Client accepts the proposal (typed e-signature). Only valid from sent/viewed. */
export async function acceptProposal(
  token: string,
  input: { name: string; email?: string | null; signature: string; ip?: string | null; selection?: string[] | null }
): Promise<{ ok: true; proposal: Proposal } | { ok: false; error: string }> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin.from("proposals").select("id, status, content, discount, content_hash").eq("share_token", token).maybeSingle();
  if (!data) return { ok: false, error: "Proposal not found." };
  if (data.status === "accepted") return { ok: false, error: "This proposal was already accepted." };
  if (data.status === "declined") return { ok: false, error: "This proposal was declined." };
  if (data.status === "draft") return { ok: false, error: "This proposal has not been sent yet." };

  const content = normalizeContent(data.content);
  const discount = Number(data.discount) || 0;

  // Offer expiry: past the "valid through" date, acceptance is refused. Compared
  // in the agency's timezone so "today" means the same thing as on the client page.
  if (content.validUntil) {
    const todayET = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
    if (todayET > content.validUntil) {
      return { ok: false, error: `This proposal expired on ${content.validUntil}. Please contact us for an updated version.` };
    }
  }

  // Defensibility: the offered content must still match what was frozen at send.
  // (The acceptedSelection recorded below is not part of the hash.)
  if (data.content_hash) {
    const fresh = hashProposalContent(content, discount);
    if (fresh !== data.content_hash) {
      return { ok: false, error: "This proposal has changed since it was sent. Please contact us for an updated version before accepting." };
    }
  }

  // Resolve the client's package choice (selectable items only), then recompute
  // the totals from it so the accepted figures match what they chose.
  const selectableIds = new Set(allLineItems(content).filter((li) => li.selectable).map((li) => li.id));
  const hasSelectable = selectableIds.size > 0;
  const chosen = hasSelectable
    ? new Set((input.selection ?? Array.from(defaultSelection(content))).filter((id) => selectableIds.has(id)))
    : null;
  const totals = computeTotals(content, discount, chosen);
  const nextContent: ProposalContent = hasSelectable ? { ...content, acceptedSelection: Array.from(chosen ?? []) } : content;

  const now = new Date().toISOString();
  // Guard the write on the still-open status so two concurrent accepts (same link
  // in two tabs, or a retry) can't both land — the second updates zero rows and is
  // reported as already decided, instead of silently overwriting the first signer.
  const { data: updated, error } = await admin
    .from("proposals")
    .update({
      status: "accepted",
      accepted_at: now,
      accepted_by_name: input.name,
      accepted_by_email: input.email ?? null,
      signature_name: input.signature,
      signature_ip: input.ip ?? null,
      content: nextContent,
      subtotal: totals.subtotal,
      discount: totals.discount,
      total: totals.total,
      recurring_total: totals.recurring,
    })
    .eq("id", data.id)
    .in("status", ["sent", "viewed"])
    .select(PROPOSAL_COLS)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!updated) return { ok: false, error: "This proposal was just accepted or declined in another session. Refresh to see the current status." };
  return { ok: true, proposal: rowToProposal(updated) };
}

/** Client declines the proposal. */
export async function declineProposal(
  token: string,
  reason?: string | null
): Promise<{ ok: true; proposal: Proposal } | { ok: false; error: string }> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin.from("proposals").select("id, status").eq("share_token", token).maybeSingle();
  if (!data) return { ok: false, error: "Proposal not found." };
  if (data.status === "accepted") return { ok: false, error: "This proposal was already accepted." };
  if (data.status === "declined") return { ok: false, error: "This proposal was already declined." };
  if (data.status === "draft") return { ok: false, error: "This proposal has not been sent yet." };
  const now = new Date().toISOString();
  // Same status guard as accept: decline only from a live (sent/viewed) state, and
  // never clobber an acceptance/decline that lands first.
  const { data: updated, error } = await admin
    .from("proposals")
    .update({ status: "declined", declined_at: now, decline_reason: reason ?? null })
    .eq("id", data.id)
    .in("status", ["sent", "viewed"])
    .select(PROPOSAL_COLS)
    .maybeSingle();
  if (error) return { ok: false, error: error.message };
  if (!updated) return { ok: false, error: "This proposal was just accepted or declined in another session. Refresh to see the current status." };
  return { ok: true, proposal: rowToProposal(updated) };
}
