"use server";

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isSalesEmail } from "@/lib/sales-access";
import { fetchContacts } from "@/lib/monday/contacts";
import { setDealStage, setDealField, setDealClientParent, fetchDealDetail, createDeal, fetchDealActivity, logDealActivity, postDealUpdate, notifyUserOnDeal, loadPipelineDeals, fetchUserIdByEmail, activateIntakeDeal, fetchWebsiteIntake, PIPELINE_STAGES, CREATE_STAGES, DEAL_OPTIONS, ACTIVITY_KINDS, type DealField, type DealDetail, type DealActivity, type ActivityKind } from "@/lib/monday/pipeline-board";
import { fetchAllTeamMembers } from "@/lib/monday/teams";
import { fetchContactDetail } from "@/lib/monday/contacts";
import { fetchDealReplyStatus, resolveOwnerEmails, dealBrandName, type DealReplyStatus } from "@/lib/deals/email-status";
import { sendAvailabilityRequest, AVAIL_PROJECT_TYPES, AVAIL_DURATIONS, AVAIL_TIMES, AVAIL_CREATORS, type AvailabilityRequest } from "@/lib/deals/availability";

const LEADERSHIP = ["billy@surroundingsgroup.com", "justin@surroundingsgroup.com"];

export type MoveResult = { ok: true } | { ok: false; error: string };

async function isSales(email: string | null): Promise<boolean> {
  return isSalesEmail(email);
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

export async function loadDealDetail(dealId: string): Promise<{ ok: true; deal: DealDetail; canApprove: boolean } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to deals." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };
  try {
    const deal = await fetchDealDetail(dealId);
    if (!deal) return { ok: false, error: "Deal not found." };
    // canApprove: leadership may approve an owned deal out of Deal Intake.
    return { ok: true, deal, canApprove: LEADERSHIP.includes((user.email ?? "").toLowerCase()) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load the deal." };
  }
}

const OPTION_FIELDS: Partial<Record<DealField, readonly string[]>> = {
  stage: DEAL_OPTIONS.stage,
  dealType: DEAL_OPTIONS.dealType,
  leadSource: DEAL_OPTIONS.leadSource,
  vertical: DEAL_OPTIONS.vertical,
  verticalType: DEAL_OPTIONS.verticalType,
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
  if (field === "name" && (typeof value !== "string" || !value.trim() || value.length > 255)) {
    return { ok: false, error: "A deal needs a name (max 255 characters)." };
  }

  try {
    await setDealField(dealId, field, value);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't save — try again." };
  }
}

/** Save the client (serviced community) and management company together — the
 *  Company + Property columns in one write. Used by the deal drawer when the two
 *  move at once (adding/removing a management company). */
export async function saveDealClientParent(dealId: string, company: string, property: string): Promise<MoveResult> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to edit deals." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };
  if (typeof company !== "string" || typeof property !== "string") return { ok: false, error: "Invalid value." };
  try {
    await setDealClientParent(dealId, company.trim().slice(0, 160), property.trim().slice(0, 160));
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

// Who travel-quote requests route to. One place to change if a dedicated
// travel/ops coordinator takes it over.
const TRAVEL_OWNER = "Justin Tarr";

export type TravelQuoteRequest = {
  destination: string;
  dates: string;
  travelers: string;
  departFrom: string;
  nightsBefore: string;
  nightsAfter: string;
  onboard: string;
  toPrice: string;
  notes: string;
};

// Request a travel quote on a deal: posts a structured update to the deal's
// Monday thread (where these already live), tags the deal "Travel Quote", and
// pings the travel owner. Keeps the whole request attached to the deal.
export async function requestTravelQuote(
  dealId: string,
  d: TravelQuoteRequest,
  currentService: string[]
): Promise<{ ok: true } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to request travel." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };
  const t = (s: string) => (s ?? "").trim().slice(0, 300);
  if (!t(d.destination) && !t(d.dates) && !t(d.travelers)) {
    return { ok: false, error: "Add at least the destination, dates, or who's traveling." };
  }
  try {
    const rep = await repName(user.email ?? null);
    const lodging = t(d.nightsBefore) || t(d.nightsAfter) ? `Lodging: ${t(d.nightsBefore) || "0"} night(s) before, ${t(d.nightsAfter) || "0"} after` : "";
    const lines = [
      "TRAVEL QUOTE REQUESTED",
      t(d.destination) && `Destination / vessel: ${t(d.destination)}`,
      t(d.dates) && `Shoot date(s): ${t(d.dates)}`,
      t(d.travelers) && `Traveling: ${t(d.travelers)}`,
      t(d.departFrom) && `Departing from: ${t(d.departFrom)}`,
      lodging,
      t(d.onboard) && `Onboard stay: ${t(d.onboard)}`,
      t(d.toPrice) && `Price specifically: ${t(d.toPrice)}`,
      t(d.notes) && `Notes: ${t(d.notes)}`,
      rep ? `\n↳ ${rep}` : "",
    ].filter(Boolean);
    await postDealUpdate(dealId, lines.join("\n"));
    // Tag the deal as needing a travel quote (merge — never clobber existing).
    const svc = Array.from(new Set([...(Array.isArray(currentService) ? currentService : []), "Travel Quote"]));
    await setDealField(dealId, "service", svc);
    // Best-effort ping to the travel owner — never fails the request.
    try {
      const owner = (await fetchAllTeamMembers()).find((m) => m.name.toLowerCase() === TRAVEL_OWNER.toLowerCase());
      if (owner) await notifyUserOnDeal(owner.id, dealId, `Travel quote requested by ${rep || "a rep"}${t(d.destination) ? ` — ${t(d.destination)}` : ""}`);
    } catch {
      /* notification is a bonus, not required */
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "Couldn't send the travel request — try again." };
  }
}

// ── Deal Intake: claim a new lead, or approve a rep's deal into the pipeline ───
// Every new deal lands in Monday's Deal Intake group. An UNCLAIMED one (website
// leads arrive with no owner) can be claimed by anyone in sales: it becomes
// theirs and goes straight to Active Deals. One that already HAS an owner (a deal
// a rep created) keeps the approval step: leadership approves it in.

export type ClaimResult =
  | { ok: true; ownerIds: string[]; ownerNames: string[]; stage: string; claimed: boolean }
  | { ok: false; error: string };

export async function claimDeal(dealId: string): Promise<ClaimResult> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  const email = (user.email ?? "").toLowerCase();
  if (!(await isSales(email))) return { ok: false, error: "You don't have access to deals." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };

  try {
    const deal = await fetchDealDetail(dealId);
    if (!deal) return { ok: false, error: "Deal not found." };
    const stage = (PIPELINE_STAGES as readonly string[]).includes(deal.stage) ? deal.stage : "Discovery Set";
    if (!deal.inIntake) {
      return { ok: true, ownerIds: deal.ownerIds, ownerNames: deal.ownerNames, stage: deal.stage || stage, claimed: false };
    }
    if (deal.stage === "Won" || deal.stage === "Lost") return { ok: false, error: "This deal is already closed." };

    const leadership = LEADERSHIP.includes(email);
    const name = await repName(email);
    let ownerIds = deal.ownerIds;
    let ownerNames = deal.ownerNames;
    let claimed = false;

    if (!ownerIds.length) {
      const me = await fetchUserIdByEmail(email);
      if (!me) return { ok: false, error: "Couldn't find your Monday account to assign you." };
      ownerIds = [me.id];
      ownerNames = [name || me.name];
      claimed = true;
    } else if (!leadership) {
      return { ok: false, error: "This deal already has an owner — Billy or Justin approves it into the pipeline." };
    }

    await activateIntakeDeal(dealId, {
      ownerIds: claimed ? ownerIds : undefined,
      stage: stage !== deal.stage ? stage : undefined,
    });
    // Leave a trail on the deal's activity log (best-effort, never fails the claim).
    await logDealActivity(dealId, "Note", claimed ? "Claimed from Deal Intake — now in the active pipeline." : "Approved from Deal Intake into the active pipeline.", name).catch(() => {});
    return { ok: true, ownerIds, ownerNames, stage, claimed };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "Couldn't move the deal — try again." };
  }
}

