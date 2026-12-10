// Brand intake, from a deal.
//
// The sales cycle is where the intake belongs: the team wants the client's
// logos, colors and voice for the pitch, and certainly the moment the deal is
// won. But a deal has no client record yet, and the public form always makes a
// new one, which the Won build then duplicates (Arcadia, SAFE Boats).
//
// So everything routes through ONE record per deal:
//   • find it: the record built from this deal (brands.source_deal_id), else
//     the client's record by name (Property, else Company: the same rule the
//     Brief tool's Won build uses, so the two always land on the same record);
//   • none yet: make a prospect record ("draft" until the client submits) the
//     moment someone sends the form;
//   • send the tied link (/intake?t=…) so their answers fill that record.
// When the deal is won, the Brief tool's build finds this record (by deal id,
// or by the same name) and adopts it instead of making a second one.
//
// Server-only: uses the service-role client.

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import type { DealDetail } from "@/lib/monday/pipeline-board";
import { nameKey, nameTokens, sameName } from "@/lib/intake/names";

type Admin = ReturnType<typeof createSupabaseAdminClient>;

export type IntakeBrandRow = {
  id: string;
  business_name: string;
  status: string | null;
  engagement_type: string | null;
  source_deal_id: string | null;
  created_at: string | null;
  intake_sent_at: string | null;
  intake_sent_to: string | null;
};

const COLS = "id, business_name, status, engagement_type, source_deal_id, created_at, intake_sent_at, intake_sent_to";

/** Deal stages where the brand intake should already be in the client's hands. */
export const LATE_STAGES = ["Proposal Sent", "Negotiation", "Won"] as const;
export function isLateStage(stage: string): boolean {
  return (LATE_STAGES as readonly string[]).includes(stage);
}

/** The client a deal is for: the Property (a community) when set, else the
 *  Company. Same rule as the Brief tool's Won build. */
export function dealClientName(deal: Pick<DealDetail, "company" | "property">): string {
  return (deal.property || "").trim() || (deal.company || "").trim();
}

/** Why the form can't be sent from this deal yet, or null. */
export function dealIntakeBlocker(deal: Pick<DealDetail, "company" | "property" | "vertical">): string | null {
  if (!dealClientName(deal)) return "Add the Company first, so the form is filed under the right client.";
  if (/multifamily/i.test(deal.vertical || "") && !(deal.property || "").trim()) {
    return "Multifamily clients are filed by community, so add the Property first.";
  }
  return null;
}

const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => `\\${m}`);

/** The record a deal's intake goes to: the one built from this deal, else the
 *  client's record by name (oldest first, like the Brief tool). */
export async function findBrandForDeal(
  admin: Admin,
  dealId: string,
  clientName: string
): Promise<{ brand: IntakeBrandRow; linked: boolean } | null> {
  const { data: byDeal } = await admin
    .from("brands")
    .select(COLS)
    .eq("source_deal_id", dealId)
    .order("created_at", { ascending: true })
    .limit(1);
  const linked = ((byDeal as IntakeBrandRow[] | null) ?? [])[0];
  if (linked) return { brand: linked, linked: true };
  if (!clientName.trim()) return null;
  const { data: byName } = await admin
    .from("brands")
    .select(COLS)
    .ilike("business_name", escapeLike(clientName.trim()))
    .order("created_at", { ascending: true })
    .limit(1);
  const named = ((byName as IntakeBrandRow[] | null) ?? [])[0];
  if (named) return { brand: named, linked: false };
  // The same name written differently ("S.I. Yachts" for "SI Yachts"): look
  // among records sharing the name's longest word.
  const word = nameTokens(clientName).sort((a, b) => b.length - a.length)[0];
  if (!word || word.length < 3) return null;
  const { data: near } = await admin
    .from("brands")
    .select(COLS)
    .ilike("business_name", `%${escapeLike(word)}%`)
    .order("created_at", { ascending: true })
    .limit(100);
  const same = ((near as IntakeBrandRow[] | null) ?? []).find((b) => sameName(b.business_name, clientName));
  return same ? { brand: same, linked: false } : null;
}

/** How a record's brand info came in: the client's own form ("form": their
 *  submission, or one merged into the record) or the team filling it in and
 *  approving it in the hub ("team": the approve action, which needs the brand
 *  kit complete). */
export type IntakeIn = { at: string; via: "form" | "team" };

