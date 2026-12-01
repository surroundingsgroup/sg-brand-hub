"use server";

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { setDealStage, setDealField, fetchDealDetail, createDeal, fetchDealActivity, logDealActivity, loadPipelineDeals, PIPELINE_STAGES, CREATE_STAGES, DEAL_OPTIONS, ACTIVITY_KINDS, type DealField, type DealDetail, type DealActivity, type ActivityKind } from "@/lib/monday/pipeline-board";
import { fetchAllTeamMembers } from "@/lib/monday/teams";
import { fetchDealReplyStatus, resolveOwnerEmails, dealBrandName, type DealReplyStatus } from "@/lib/deals/email-status";

const LEADERSHIP = ["billy@surroundingsgroup.com", "justin@surroundingsgroup.com"];

export type MoveResult = { ok: true } | { ok: false; error: string };

async function isSales(email: string | null): Promise<boolean> {
  if (!email) return false;
  const e = email.toLowerCase();
  if (["billy@surroundingsgroup.com", "justin@surroundingsgroup.com"].includes(e)) return true;
  const supabase = createSupabaseServerClient();
  const { data } = await supabase.from("team_profiles").select("department, title").eq("email", e).maybeSingle();
  const dept = (data?.department ?? "").toLowerCase();
  const title = (data?.title ?? "").toLowerCase();
  return dept === "strategy" || dept === "sales" || /business development|sales|account executive/.test(title);
}

export async function moveDeal(dealId: string, toStage: string): Promise<MoveResult> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to move deals." };
  if (!(PIPELINE_STAGES as readonly string[]).includes(toStage)) return { ok: false, error: "That stage can't be set from the board." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };

  try {
    await setDealStage(dealId, toStage);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't update the deal — try again." };
  }
}

// ── Deal detail drawer: load + inline-edit any field (writes to Monday) ────────

export async function loadDealDetail(dealId: string): Promise<{ ok: true; deal: DealDetail } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to deals." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };
  try {
    const deal = await fetchDealDetail(dealId);
    if (!deal) return { ok: false, error: "Deal not found." };
    return { ok: true, deal };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load the deal." };
  }
}

const OPTION_FIELDS: Partial<Record<DealField, readonly string[]>> = {
  stage: DEAL_OPTIONS.stage,
  dealType: DEAL_OPTIONS.dealType,
  leadSource: DEAL_OPTIONS.leadSource,
  vertical: DEAL_OPTIONS.vertical,
  rank: DEAL_OPTIONS.rank,
  brand: DEAL_OPTIONS.brand,
  lostReason: DEAL_OPTIONS.lostReason,
};

/** The acting rep's display name, for stamping activity log entries. */
async function repName(email: string | null): Promise<string> {
  if (!email) return "";
  const supabase = createSupabaseServerClient();
  const { data } = await supabase.from("team_profiles").select("name").eq("email", email.toLowerCase()).maybeSingle();
  if (data?.name) return String(data.name);
  const local = email.split("@")[0] || "";
  return local ? local.charAt(0).toUpperCase() + local.slice(1) : "";
}

export async function loadTeamMembers(): Promise<{ ok: true; members: Array<{ id: string; name: string }> } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "No access." };
  try {
    const members = (await fetchAllTeamMembers()).map((m) => ({ id: m.id, name: m.name })).sort((a, b) => a.name.localeCompare(b.name));
    return { ok: true, members };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load the team." };
  }
}

export async function saveDealField(dealId: string, field: DealField, value: unknown): Promise<MoveResult> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to edit deals." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };

  const allowed = OPTION_FIELDS[field];
  if (allowed && value && !allowed.includes(String(value))) {
    return { ok: false, error: "That value isn't an option on the board." };
  }
  if (field === "service" && Array.isArray(value) && !value.every((v) => (DEAL_OPTIONS.service as readonly string[]).includes(String(v)))) {
    return { ok: false, error: "That service isn't an option on the board." };
  }
  if ((field === "value" || field === "prob") && (typeof value !== "number" || !Number.isFinite(value) || value < 0)) {
    return { ok: false, error: "Enter a valid number." };
  }
  if (field === "owner" && (!Array.isArray(value) || !value.every((v) => /^\d+$/.test(String(v))))) {
    return { ok: false, error: "Pick a valid team member." };
  }
  if (field === "nextStep" && typeof value === "string" && value.length > 500) {
    return { ok: false, error: "Keep the next step under 500 characters." };
  }
  if (field === "nextStepDate" && value && !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) {
    return { ok: false, error: "Enter a valid date." };
  }

  try {
    await setDealField(dealId, field, value);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't save — try again." };
  }
}

// ── Activity log: a deal's touch history (Monday item updates) ─────────────────

export async function loadDealActivity(dealId: string): Promise<{ ok: true; activity: DealActivity[] } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to deals." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };
  try {
    return { ok: true, activity: await fetchDealActivity(dealId) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load the activity." };
  }
}

