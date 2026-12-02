"use server";

// Public actions for the client-facing proposal page. No team auth: the share
// token is the auth, and every call runs through the service-role admin client
// inside lib/proposals/store. Accept/decline also log back to the Monday deal.

import { recordProposalView, acceptProposal, declineProposal } from "@/lib/proposals/store";
import { logDealActivity } from "@/lib/monday/pipeline-board";

export async function recordViewAction(token: string, meta: { userAgent?: string | null; referrer?: string | null }): Promise<void> {
  try {
    await recordProposalView(token, meta);
  } catch {
    // tracking is best-effort
  }
}

export async function acceptProposalAction(
  token: string,
  input: { name: string; email?: string | null; signature: string; selection?: string[] | null }
): Promise<{ ok: true } | { ok: false; error: string }> {
  const name = (input.name ?? "").trim();
  const signature = (input.signature ?? "").trim();
  if (!name) return { ok: false, error: "Please enter your name." };
  if (!signature) return { ok: false, error: "Please type your name as a signature to accept." };
  const selection = Array.isArray(input.selection) ? input.selection.filter((x) => typeof x === "string") : null;

  const r = await acceptProposal(token, { name, email: input.email ?? null, signature, selection });
  if (!r.ok) return r;
  try {
    const who = input.email ? `${name} (${input.email})` : name;
    await logDealActivity(r.proposal.deal_id, "Note", `Proposal accepted by ${who}: ${r.proposal.title}`, "Client");
  } catch {
    // tie-back is best-effort; the acceptance is recorded regardless
  }
  return { ok: true };
}

export async function declineProposalAction(token: string, reason?: string | null): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await declineProposal(token, (reason ?? "").trim() || null);
  if (!r.ok) return r;
  try {
    const note = reason && reason.trim() ? `Proposal declined: ${reason.trim()}` : "Proposal declined by client";
    await logDealActivity(r.proposal.deal_id, "Note", note, "Client");
  } catch {
    // best-effort
  }
  return { ok: true };
}
