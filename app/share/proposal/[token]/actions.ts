"use server";

// Public actions for the client-facing proposal page. No team auth: the share
// token is the auth, and every call runs through the service-role admin client
// inside lib/proposals/store. Accept/decline also log back to the Monday deal.

import { headers } from "next/headers";
import { recordProposalView, acceptProposal, declineProposal } from "@/lib/proposals/store";
import { fetchDealDetail, logDealActivity, setDealField } from "@/lib/monday/pipeline-board";
import { notifyProposalAccepted, notifyProposalDeclined } from "@/lib/proposals/notify";
import { DEAL_VALUE_MONTHS } from "@/lib/proposals/contract-terms";

// Best-effort client IP for the acceptance audit trail (behind Vercel's proxy the
// real client is the first entry in x-forwarded-for).
function clientIp(): string | null {
  const h = headers();
  const fwd = h.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim() || null;
  return h.get("x-real-ip");
}

// Base URL for links in notifications. Prefer the configured app URL, else the
// host this request came in on (the share page is served from the real host).
function appBaseUrl(): string {
  const env = (process.env.NEXT_PUBLIC_APP_URL ?? "").trim();
  if (env) return env.replace(/\/$/, "");
  const h = headers();
  const host = h.get("x-forwarded-host") || h.get("host");
  const proto = h.get("x-forwarded-proto") || "https";
  return host ? `${proto}://${host}` : "http://localhost:3000";
}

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

  const r = await acceptProposal(token, { name, email: input.email ?? null, signature, selection, ip: clientIp() });
  if (!r.ok) return r;
  try {
    const who = input.email ? `${name} (${input.email})` : name;
    await logDealActivity(r.proposal.deal_id, "Note", `Proposal accepted by ${who}: ${r.proposal.title}`, "Client");
  } catch {
    // tie-back is best-effort; the acceptance is recorded regardless
  }
  try {
    // Push the accepted amount back to the deal value so what the client actually
    // bought — base plus any optional add-ons they chose — becomes the deal's value
    // and flows downstream into the invoice request (the CFO card on Closed Won
    // reads this number). The deal value is ANNUAL, so a retainer's monthly
    // recurring is annualized (× 12); a one-time total is added as-is.
    //
    // Only ever RAISE the value: if a rep hand-set a higher number (e.g. bundling
    // something outside the proposal), the client's accepted add-ons shouldn't
    // silently lower it. Best-effort; never blocks the acceptance.
    const accepted = r.proposal.total + r.proposal.recurring_total * DEAL_VALUE_MONTHS;
    if (accepted > 0) {
      const deal = await fetchDealDetail(r.proposal.deal_id).catch(() => null);
      const current = deal?.value ?? 0;
      if (accepted > current) {
        await setDealField(r.proposal.deal_id, "value", accepted);
        const fmt = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: r.proposal.currency || "USD", maximumFractionDigits: 0 });
        await logDealActivity(
          r.proposal.deal_id,
          "Note",
          `Deal value set to ${fmt(accepted)} from the accepted proposal${current > 0 ? ` (was ${fmt(current)})` : ""}.`,
          "Client"
        ).catch(() => {});
      }
    }
  } catch {
    // syncing the deal value is best-effort; the acceptance is recorded regardless
  }
  try {
    // Ping the rep (email) and the team channel (Google Chat). Best-effort:
    // the acceptance is already recorded whether or not this reaches anyone.
    await notifyProposalAccepted(r.proposal, appBaseUrl());
  } catch {
    // notifications never block acceptance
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
  try {
    // Ping the rep (email) and the team channel (Google Chat). Best-effort:
    // the decline is already recorded whether or not this reaches anyone.
    await notifyProposalDeclined(r.proposal, appBaseUrl());
  } catch {
    // notifications never block the decline
  }
  return { ok: true };
}
