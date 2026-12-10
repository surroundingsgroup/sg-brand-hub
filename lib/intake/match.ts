// Who a general brand-form submission belongs to.
//
// The tied link (/intake?t=…) already knows its client record. The general
// form (/intake, or an old /intake?deal_id=… link) doesn't, and used to make
// a new record every time: a second record next to the one the deal already
// had, invisible to the deal until someone merged them.
//
// So before saving, find the client:
//   1. an /intake?deal_id= link: that deal and its record;
//   2. a client record with the same business name (written any way), or one
//      at the same company email / website domain with a compatible name;
//   3. a deal whose contact emails from that domain (the Contacts board), or
//      whose client name matches, and that deal's record if it has one.
// A record still waiting on its brand info gets this submission's answers
// (empty fields only, like the tied link). One whose brand is already on file
// gets a new record flagged as a possible duplicate for the AM to merge, so
// nothing they've approved is changed without a person looking. A deal with
// no record yet gets the new record linked to it, so the Won build adopts it.
//
// Every step is best-effort: a failed lookup just means less matching, never
// a lost submission. Server-only.

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { fetchDealDetail, loadPipelineDeals, PIPELINE_STAGES, type DealDetail } from "@/lib/monday/pipeline-board";
import { findDealIdsByEmailDomain } from "@/lib/monday/contacts";
import { dealClientName, findBrandForDeal, intakeReceivedAt, type IntakeBrandRow } from "@/lib/intake/deal";
import { companyEmailDomain, nameKey, namesCompatible, sameName, siteDomain } from "@/lib/intake/names";

type Admin = ReturnType<typeof createSupabaseAdminClient>;

export type MatchBy = "deal_link" | "name" | "email_domain" | "website";

export type IntakeMatch = {
  /** The client record this submission belongs to. */
  brand: IntakeBrandRow | null;
  /** That record is still waiting on its brand info: fill it in. */
  waiting: boolean;
  dealId: string | null;
  deal: Pick<DealDetail, "id" | "name" | "stage" | "ownerIds"> | null;
  by: MatchBy | null;
  /** Looks related but not sure enough to merge: flag it for the AM. */
  possible: { id: string; name: string } | null;
};

/** How it was matched, in words (deal notes, the activity log). */
export function matchLabel(by: MatchBy | null): string {
  switch (by) {
    case "deal_link":
      return "their deal's form link";
    case "name":
      return "the business name";
    case "email_domain":
      return "their email address";
    case "website":
      return "their website";
    default:
      return "";
  }
}

type RecRow = IntakeBrandRow & { website: string | null; submitter_email: string | null; poc_email: string | null };
const RCOLS =
  "id, business_name, status, engagement_type, source_deal_id, created_at, intake_sent_at, intake_sent_to, website, submitter_email, poc_email";

const DAY = 86_400_000;

/** Still waiting on its brand info: no client form and no team approval in,
 *  and not an established client (same rule as the deal drawer's "on file"). */
async function isWaiting(admin: Admin, b: IntakeBrandRow): Promise<boolean> {
  if ((await intakeReceivedAt(admin, [b.id])).has(b.id)) return false;
  const ageDays = b.created_at ? (Date.now() - new Date(b.created_at).getTime()) / DAY : 0;
  return !(b.status === "approved" && ageDays > 120 && !b.source_deal_id);
}

