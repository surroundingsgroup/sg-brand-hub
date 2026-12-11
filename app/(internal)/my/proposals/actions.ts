"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import {
  setDealStage,
  setDealField,
  logDealActivity,
  fetchDealDetail,
  PIPELINE_STAGES,
} from "@/lib/monday/pipeline-board";
import {
  createProposalFromDeal,
  getProposal,
  listProposalsForDeal,
  listTemplates,
  saveTemplate,
  updateProposal,
  markProposalSent,
  reviseProposal,
  countersignProposal,
  deleteProposal,
  type ProposalPatch,
} from "@/lib/proposals/store";
import { aiDraftProposal, aiPolishSection, aiProposalTitle } from "@/lib/proposals/draft";
import { sendProposalEmail, type EmailResult } from "@/lib/proposals/email";
import { isSalesRole } from "@/lib/sales-access";
import { allSections, allLineItems, type Proposal, type ProposalListItem, type ProposalTemplate } from "@/lib/proposals/types";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

// Who the proposal email goes to when the point of contact and the signer differ.
export type RecipientChoice = "signer" | "contact" | "both";

function recipientsFor(p: Proposal, choice: RecipientChoice | undefined): string[] {
  const signer = (p.signer_email ?? "").trim();
  const contact = (p.client_contact_email ?? "").trim();
  // A secondary contact, when set, is always added alongside whoever the picker
  // targets — the whole point is to email two people at once. Deduped in
  // sendProposalEmail, so it's harmless if it equals the primary recipient.
  const secondary = (p.secondary_contact_email ?? "").trim();
  const primary =
    choice === "contact"
      ? [contact]
      : choice === "both"
        ? [signer, contact]
        : // default "signer": the signer if set, else the contact
          [signer || contact];
  return [...primary, secondary].filter(Boolean);
}

function greetingFor(p: Proposal, choice: RecipientChoice | undefined): string | null {
  if (choice === "contact") return p.client_contact_name || p.signer_name || p.client_name || null;
  return p.signer_name || p.client_contact_name || p.client_name || null;
}

// A short tag for the deal log when the terms deviate from the standard set.
function termsNote(p: Proposal): string {
  if (p.content.termsCustom) return " (custom contract terms)";
  if (p.content.termsVariant && p.content.termsVariant !== "standard") return " (non-standard term variant)";
  return "";
}

// The client-facing share URL for a proposal.
function proposalShareUrl(p: Proposal): string {
  return `${APP_URL.replace(/\/$/, "")}/share/proposal/${p.share_token}`;
}

// Write the proposal's share URL into the deal's "Proposal Link" column on the
// Monday Deals board, so the agreement is one click away from the pipeline (and
// available to anything downstream that reads the deal — the client board, the
// Closed-Won handoff). Best-effort: a proposal is built from a deal so deal_id
// is a Monday item id, but Monday being down must never fail the proposal op.
// Awaited so the serverless function doesn't terminate before the write lands.
async function syncProposalLinkToDeal(p: Proposal): Promise<void> {
  if (!/^\d+$/.test(p.deal_id)) return;
  try {
    await setDealField(p.deal_id, "proposalLink", { url: proposalShareUrl(p), text: "Proposal" });
  } catch (e) {
    console.error(`[proposal] failed to write Proposal Link to deal ${p.deal_id}: ${(e as Error).message}`);
  }
}

async function requireSales(): Promise<{ ok: true; email: string; name: string } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  const e = (user.email ?? "").toLowerCase();
  const { data } = await supabase.from("team_profiles").select("department, title, name").eq("email", e).maybeSingle();
  if (!isSalesRole(e, data?.department as string | null, data?.title as string | null)) return { ok: false, error: "You don't have access to proposals." };
  return { ok: true, email: e, name: (data?.name as string) || user.name || e };
}

export type ProposalActionResult<T> = ({ ok: true } & T) | { ok: false; error: string };
export type SimpleResult = { ok: true } | { ok: false; error: string };

export async function createProposalFromDealAction(
  dealId: string,
  templateId?: string | null,
  brand?: string | null,
  brief?: string | null
): Promise<ProposalActionResult<{ id: string }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };
  try {
    const proposal = await createProposalFromDeal(dealId, { templateId: templateId ?? null, brand: brand ?? null, brief: (brief ?? "").trim().slice(0, 2000) || null, createdBy: gate.email });
    // Surface the new proposal on the Monday deal right away (best-effort).
    await syncProposalLinkToDeal(proposal);
    revalidatePath("/my/proposals");
    return { ok: true, id: proposal.id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't create the proposal." };
  }
}

export async function listDealProposalsAction(dealId: string): Promise<ProposalActionResult<{ items: ProposalListItem[] }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  try {
    const items = await listProposalsForDeal(dealId);
    return { ok: true, items };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load proposals." };
  }
}