// ── Deal reply tracker: client email status (did we reply, are we late?) ───────
// Reading a mailbox is sensitive, so this is scoped to the deal's own owner(s)
// and leadership — others get a gated:true note, not the threads.

export async function loadDealEmails(dealId: string): Promise<{ ok: true; status: DealReplyStatus } | { ok: false; error: string; gated?: boolean }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  const email = (user.email ?? "").toLowerCase();
  if (!(await isSales(email))) return { ok: false, error: "You don't have access to deals." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };
  try {
    const deal = await fetchDealDetail(dealId);
    if (!deal) return { ok: false, error: "Deal not found." };
    const { ownerEmails } = await resolveOwnerEmails(deal.ownerIds);
    const leadership = LEADERSHIP.includes(email);
    if (!leadership && !ownerEmails.includes(email)) {
      return { ok: false, gated: true, error: "Email tracking shows to the deal's owner and leadership." };
    }
    const status = await fetchDealReplyStatus({ ownerEmails, brandName: dealBrandName(deal.company, deal.name) });
    return { ok: true, status };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't check client emails." };
  }
}

// ── Reply radar: which of MY open deals is the client waiting on me to answer? ──
// Scoped to the viewer's own deals, so we impersonate only their mailbox. Gmail
// calls are chunked to stay under rate limits.
export type ReplyRadarItem = { id: string; label: string; waitingHours: number; subject: string };

export async function scanReplyRadar(): Promise<{ ok: true; items: ReplyRadarItem[]; scanned: number } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  const email = (user.email ?? "").toLowerCase();
  if (!(await isSales(email))) return { ok: false, error: "You don't have access to deals." };
  if (!/@surroundingsgroup\.com$/.test(email)) return { ok: false, error: "Reply radar needs a Surroundings mailbox." };

  try {
    const name = (await repName(email)).toLowerCase().trim();
    const data = await loadPipelineDeals();
    const mine = (data?.cards ?? [])
      .filter((c) => name && c.owners.some((o) => { const n = o.toLowerCase(); return n === name || n.includes(name) || name.includes(n); }))
      .slice(0, 24);

    const items: ReplyRadarItem[] = [];
    for (let i = 0; i < mine.length; i += 4) {
      const chunk = mine.slice(i, i + 4);
      const statuses = await Promise.all(
        chunk.map((c) => fetchDealReplyStatus({ ownerEmails: [email], brandName: dealBrandName(c.company, c.name), max: 5 }).then((s) => ({ c, s })))
      );
      for (const { c, s } of statuses) {
        if (s.awaitingReply && s.waitingHours != null) {
          items.push({ id: c.id, label: c.property || c.company || c.name, waitingHours: s.waitingHours, subject: s.threads.find((t) => t.awaiting)?.subject ?? "" });
        }
      }
    }
    items.sort((a, b) => b.waitingHours - a.waitingHours);
    return { ok: true, items, scanned: mine.length };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't scan your replies — try again." };
  }
}

export async function logActivity(dealId: string, kind: string, note: string): Promise<{ ok: true; entry: DealActivity } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to log activity." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };
  if (!(ACTIVITY_KINDS as readonly string[]).includes(kind)) return { ok: false, error: "Pick a valid activity type." };
  const clean = (note ?? "").trim();
  if (!clean) return { ok: false, error: "Add a quick note." };
  if (clean.length > 1000) return { ok: false, error: "Keep the note under 1000 characters." };
  try {
    const name = await repName(user.email ?? null);
    const entry = await logDealActivity(dealId, kind as ActivityKind, clean, name);
    return { ok: true, entry };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't log the activity — try again." };
  }
}

export async function createDealRecord(dealName: string, values: Partial<Record<DealField, unknown>>): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to add deals." };
  if (!String(dealName ?? "").trim()) return { ok: false, error: "A deal needs a name." };
  // Guard: a new deal can only start in an open stage — never Won/Lost.
  if (values.stage && !(CREATE_STAGES as readonly string[]).includes(String(values.stage))) {
    return { ok: false, error: "New deals can only start in an open stage." };
  }
  for (const [field, opts] of Object.entries(OPTION_FIELDS)) {
    if (field === "stage") continue; // validated above against CREATE_STAGES
    const v = values[field as DealField];
    if (v && opts && !opts.includes(String(v))) return { ok: false, error: `${field} isn't a valid option.` };
  }
  if (values.value !== undefined && (typeof values.value !== "number" || !Number.isFinite(values.value) || values.value < 0)) return { ok: false, error: "Enter a valid deal value." };
  if (values.owner !== undefined && (!Array.isArray(values.owner) || !values.owner.every((v) => /^\d+$/.test(String(v))))) return { ok: false, error: "Pick a valid team member." };
  try {
    const id = await createDeal(dealName, values);
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't create the deal — try again." };
  }
}