/** Whether each record's brand info is in, and how. Fields alone can't tell:
 *  the Won build and the team's website pass fill the same columns. Only the
 *  hub's approve action logs "approved" (the Brief tool's Won build doesn't
 *  log), so that event means a person reviewed the brand and approved it. */
export async function intakeReceivedAt(admin: Admin, brandIds: string[]): Promise<Map<string, IntakeIn>> {
  const out = new Map<string, IntakeIn>();
  const ids = Array.from(new Set(brandIds.filter(Boolean)));
  if (!ids.length) return out;
  const { data } = await admin
    .from("brand_activity_log")
    .select("brand_id, event_type, created_at")
    .in("brand_id", ids)
    .in("event_type", ["submitted", "merged_intake", "approved"])
    .order("created_at", { ascending: false })
    .limit(2000);
  const team = new Map<string, string>();
  // A merge moves the duplicate's "submitted" event over, so when there is
  // one, its date (the day the client sent it) wins over the merge's.
  const merged = new Map<string, string>();
  for (const r of (data ?? []) as { brand_id: string; event_type: string; created_at: string }[]) {
    if (r.event_type === "approved") {
      if (!team.has(r.brand_id)) team.set(r.brand_id, r.created_at);
    } else if (r.event_type === "merged_intake") {
      if (!merged.has(r.brand_id)) merged.set(r.brand_id, r.created_at);
    } else if (!out.has(r.brand_id)) {
      out.set(r.brand_id, { at: r.created_at, via: "form" });
    }
  }
  merged.forEach((at, id) => {
    if (!out.has(id)) out.set(id, { at, via: "form" });
  });
  // The client's own form wins; otherwise the team's approval counts.
  team.forEach((at, id) => {
    if (!out.has(id)) out.set(id, { at, via: "team" });
  });
  return out;
}

export type DealIntake = {
  clientName: string;
  /** Why it can't be sent yet (no Company, multifamily with no Property). */
  blocker: string | null;
  brandId: string | null;
  brandName: string | null;
  /** An established client (their record predates this deal): no nudge. */
  onFile: boolean;
  sentAt: string | null;
  /** Who it was emailed to; null with sentAt set = the link was copied. */
  sentTo: string | null;
  receivedAt: string | null;
  /** "form" = the client filled it in; "team" = filled in and approved in the hub. */
  receivedVia: "form" | "team" | null;
};

const DAY = 86_400_000;

/** Where a deal's brand intake stands, for the deal drawer and the board. */
export function intakeStateFor(
  clientName: string,
  blocker: string | null,
  found: { brand: IntakeBrandRow; linked: boolean } | null,
  received: IntakeIn | null
): DealIntake {
  const receivedAt = received?.at ?? null;
  const b = found?.brand ?? null;
  const ageDays = b?.created_at ? (Date.now() - new Date(b.created_at).getTime()) / DAY : 0;
  // A client we already had (matched by name, approved, older than a new
  // client's onboarding window) predates the intake form: their brand is on
  // file, so don't nag a renewal or add-on deal for it.
  const established = !!b && !found!.linked && b.status === "approved" && ageDays > 120;
  return {
    clientName,
    blocker,
    brandId: b?.id ?? null,
    brandName: b?.business_name ?? null,
    onFile: established || !!receivedAt,
    sentAt: b?.intake_sent_at ?? null,
    sentTo: b?.intake_sent_to ?? null,
    receivedAt,
    receivedVia: received?.via ?? null,
  };
}

/** Load a deal's intake state in one go. */
export async function loadDealIntake(admin: Admin, deal: DealDetail): Promise<DealIntake> {
  const clientName = dealClientName(deal);
  const blocker = dealIntakeBlocker(deal);
  const found = await findBrandForDeal(admin, deal.id, clientName);
  const received = found ? (await intakeReceivedAt(admin, [found.brand.id])).get(found.brand.id) ?? null : null;
  return intakeStateFor(clientName, blocker, found, received);
}

/** The deal's record, made now if there isn't one: a prospect in "draft"
 *  until the client submits. Linked to the deal so the Won build adopts it. */