export async function saveProposalAction(id: string, patch: ProposalPatch): Promise<ProposalActionResult<{ proposal: Proposal }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  try {
    // A sent proposal is frozen. Edits require Revise first, so a stale editor
    // tab can't silently overwrite what the client is looking at.
    const current = await getProposal(id);
    if (!current) return { ok: false, error: "Proposal not found." };
    if (current.status !== "draft") return { ok: false, error: "This proposal is locked. Use Revise to edit it, then send again." };
    // The editor never changes status through a save: sending goes through
    // markProposalSent (which freezes the content hash) and revise through
    // reviseProposal. Strip any status so a save can't push a proposal to "sent"
    // with no content_hash, which would bypass the freeze-at-send check on accept.
    const safe: ProposalPatch = { ...patch };
    delete safe.status;
    const proposal = await updateProposal(id, safe);
    revalidatePath(`/my/proposals/${id}`);
    return { ok: true, proposal };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't save the proposal." };
  }
}

// Clean up a single section's text (grammar, spelling, formatting) without
// touching the proposal. The editor applies the returned text to local state,
// so the rep reviews it and saves. Never changes figures, dates, or scope.
export async function polishSectionAction(input: { title: string; body: string }): Promise<ProposalActionResult<{ text: string }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  try {
    const r = await aiPolishSection({ title: input.title ?? "", body: input.body ?? "" });
    if (!r.ok) return { ok: false, error: r.reason };
    return { ok: true, text: r.text };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't clean up the text." };
  }
}

export async function aiDraftAction(id: string): Promise<ProposalActionResult<{ proposal: Proposal; usedAi: boolean; reason?: string }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  try {
    const proposal = await getProposal(id);
    if (!proposal) return { ok: false, error: "Proposal not found." };
    const deal = await fetchDealDetail(proposal.deal_id);
    if (!deal) return { ok: false, error: "Linked deal not found on the board." };
    const draft = await aiDraftProposal(deal, proposal.content);
    const saved = await updateProposal(id, { content: draft.content });
    revalidatePath(`/my/proposals/${id}`);
    return { ok: true, proposal: saved, usedAi: draft.usedAi, reason: draft.usedAi ? undefined : draft.reason };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't draft the proposal." };
  }
}

// Rename a proposal in the house convention ("Client | What it is (Mon YYYY)")
// using AI, reading the linked deal plus the proposal's own contents. The title
// is internal metadata (not part of the frozen client content), so this is
// allowed at any status and persists immediately.
export async function renameProposalWithAiAction(id: string): Promise<ProposalActionResult<{ proposal: Proposal }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  try {
    const proposal = await getProposal(id);
    if (!proposal) return { ok: false, error: "Proposal not found." };

    let dealName = "";
    let dealType = "";
    try {
      const deal = await fetchDealDetail(proposal.deal_id);
      if (deal) {
        dealName = (deal.name ?? "").trim();
        dealType = deal.dealType ?? "";
      }
    } catch {
      // Deal lookup is best-effort; we can still name from the proposal itself.
    }

    const r = await aiProposalTitle({
      client: proposal.client_name ?? "",
      dealName,
      dealType,
      brand: proposal.brand ?? "",
      sections: allSections(proposal.content).map((s) => s.title),
      lineItems: allLineItems(proposal.content).map((li) => li.label),
      oneTimeTotal: proposal.total,
      recurringTotal: proposal.recurring_total,
    });
    if (!r.ok) return { ok: false, error: r.reason };

    const saved = await updateProposal(id, { title: r.title });
    revalidatePath(`/my/proposals/${id}`);
    revalidatePath("/my/proposals");
    return { ok: true, proposal: saved };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't rename the proposal." };
  }
}

// Mark a proposal sent and tie it back to the deal: log an activity and, if the
// deal is still early in the pipeline, advance it to "Proposal Sent". Never
// moves a deal backward and never touches Won/Lost (those fire automations).
export async function markSentAction(
  id: string,
  opts?: { sendEmail?: boolean; recipient?: RecipientChoice }
): Promise<ProposalActionResult<{ proposal: Proposal; stageAdvanced: boolean; email: EmailResult }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  try {
    const proposal = await markProposalSent(id, gate.email);

    // Either email the client the link (brand sender, replies go to the rep) or,
    // for the copy-link flow, just mark it sent so the rep can share it their way.
    const email: EmailResult = opts?.sendEmail
      ? await sendProposalEmail(proposal, {
          appUrl: APP_URL,
          replyTo: gate.email,
          recipients: recipientsFor(proposal, opts.recipient),
          cc: gate.email ? [gate.email] : undefined,
          greetingName: greetingFor(proposal, opts.recipient),
        })
      : { sent: false, reason: "not_requested" };

    // Make sure the sent proposal's link is on the deal (best-effort; no-op if
    // it was already written at create).
    await syncProposalLinkToDeal(proposal);

    let stageAdvanced = false;
    try {
      const deal = await fetchDealDetail(proposal.deal_id);
      if (deal) {
        const order = PIPELINE_STAGES as readonly string[];
        const cur = order.indexOf(deal.stage);
        const target = order.indexOf("Proposal Sent");
        if (cur !== -1 && target !== -1 && cur < target) {
          await setDealStage(proposal.deal_id, "Proposal Sent");
          stageAdvanced = true;
        }
        const emailNote = email.sent ? ` and emailed to ${recipientsFor(proposal, opts?.recipient).join(", ")}` : "";
        await logDealActivity(proposal.deal_id, "Note", `Proposal sent: ${proposal.title}${emailNote}${termsNote(proposal)}`, gate.name);
      }
    } catch {
      // Tie-back is best-effort; the proposal is still marked sent.
    }
    revalidatePath(`/my/proposals/${id}`);
    revalidatePath("/my/proposals");
    return { ok: true, proposal, stageAdvanced, email };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't mark the proposal sent." };
  }
}

