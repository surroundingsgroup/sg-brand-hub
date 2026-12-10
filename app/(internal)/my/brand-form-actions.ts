"use server";

// The "Send brand intake" picker (dashboard button, My Surroundings card).
// There is no general brand-form link to hand out any more: the teammate
// picks the client or the deal, and the client gets a link tied to that one
// record, so their answers can't land on a stray duplicate. The old general
// /intake link still works for links already sitting in clients' inboxes;
// app/api/intake matches those to their client and deal.
//
// Clients come from the brands table (everyone on the team). Deals come from
// the Monday pipeline and are only offered to the sales team and leadership,
// the same people who see the pipeline board; picking one opens the deal
// drawer's own brand intake block.

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { isEmailAllowed } from "@/lib/auth/domain";
import { isSalesEmail } from "@/lib/sales-access";
import { loadPipelineDeals } from "@/lib/monday/pipeline-board";
import { intakeReceivedAt } from "@/lib/intake/deal";
import { intakeUrl } from "@/lib/intake/link";
import { defaultIntakeNote, defaultIntakeSubject } from "@/lib/intake/send";

type Fail = { ok: false; error: string };

/** in = the client's brand is on file; sent = the form went out, nothing back yet. */
export type BrandFormState = "in" | "sent" | "none";

export type BrandFormClient = {
  id: string;
  name: string;
  state: BrandFormState;
  sentAt: string | null;
  inactive: boolean;
};

export type BrandFormDeal = {
  id: string;
  name: string;
  stage: string;
  owner: string;
  client: string;
};

export type ClientBrandFormView = {
  id: string;
  name: string;
  state: BrandFormState;
  /** The client submitted and the record is waiting for review. */
  awaitingReview: boolean;
  sentAt: string | null;
  sentTo: string | null;
  contactName: string | null;
  contactEmail: string | null;
  link: string;
  subject: string;
  note: string;
};

async function signedIn(): Promise<{ email: string } | Fail> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user?.email || !isEmailAllowed(user.email)) return { ok: false, error: "Your session expired. Refresh and sign in again." };
  return { email: user.email };
}

type BrandRow = {
  id: string;
  business_name: string | null;
  status: string | null;
  engagement_type: string | null;
  intake_sent_at: string | null;
};

export async function loadBrandFormClientsAction(): Promise<{ ok: true; clients: BrandFormClient[] } | Fail> {
  const me = await signedIn();
  if ("ok" in me) return me;
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("brands")
    .select("id, business_name, status, engagement_type, intake_sent_at")
    .order("business_name", { ascending: true })
    .limit(1000);
  if (error) return { ok: false, error: error.message };
  const rows = ((data ?? []) as BrandRow[]).filter((r) => (r.business_name ?? "").trim());
  const received = await intakeReceivedAt(
    admin,
    rows.map((r) => r.id)
  );
  return {
    ok: true,
    clients: rows.map((r) => ({
      id: r.id,
      name: (r.business_name ?? "").trim(),
      state: received.has(r.id) ? "in" : r.intake_sent_at ? "sent" : "none",
      sentAt: r.intake_sent_at,
      inactive: r.engagement_type === "inactive",
    })),
  };
}

/** Open deals plus recent wins, for the sales team. null = not on the sales team. */
export async function loadBrandFormDealsAction(): Promise<{ ok: true; deals: BrandFormDeal[] | null } | Fail> {
  const me = await signedIn();
  if ("ok" in me) return me;
  if (!(await isSalesEmail(me.email))) return { ok: true, deals: null };
  const p = await loadPipelineDeals().catch(() => null);
  if (!p) return { ok: false, error: "Couldn't load the pipeline from Monday." };
  const seen = new Set<string>();
  const deals: BrandFormDeal[] = [];
  for (const c of [...p.cards, ...p.recentWon]) {
    if (seen.has(c.id) || c.stage === "Lost") continue;
    seen.add(c.id);
    deals.push({
      id: c.id,
      name: c.name,
      stage: c.stage,
      owner: c.owner,
      client: [c.company, c.property].filter((s) => s && s.trim()).join(" · "),
    });
  }
  return { ok: true, deals };
}

export async function loadClientBrandFormAction(brandId: string): Promise<{ ok: true; client: ClientBrandFormView } | Fail> {
  const me = await signedIn();
  if ("ok" in me) return me;
  if (!/^[0-9a-f-]{36}$/i.test(brandId)) return { ok: false, error: "Invalid client." };
  const admin = createSupabaseAdminClient();
  const { data, error } = await admin
    .from("brands")
    .select("id, business_name, status, poc_name, poc_email, submitter_name, submitter_email, intake_sent_at, intake_sent_to")
    .eq("id", brandId)
    .maybeSingle();
  if (error || !data) return { ok: false, error: error?.message ?? "Client not found." };
  const b = data as {
    id: string;
    business_name: string;
    status: string | null;
    poc_name: string | null;
    poc_email: string | null;
    submitter_name: string | null;
    submitter_email: string | null;
    intake_sent_at: string | null;
    intake_sent_to: string | null;
  };
  const received = await intakeReceivedAt(admin, [b.id]);
  // A team member's address is never the client's contact (team-made records
  // sometimes carry the AM's email as a placeholder).
  const clientEmail = (e: string | null) => {
    const v = (e ?? "").trim();
    return v && !isEmailAllowed(v) ? v : null;
  };
  const contactEmail = clientEmail(b.poc_email) ?? clientEmail(b.submitter_email);
  const contactName = contactEmail ? (contactEmail === clientEmail(b.poc_email) ? b.poc_name : b.submitter_name) : null;
  return {
    ok: true,
    client: {
      id: b.id,
      name: b.business_name,
      state: received.has(b.id) ? "in" : b.intake_sent_at ? "sent" : "none",
      awaitingReview: received.has(b.id) && (b.status === "submitted" || b.status === "in_review"),
      sentAt: b.intake_sent_at,
      sentTo: b.intake_sent_to,
      contactName: contactName?.trim() || null,
      contactEmail,
      link: intakeUrl(b.id),
      subject: defaultIntakeSubject(b.business_name),
      note: defaultIntakeNote(b.status === "approved" ? "won" : "pitch"),
    },
  };
}
