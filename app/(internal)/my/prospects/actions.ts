"use server";

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { fetchProspectDetail, setProspectField, convertProspectToDeal, createProspect, PROSPECT_OPTIONS, type ProspectField, type ProspectDetail } from "@/lib/monday/prospects";

export type ProspectResult = { ok: true } | { ok: false; error: string };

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