/** The deal a form is most likely about: an open deal first, then Won, newest first. */
function rankDeals<T extends { stage: string; createdAt?: string | null }>(deals: T[]): T[] {
  const open = (s: string) => (PIPELINE_STAGES as readonly string[]).includes(s);
  const score = (d: T) => (open(d.stage) ? 2 : d.stage === "Won" ? 1 : 0);
  return [...deals].sort((a, b) => score(b) - score(a) || String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
}

/** Of a contact's deals, the one this form is for: one whose client name fits,
 *  or the only client they have deals for. Lost deals don't count. */
function pickDeal(deals: DealDetail[], businessName: string): DealDetail | null {
  const live = deals.filter((d) => d.stage !== "Lost");
  if (!live.length) return null;
  const fits = live.filter((d) => namesCompatible(dealClientName(d), businessName));
  if (fits.length) return rankDeals(fits)[0];
  const clients = new Set(live.map((d) => nameKey(dealClientName(d)) || d.id));
  return clients.size === 1 ? rankDeals(live)[0] : null;
}

export async function matchIntake(
  admin: Admin,
  input: { businessName: string; submitterEmail: string; website?: string | null; dealId?: string | null }
): Promise<IntakeMatch> {
  const name = input.businessName.trim();
  const emailDom = companyEmailDomain(input.submitterEmail);
  const webDom = siteDomain(input.website);
  const domains = Array.from(new Set([emailDom, webDom].filter((d): d is string => !!d)));
  let possible: IntakeMatch["possible"] = null;

  const result = async (
    brand: IntakeBrandRow | null,
    deal: DealDetail | null,
    by: MatchBy
  ): Promise<IntakeMatch> => {
    const dealId = deal?.id ?? brand?.source_deal_id ?? null;
    // A record linked to a deal: load the deal for its owners (who to tell).
    if (!deal && dealId && /^\d+$/.test(dealId)) deal = await fetchDealDetail(dealId).catch(() => null);
    return {
      brand,
      waiting: brand ? await isWaiting(admin, brand) : false,
      dealId,
      deal: deal ? { id: deal.id, name: deal.name, stage: deal.stage, ownerIds: deal.ownerIds } : null,
      by,
      possible,
    };
  };

  // 1. A deal's own link (/intake?deal_id=…): that deal and its record.
  const linkDeal = (input.dealId || "").trim();
  if (/^\d+$/.test(linkDeal)) {
    const deal = await fetchDealDetail(linkDeal).catch(() => null);
    const found = await findBrandForDeal(admin, linkDeal, deal ? dealClientName(deal) : name).catch(() => null);
    return result(found?.brand ?? null, deal, "deal_link");
  }

  // 2. A client record: same name, or same company domain with a fitting name.
  const { data } = await admin
    .from("brands")
    .select(RCOLS)
    .neq("status", "archived")
    .order("created_at", { ascending: true })
    .limit(5000);
  const rows = (data ?? []) as RecRow[];
  const named = rows.find((r) => sameName(r.business_name, name));
  if (named) return result(named, null, "name");
  if (domains.length) {
    const domainsOf = (r: RecRow) =>
      [siteDomain(r.website), companyEmailDomain(r.submitter_email), companyEmailDomain(r.poc_email)].filter(Boolean) as string[];
    const atDomain = rows.filter((r) => domainsOf(r).some((d) => domains.includes(d)));
    const fitting = atDomain.filter((r) => namesCompatible(r.business_name, name));
    const keys = new Set(fitting.map((r) => nameKey(r.business_name)));
    if (fitting.length && keys.size === 1) {
      const r = fitting[0];
      return result(r, null, emailDom && domainsOf(r).includes(emailDom) ? "email_domain" : "website");
    }
    // Same company, different name (another community under one management
    // company, or a sister brand): not the same record. Flag it, keep looking.
    if (atDomain.length) possible = { id: atDomain[0].id, name: atDomain[0].business_name };
  }
  const loose = rows.find((r) => namesCompatible(r.business_name, name));
  if (loose && !possible) possible = { id: loose.id, name: loose.business_name };

  // 3. A deal: by the contacts at their email / website domain…
  let deal: DealDetail | null = null;
  let by: MatchBy | null = null;
  for (const d of domains) {
    const ids = await findDealIdsByEmailDomain(d).catch(() => [] as string[]);
    if (!ids.length) continue;
    const details = (await Promise.all(ids.slice(0, 8).map((id) => fetchDealDetail(id).catch(() => null)))).filter(
      (x): x is DealDetail => !!x
    );
    const pick = pickDeal(details, name);
    if (pick) {
      deal = pick;
      by = d === emailDom ? "email_domain" : "website";
      break;
    }
  }
  // …or by the client name on an open or recently won deal (one client only).
  if (!deal && name) {
    const p = await loadPipelineDeals().catch(() => null);
    const cards = p ? [...p.cards, ...p.recentWon] : [];
    const same = cards.filter((c) => sameName(dealClientName(c), name));
    const pool = same.length ? same : cards.filter((c) => namesCompatible(dealClientName(c), name));
    const clients = new Set(pool.map((c) => nameKey(dealClientName(c))));
    if (pool.length && clients.size === 1) {
      const card = rankDeals(pool)[0];
      deal = await fetchDealDetail(card.id).catch(() => null);
      if (deal) by = "name";
    }
  }
  if (deal && by) {
    const found = await findBrandForDeal(admin, deal.id, dealClientName(deal)).catch(() => null);
    return result(found?.brand ?? null, deal, by);
  }

  return { brand: null, waiting: false, dealId: null, deal: null, by: null, possible };
}
