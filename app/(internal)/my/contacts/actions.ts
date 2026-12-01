"use server";

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { fetchContactDetail, setContactField, createContact, CONTACT_OPTIONS, type ContactField, type ContactDetail } from "@/lib/monday/contacts";

export type ContactResult = { ok: true } | { ok: false; error: string };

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

export async function loadContactDetail(id: string): Promise<{ ok: true; contact: ContactDetail } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to contacts." };
  if (!/^\d+$/.test(id)) return { ok: false, error: "Invalid contact." };
  try {
    const contact = await fetchContactDetail(id);
    if (!contact) return { ok: false, error: "Contact not found." };
    return { ok: true, contact };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't load the contact." };
  }
}

const OPTION_FIELDS: Partial<Record<ContactField, readonly string[]>> = {
  type: CONTACT_OPTIONS.type,
  vertical: CONTACT_OPTIONS.vertical,
};

export async function saveContactField(id: string, field: ContactField, value: unknown): Promise<ContactResult> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to edit contacts." };
  if (!/^\d+$/.test(id)) return { ok: false, error: "Invalid contact." };

  const allowed = OPTION_FIELDS[field];
  if (allowed && value && !allowed.includes(String(value))) return { ok: false, error: "That value isn't an option on the board." };
  if (field === "owner" && (!Array.isArray(value) || !value.every((v) => /^\d+$/.test(String(v))))) return { ok: false, error: "Pick a valid team member." };
  if (field === "name" && !String(value ?? "").trim()) return { ok: false, error: "A contact needs a name." };

  try {
    await setContactField(id, field, value);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't save — try again." };
  }
}

export async function createContactRecord(values: Partial<Record<ContactField, unknown>>): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return { ok: false, error: "Your session expired — refresh and sign in again." };
  if (!(await isSales(user.email ?? null))) return { ok: false, error: "You don't have access to add contacts." };
  if (!String(values.name ?? "").trim()) return { ok: false, error: "A contact needs a name." };
  for (const [field, opts] of Object.entries(OPTION_FIELDS)) {
    const v = values[field as ContactField];
    if (v && opts && !opts.includes(String(v))) return { ok: false, error: `${field} isn't a valid option.` };
  }
  if (values.owner !== undefined && (!Array.isArray(values.owner) || !values.owner.every((v) => /^\d+$/.test(String(v))))) return { ok: false, error: "Pick a valid team member." };
  try {
    const id = await createContact(values);
    return { ok: true, id };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't create the contact — try again." };
  }
}