export async function ensureBrandForDeal(admin: Admin, deal: DealDetail): Promise<IntakeBrandRow> {
  const blocker = dealIntakeBlocker(deal);
  if (blocker) throw new Error(blocker);
  const name = dealClientName(deal);
  const found = await findBrandForDeal(admin, deal.id, name);
  if (found) return found.brand;

  const company = (deal.company || "").trim();
  const property = (deal.property || "").trim();
  const row: Record<string, unknown> = {
    business_name: name,
    status: "draft",
    engagement_type: "prospect",
    source_deal_id: deal.id,
    source_deal_url: `https://nauticalnetwork.monday.com/pulses/${deal.id}`,
    // A community's management company (Greystar etc.), like the Won build.
    management_company: property && company && property.toLowerCase() !== company.toLowerCase() ? company : null,
  };
  let { data, error } = await admin.from("brands").insert(row).select(COLS).single();
  // The lifecycle label must never cost the record (older enum without it).
  if (error && /engagement_type|enum/i.test(error.message)) {
    delete row.engagement_type;
    ({ data, error } = await admin.from("brands").insert(row).select(COLS).single());
  }
  if (error || !data) throw new Error(`Couldn't make the client record: ${error?.message ?? "no row returned"}`);
  await admin.from("brand_activity_log").insert({
    brand_id: (data as IntakeBrandRow).id,
    event_type: "created_from_deal",
    metadata: { monday_deal_id: deal.id, stage: deal.stage, reason: "brand_intake" },
  });
  return data as IntakeBrandRow;
}

export type CardIntake = "none" | "sent" | "in";

/** Brand intake state for the pipeline board's late-stage cards (Proposal
 *  Sent, Negotiation, recent Won), keyed by deal id. Cards for established
 *  clients get no entry (nothing to ask for). One read of the brands table,
 *  one of the activity log. */
export async function intakeForCards(
  cards: Array<{ id: string; stage: string; company: string; property: string }>
): Promise<Record<string, CardIntake>> {
  const late = cards.filter((c) => isLateStage(c.stage));
  if (!late.length) return {};
  const admin = createSupabaseAdminClient();
  const { data } = await admin.from("brands").select(COLS).order("created_at", { ascending: true }).limit(5000);
  const brands = (data ?? []) as IntakeBrandRow[];
  const byDeal = new Map<string, IntakeBrandRow>();
  const byName = new Map<string, IntakeBrandRow>();
  for (const b of brands) {
    if (b.source_deal_id && !byDeal.has(b.source_deal_id)) byDeal.set(b.source_deal_id, b);
    const k = nameKey(b.business_name);
    if (k && !byName.has(k)) byName.set(k, b);
  }
  const found = new Map<string, { brand: IntakeBrandRow; linked: boolean } | null>();
  for (const c of late) {
    const linked = byDeal.get(c.id);
    const named = byName.get(nameKey(dealClientName(c)));
    found.set(c.id, linked ? { brand: linked, linked: true } : named ? { brand: named, linked: false } : null);
  }
  const received = await intakeReceivedAt(
    admin,
    Array.from(found.values()).flatMap((f) => (f ? [f.brand.id] : []))
  );
  const out: Record<string, CardIntake> = {};
  for (const c of late) {
    const f = found.get(c.id) ?? null;
    const s = intakeStateFor(dealClientName(c), null, f, f ? received.get(f.brand.id) ?? null : null);
    if (s.receivedAt) out[c.id] = "in";
    else if (s.onFile) continue;
    else out[c.id] = s.sentAt ? "sent" : "none";
  }
  return out;
}

/** After a client accepts a proposal: should the share page offer them the
 *  brand form? Yes unless their intake is already in (or they're an
 *  established client with their brand on file). Read-only. */
export async function brandFormNeededForProposal(p: {
  status: string;
  deal_id: string | null;
  client_brand_id: string | null;
  client_name: string | null;
}): Promise<boolean> {
  if (p.status !== "accepted" || !p.deal_id) return false;
  const admin = createSupabaseAdminClient();
  let found = await findBrandForDeal(admin, p.deal_id, p.client_name ?? "");
  if (!found && p.client_brand_id) {
    const { data } = await admin.from("brands").select(COLS).eq("id", p.client_brand_id).maybeSingle();
    if (data) found = { brand: data as IntakeBrandRow, linked: false };
  }
  if (!found) return true;
  const received = (await intakeReceivedAt(admin, [found.brand.id])).get(found.brand.id) ?? null;
  return !intakeStateFor(p.client_name ?? "", null, found, received).onFile;
}