// ── Availability request: check the team's dates before the deal is signed ────
// Sends a pre-close project request through the Brief tool (same path as its
// /availability/<deal> page): the project lands on All Projects as
// "🔒 Not Sold Yet", production gets the Chat card, and the deal is marked
// "Availability requested ✓" with a link to the project.

// Pre-fill for the drawer's availability form from what the deal already holds:
// the website form's note (timing, shoot time, contact, boat, refs), the Project
// Location column, and the linked contact. The drawer only fills blank fields.
export async function loadAvailabilityPrefill(
  dealId: string
): Promise<{ ok: true; prefill: Partial<AvailabilityRequest>; fromForm: boolean } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!(await isSales(user?.email ?? null))) return { ok: false, error: "No access." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };
  try {
    const [deal, intake] = await Promise.all([fetchDealDetail(dealId), fetchWebsiteIntake(dealId).catch(() => null)]);
    if (!deal) return { ok: false, error: "Deal not found." };
    const f = intake ?? {};
    const contact = deal.primaryContactId ? await fetchContactDetail(deal.primaryContactId).catch(() => null) : null;

    // "Flexible, date: 2026-12-10" → "Flexible, preferred date Thu, Dec 10, 2026"
    const timing = (f.timing ?? "").replace(/date:\s*(\d{4}-\d{2}-\d{2})/i, (_m, iso: string) => {
      const d = new Date(`${iso}T12:00:00`);
      return Number.isNaN(d.getTime())
        ? `preferred date ${iso}`
        : `preferred date ${d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" })}`;
    });
    // The listing form's shoot times: AM · Midday · PM · Your best option.
    const shoot = (f["shoot time"] ?? "").trim();
    const timeMap: Record<string, string> = { am: "Morning (8am–12pm)", pm: "Afternoon (12pm–5pm)", "your best option": "No preference" };
    const preferredTime = timeMap[shoot.toLowerCase()] ?? "";
    const when = [timing, shoot && !preferredTime ? `${shoot.toLowerCase()} shoot` : ""].filter(Boolean).join(" · ");

    const notes = [
      f.boat ? `Boat: ${f.boat}` : "",
      f["photos / refs"] ? `Photos / refs: ${f["photos / refs"]}` : "",
      f.notes ? `Client notes: ${f.notes}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const prefill: Partial<AvailabilityRequest> = {
      when,
      preferredTime,
      location: deal.projectLocation || f.location || deal.property || "",
      pocName: (f.name ?? "").replace(/\s*\([^)]*\)\s*$/, "").trim() || contact?.name || deal.primaryContactName || "",
      pocEmail: f.email || contact?.email || "",
      pocPhone: f.phone || contact?.phone || "",
      notes,
    };
    return { ok: true, prefill, fromForm: !!intake };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "Couldn't read the deal." };
  }
}

export async function requestAvailability(
  dealId: string,
  d: AvailabilityRequest
): Promise<{ ok: true; projectUrl: string | null; briefUrl: string | null } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to deals." };
  if (!/^\d+$/.test(dealId)) return { ok: false, error: "Invalid deal." };

  const t = (s: unknown, max = 300) => String(s ?? "").trim().slice(0, max);
  const pick = (v: string, list: readonly string[], fallback: string) => (list.includes(v) ? v : fallback);
  const req: AvailabilityRequest = {
    projectType: t(d.projectType),
    projectName: t(d.projectName, 160),
    when: t(d.when, 1000),
    preferredTime: pick(t(d.preferredTime), AVAIL_TIMES, "No preference"),
    duration: pick(t(d.duration), AVAIL_DURATIONS, "TBD"),
    creators: pick(t(d.creators), AVAIL_CREATORS, ""),
    location: t(d.location, 200),
    pocName: t(d.pocName, 120),
    pocEmail: t(d.pocEmail, 160),
    pocPhone: t(d.pocPhone, 60),
    notes: t(d.notes, 1500),
  };
  if (!(AVAIL_PROJECT_TYPES as readonly string[]).includes(req.projectType)) return { ok: false, error: "Pick a project type." };
  if (!req.projectName) return { ok: false, error: "Add a project name." };
  if (!req.when) return { ok: false, error: "Say when the client is hoping to shoot (dates, window, or how flexible)." };
  if (req.projectType !== "Edit Request" && !req.location) return { ok: false, error: "Add the location." };

  try {
    const deal = await fetchDealDetail(dealId);
    if (!deal) return { ok: false, error: "Deal not found." };
    if (deal.stage === "Won") return { ok: false, error: "This deal is already Won — start the project from the handoff instead." };

    // POC: fall back to the deal's linked contact for any blank detail.
    if (deal.primaryContactId && (!req.pocName || !req.pocEmail || !req.pocPhone)) {
      const c = await fetchContactDetail(deal.primaryContactId).catch(() => null);
      if (c && (!req.pocName || req.pocName === c.name)) {
        req.pocName = req.pocName || c.name;
        req.pocEmail = req.pocEmail || c.email;
        req.pocPhone = req.pocPhone || c.phone;
      }
    }
    if (!req.pocName) return { ok: false, error: "Add the client's point of contact." };

    // Client identity = Property when set, else Company (matches the Won mirror).
    const client = (deal.property || deal.company || deal.name.split("|")[0]).trim();
    const r = await sendAvailabilityRequest({ ...req, dealId, client, requestedBy: await repName(user.email ?? null) });
    if (!r.ok) return r;
    return { ok: true, projectUrl: r.projectUrl, briefUrl: r.briefUrl };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "Couldn't send the availability request — try again." };
  }
}

// Contacts (the people directory) for the deal's POC picker.
export async function loadContactOptions(): Promise<{ ok: true; contacts: { id: string; name: string; company: string }[] } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!(await isSales(user?.email ?? null))) return { ok: false, error: "No access." };
  const rows = await fetchContacts().catch(() => null);
  if (!rows) return { ok: false, error: "Couldn't load contacts." };
  return {
    ok: true,
    contacts: rows.map((r) => ({ id: r.id, name: r.name, company: r.company })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

// Existing clients from the brands database, for the deal's client picker — so a
// deal ties back to the real client (exact name) instead of loose free text.
export async function loadClientNames(): Promise<{ ok: true; clients: { name: string; type: string }[] } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!(await isSales(user?.email ?? null))) return { ok: false, error: "No access." };
  const { data, error } = await supabase.from("brands").select("business_name, engagement_type").order("business_name", { ascending: true });
  if (error) return { ok: false, error: "Couldn't load clients." };
  const seen = new Set<string>();
  const clients: { name: string; type: string }[] = [];
  for (const b of data ?? []) {
    const name = ((b.business_name as string) ?? "").trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    clients.push({ name, type: ((b.engagement_type as string) ?? "").trim() });
  }
  return { ok: true, clients };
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
