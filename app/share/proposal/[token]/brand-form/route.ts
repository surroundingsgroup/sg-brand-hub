// GET /share/proposal/[token]/brand-form
//
// The "Open the brand form" button on an accepted proposal. The share token is
// the auth (same as the rest of the client-facing proposal page). Makes sure
// the deal has its one client record (lib/intake/deal.ts), notes that the
// client was given the form, and sends them to the tied intake link so their
// answers land on that record, never a new one. Only after acceptance.

import { NextResponse } from "next/server";
import { getProposalByToken } from "@/lib/proposals/store";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { fetchDealDetail, logDealActivity } from "@/lib/monday/pipeline-board";
import { ensureBrandForDeal } from "@/lib/intake/deal";
import { intakePath } from "@/lib/intake/link";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { token: string } }) {
  const back = new URL(`/share/proposal/${encodeURIComponent(params.token)}`, request.url);
  const p = await getProposalByToken(params.token).catch(() => null);
  if (!p || p.status !== "accepted" || !p.deal_id) return NextResponse.redirect(back);

  try {
    const deal = await fetchDealDetail(p.deal_id);
    if (!deal) throw new Error("deal not found");
    const admin = createSupabaseAdminClient();
    const brand = await ensureBrandForDeal(admin, deal);
    if (!brand.intake_sent_at) {
      await admin
        .from("brands")
        .update({ intake_sent_at: new Date().toISOString(), intake_sent_to: p.accepted_by_email || p.client_contact_email || null })
        .eq("id", brand.id);
      await admin.from("brand_activity_log").insert({
        brand_id: brand.id,
        event_type: "intake_sent",
        metadata: { via: "proposal_accepted", proposal_id: p.id, monday_deal_id: p.deal_id, to: p.accepted_by_email ?? null },
      });
      await logDealActivity(p.deal_id, "Note", `${p.accepted_by_name || "The client"} opened the brand intake form from the accepted proposal.`, "Client").catch(() => {});
    }
    return NextResponse.redirect(new URL(intakePath(brand.id), request.url));
  } catch {
    // No Company on the deal yet (or Monday is unreachable): the deal-stamped
    // form still links the record to this deal, so the Won build adopts it.
    const q = new URLSearchParams({ deal_id: p.deal_id });
    if (p.client_name) q.set("business_name", p.client_name);
    if (p.accepted_by_name) q.set("name", p.accepted_by_name);
    if (p.accepted_by_email) q.set("email", p.accepted_by_email);
    return NextResponse.redirect(new URL(`/intake?${q.toString()}`, request.url));
  }
}
