"use server";

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isSalesEmail } from "@/lib/sales-access";
import { fetchProspectDetail, setProspectField, convertProspectToDeal, createProspect, fetchProspectActivity, logProspectActivity, PROSPECT_OPTIONS, type ProspectField, type ProspectDetail } from "@/lib/monday/prospects";
import { ACTIVITY_KINDS, type ActivityKind, type DealActivity } from "@/lib/monday/pipeline-board";
import { repName } from "@/lib/team/rep-name";

export type ProspectResult = { ok: true } | { ok: false; error: string };

async function isSales(email: string | null): Promise<boolean> {
  return isSalesEmail(email);
}

export async function loadProspectDetail(id: string): Promise<{ ok: true; prospect: ProspectDetail } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to prospects." };
  if (!/^\d+$/.test(id)) return { ok: false, error: "Invalid prospect." };
  try {
    const prospect = await fetchProspectDetail(id);
    if (!prospect) return { ok: false, error: "Prospect not found." };
    return { ok: true, prospect };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load the prospect." };
  }
}

const OPTION_FIELDS: Partial<Record<ProspectField, readonly string[]>> = {
  status: PROSPECT_OPTIONS.status,
  leadSource: PROSPECT_OPTIONS.leadSource,
  type: PROSPECT_OPTIONS.type,
  vertical: PROSPECT_OPTIONS.vertical,
  touch: PROSPECT_OPTIONS.touch,
  initialTouch: PROSPECT_OPTIONS.initialTouch,
};

export async function saveProspectField(id: string, field: ProspectField, value: unknown): Promise<ProspectResult> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to edit prospects." };
  if (!/^\d+$/.test(id)) return { ok: false, error: "Invalid prospect." };

  const allowed = OPTION_FIELDS[field];
  if (allowed && value && !allowed.includes(String(value))) return { ok: false, error: "That value isn't an option on the board." };
  if (field === "owner" && (!Array.isArray(value) || !value.every((v) => /^\d+$/.test(String(v))))) return { ok: false, error: "Pick a valid team member." };
  if ((field === "lastTouch" || field === "nextStepDate") && value && !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return { ok: false, error: "That isn't a valid date." };
  if (field === "nextStep" && String(value ?? "").length > 500) return { ok: false, error: "Keep the next step under 500 characters." };

  try {
    await setProspectField(id, field, value);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't save — try again." };
  }
}

export async function convertProspect(id: string): Promise<ProspectResult> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to convert prospects." };
  if (!/^\d+$/.test(id)) return { ok: false, error: "Invalid prospect." };
  try {
    await convertProspectToDeal(id);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't convert — try again." };
  }
}

export async function createProspectRecord(company: string, values: Partial<Record<ProspectField, unknown>>): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to add prospects." };
  if (!String(company ?? "").trim()) return { ok: false, error: "A prospect needs a company name." };
  for (const [field, opts] of Object.entries(OPTION_FIELDS)) {
    const v = values[field as ProspectField];
    if (v && opts && !opts.includes(String(v))) return { ok: false, error: `${field} isn't a valid option.` };
  }
  if (values.owner !== undefined && (!Array.isArray(values.owner) || !values.owner.every((v) => /^\d+$/.test(String(v))))) return { ok: false, error: "Pick a valid team member." };
  try {
    const id = await createProspect(company, values);
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't create the prospect — try again." };
  }
}

// ── Activity: the prospect's touch history (its Monday updates) ───────────────

export async function loadProspectActivity(id: string): Promise<{ ok: true; activity: DealActivity[] } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to prospects." };
  if (!/^\d+$/.test(id)) return { ok: false, error: "Invalid prospect." };
  try {
    return { ok: true, activity: await fetchProspectActivity(id) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load the activity." };
  }
}

/** Log a touch, signed with the rep's name, and move Last touch to today. */
export async function logProspectTouch(id: string, kind: string, note: string): Promise<{ ok: true; entry: DealActivity; lastTouch: string | null } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to log activity." };
  if (!/^\d+$/.test(id)) return { ok: false, error: "Invalid prospect." };
  if (!(ACTIVITY_KINDS as readonly string[]).includes(kind)) return { ok: false, error: "Pick a valid activity type." };
  const clean = (note ?? "").trim();
  if (!clean) return { ok: false, error: "Add a quick note." };
  if (clean.length > 2000) return { ok: false, error: "Keep the note under 2000 characters." };
  try {
    const entry = await logProspectActivity(id, kind as ActivityKind, clean, await repName(user.email ?? null));
    // A logged touch is the last touch. Best-effort: the note is already saved.
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const lastTouch = await setProspectField(id, "lastTouch", today).then(() => today, () => null);
    return { ok: true, entry, lastTouch };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't log the activity — try again." };
  }
}
