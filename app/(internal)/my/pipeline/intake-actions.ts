"use server";

// Brand intake from the deal drawer: where it stands, email it to the
// contact, or copy the link. All of it lands on one client record per deal
// (see lib/intake/deal.ts), which the Won build adopts later.

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isSalesEmail } from "@/lib/sales-access";
import { fetchDealDetail, logDealActivity, type DealDetail } from "@/lib/monday/pipeline-board";
import { fetchContactDetail } from "@/lib/monday/contacts";
import { repName } from "@/lib/team/rep-name";
import { intakeUrl } from "@/lib/intake/link";
import { loadDealIntake, ensureBrandForDeal, type DealIntake } from "@/lib/intake/deal";
import { sendBrandIntakeEmail, defaultIntakeNote, defaultIntakeSubject, intakeEmailError } from "@/lib/intake/send";

export type DealIntakeView = DealIntake & {
  stage: string;
  contactName: string | null;
  contactEmail: string | null;
  /** The tied link, once the record exists. */
  link: string | null;
  subject: string;
  note: string;
};

type Fail = { ok: false; error: string };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function gate(dealId: string): Promise<{ user: { id: string; email: string | null } } | Fail> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired. Refresh and sign in again." };
  if (!(await isSalesEmail(user.email ?? null))) return { ok: false, error: "You don't have access to deals." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };
  return { user };
}

async function contactFor(deal: DealDetail): Promise<{ name: string | null; email: string | null }> {
  if (!deal.primaryContactId) return { name: deal.primaryContactName, email: null };
  try {
    const c = await fetchContactDetail(deal.primaryContactId);
    return { name: c?.name || deal.primaryContactName, email: (c?.email || "").trim() || null };
  } catch {
    return { name: deal.primaryContactName, email: null };
  }
}

async function viewFor(deal: DealDetail): Promise<DealIntakeView> {
  const admin = createSupabaseAdminClient();
  const [state, contact] = await Promise.all([loadDealIntake(admin, deal), contactFor(deal)]);
  const brandName = state.brandName || state.clientName || deal.name;
  return {
    ...state,
    stage: deal.stage,
    contactName: contact.name,
    contactEmail: contact.email,
    link: state.brandId ? intakeUrl(state.brandId) : null,
    subject: defaultIntakeSubject(brandName),
    note: defaultIntakeNote(deal.stage === "Won" ? "won" : "pitch"),
  };
}

export async function loadDealIntakeAction(dealId: string): Promise<{ ok: true; intake: DealIntakeView } | Fail> {
  const g = await gate(dealId);
  if ("ok" in g) return g;
  try {
    const deal = await fetchDealDetail(dealId);
    if (!deal) return { ok: false, error: "Deal not found." };
    return { ok: true, intake: await viewFor(deal) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load the brand intake." };
  }
}

export async function sendDealIntakeAction(
  dealId: string,
  input: { to: string; note: string }
): Promise<{ ok: true; intake: DealIntakeView } | Fail> {
  const g = await gate(dealId);
  if ("ok" in g) return g;
  const to = (input.to || "").trim();
  if (!EMAIL_RE.test(to)) return { ok: false, error: "Add the client's email address." };
  const note = (input.note || "").trim();
  if (!note) return { ok: false, error: "Add a short note for the client." };
  try {
    const deal = await fetchDealDetail(dealId);
    if (!deal) return { ok: false, error: "Deal not found." };
    const admin = createSupabaseAdminClient();
    const brand = await ensureBrandForDeal(admin, deal);
    const contact = await contactFor(deal);
    const sender = await repName(g.user.email);
    const greeting =
      contact.email && contact.email.toLowerCase() === to.toLowerCase() ? (contact.name || "").trim().split(/\s+/)[0] || "" : "";

    const sent = await sendBrandIntakeEmail({
      to,
      greetingName: greeting,
      brandName: brand.business_name,
      note: note.slice(0, 4000),
      link: intakeUrl(brand.id),
      senderName: sender,
      senderEmail: g.user.email,
    });
    if (!sent.sent) return { ok: false, error: intakeEmailError(sent) };

    await admin
      .from("brands")
      .update({ intake_sent_at: new Date().toISOString(), intake_sent_to: to, intake_sent_by: g.user.id })
      .eq("id", brand.id);
    await admin.from("brand_activity_log").insert({
      brand_id: brand.id,
      event_type: "intake_sent",
      user_id: g.user.id,
      metadata: { via: "email", to, by: sender, monday_deal_id: dealId, stage: deal.stage },
    });
    // The deal's own thread, where the rest of its history lives. Best-effort.
    await logDealActivity(dealId, "Email", `Sent the brand intake form to ${to}.`, sender).catch(() => {});

    return { ok: true, intake: await viewFor(deal) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't send the brand intake." };
  }
}

/** Make sure the record exists and hand back its tied link. The first copy
 *  counts as sending it (they're about to paste it to the client). */
export async function copyDealIntakeLinkAction(dealId: string): Promise<{ ok: true; url: string; intake: DealIntakeView } | Fail> {
  const g = await gate(dealId);
  if ("ok" in g) return g;
  try {
    const deal = await fetchDealDetail(dealId);
    if (!deal) return { ok: false, error: "Deal not found." };
    const admin = createSupabaseAdminClient();
    const brand = await ensureBrandForDeal(admin, deal);
    if (!brand.intake_sent_at) {
      const sender = await repName(g.user.email);
      await admin
        .from("brands")
        .update({ intake_sent_at: new Date().toISOString(), intake_sent_to: null, intake_sent_by: g.user.id })
        .eq("id", brand.id);
      await admin.from("brand_activity_log").insert({
        brand_id: brand.id,
        event_type: "intake_sent",
        user_id: g.user.id,
        metadata: { via: "link", by: sender, monday_deal_id: dealId, stage: deal.stage },
      });
      await logDealActivity(dealId, "Note", "Copied the brand intake link to send to the client.", sender).catch(() => {});
    }
    return { ok: true, url: intakeUrl(brand.id), intake: await viewFor(deal) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't make the intake link." };
  }
}
