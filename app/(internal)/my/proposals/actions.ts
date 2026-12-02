"use server";

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import {
  setDealStage,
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
  deleteProposal,
  type ProposalPatch,
} from "@/lib/proposals/store";
import { aiDraftProposal } from "@/lib/proposals/draft";
import type { Proposal, ProposalListItem, ProposalTemplate } from "@/lib/proposals/types";

const LEADERSHIP = ["billy@surroundingsgroup.com", "justin@surroundingsgroup.com"];

async function requireSales(): Promise<{ ok: true; email: string; name: string } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  const e = (user.email ?? "").toLowerCase();
  if (LEADERSHIP.includes(e)) return { ok: true, email: e, name: user.name ?? e };
  const { data } = await supabase.from("team_profiles").select("department, title, name").eq("email", e).maybeSingle();
  const dept = (data?.department ?? "").toLowerCase();
  const title = (data?.title ?? "").toLowerCase();
  const allowed = dept === "strategy" || dept === "sales" || /business development|sales|account executive/.test(title);
  if (!allowed) return { ok: false, error: "You don't have access to proposals." };
  return { ok: true, email: e, name: (data?.name as string) || user.name || e };
}

export type ProposalActionResult<T> = ({ ok: true } & T) | { ok: false; error: string };
export type SimpleResult = { ok: true } | { ok: false; error: string };

export async function createProposalFromDealAction(
  dealId: string,
  templateId?: string | null
): Promise<ProposalActionResult<{ id: string }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };
  try {
    const proposal = await createProposalFromDeal(dealId, { templateId: templateId ?? null, createdBy: gate.email });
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
    // Never let the editor set terminal states directly — those come from the client flow.
    const safe: ProposalPatch = { ...patch };
    if (safe.status && !["draft", "sent"].includes(safe.status)) delete safe.status;
    const proposal = await updateProposal(id, safe);
    revalidatePath(`/my/proposals/${id}`);
    return { ok: true, proposal };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't save the proposal." };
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

// Mark a proposal sent and tie it back to the deal: log an activity and, if the
// deal is still early in the pipeline, advance it to "Proposal Sent". Never
// moves a deal backward and never touches Won/Lost (those fire automations).
export async function markSentAction(id: string): Promise<ProposalActionResult<{ proposal: Proposal; stageAdvanced: boolean }>> {
  const gate = await requireSales();
  if (!gate.ok) return gate;
  try {
    const proposal = await markProposalSent(id);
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
        await logDealActivity(proposal.deal_id, "Note", `Proposal sent: ${proposal.title}`, gate.name);
      }
    } catch {
      // Tie-back is best-effort; the proposal is still marked sent.
    }
    revalidatePath(`/my/proposals/${id}`);
    revalidatePath("/my/proposals");
    return { ok: true, proposal, stageAdvanced };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't mark the proposal sent." };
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