// Resend the proposal email without changing status (status must be sent/viewed).
export async function emailProposalAction(id: string, opts?: { recipient?: RecipientChoice }): Promise<ProposalActionResult<{ email: EmailResult }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  try {
    const proposal = await getProposal(id);
    if (!proposal) return { ok: false, error: "Proposal not found." };
    if (proposal.status === "draft") return { ok: false, error: "Mark the proposal as sent first." };
    const email = await sendProposalEmail(proposal, {
      appUrl: APP_URL,
      replyTo: gate.email,
      recipients: recipientsFor(proposal, opts?.recipient),
      cc: gate.email ? [gate.email] : undefined,
      greetingName: greetingFor(proposal, opts?.recipient),
    });
    return { ok: true, email };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't send the email." };
  }
}

// Agency countersignature (after the client accepts). The acting rep's name is
// the signer; it's also logged on the deal. Countersigning is the agency's final
// execution, so it closes the deal: the Monday deal is moved to Won, which fires
// the client-board + invoice/handoff cascade (the deal-closed webhook). Returns
// `dealWon` so the editor can say the deal moved.
export async function countersignProposalAction(id: string, signature: string): Promise<ProposalActionResult<{ proposal: Proposal; dealWon: boolean }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  const sig = (signature ?? "").trim();
  if (!sig) return { ok: false, error: "Type your name to countersign." };
  try {
    const r = await countersignProposal(id, gate.name, sig);
    if (!r.ok) return r;
    // Close the deal out: move it to Won (unless it's already Won/Lost). This is
    // the trigger for the invoice/handoff cascade, so it stays a confirmed action
    // — and typing a countersignature is exactly that. Best-effort: the
    // countersignature is recorded whether or not the Monday write lands.
    let dealWon = false;
    try {
      const deal = await fetchDealDetail(r.proposal.deal_id).catch(() => null);
      const alreadyClosed = deal ? deal.stage === "Won" || deal.stage === "Lost" : false;
      if (deal && !alreadyClosed) {
        await setDealField(r.proposal.deal_id, "stage", "Won");
        dealWon = true;
      }
      await logDealActivity(
        r.proposal.deal_id,
        "Note",
        `Proposal countersigned by ${gate.name}${dealWon ? " — deal moved to Won" : ""}`,
        gate.name
      );
    } catch {
      // best-effort
    }
    revalidatePath(`/my/proposals/${id}`);
    return { ok: true, proposal: r.proposal, dealWon };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't countersign the proposal." };
  }
}

// Re-open a sent proposal for editing (back to draft, hash cleared).
export async function reviseProposalAction(id: string): Promise<ProposalActionResult<{ proposal: Proposal }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  try {
    const current = await getProposal(id);
    if (!current) return { ok: false, error: "Proposal not found." };
    if (current.status === "accepted" || current.status === "declined") {
      return { ok: false, error: "This proposal is already closed and can't be revised." };
    }
    const proposal = await reviseProposal(id);
    revalidatePath(`/my/proposals/${id}`);
    return { ok: true, proposal };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't revise the proposal." };
  }
}

export async function deleteProposalAction(id: string): Promise<SimpleResult> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  try {
    await deleteProposal(id);
    revalidatePath("/my/proposals");
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't delete the proposal." };
  }
}

export async function listTemplatesAction(): Promise<ProposalActionResult<{ templates: ProposalTemplate[] }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  try {
    const templates = await listTemplates({ activeOnly: true });
    return { ok: true, templates };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load templates." };
  }
}

export async function saveTemplateAction(input: {
  id?: string;
  name: string;
  deal_type?: string | null;
  brand?: string | null;
  description?: string | null;
  content: ProposalTemplate["content"];
  is_active?: boolean;
  sort?: number;
}): Promise<ProposalActionResult<{ template: ProposalTemplate }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  try {
    const template = await saveTemplate(input, gate.email);
    revalidatePath("/my/proposals/templates");
    return { ok: true, template };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't save the template." };
  }
}
