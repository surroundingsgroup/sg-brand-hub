"use server";

// "Request a project" in the Creator availability widget (My Surroundings).
// Anyone on the team can file one, the same as the Brief tool's New Project
// Request form; it lands through the Brief tool so the brief, the All Projects
// item, the Chat card and the AM notice all match a request made there.

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";
import { repName } from "@/lib/team/rep-name";
import { AVAIL_CREATORS, AVAIL_DURATIONS, AVAIL_PROJECT_TYPES, AVAIL_TIMES } from "@/lib/deals/availability";
import { sendCreatorProjectRequest, type CreatorProjectRequest, type CreatorProjectRequestResult } from "@/lib/creators/project-request";

export type RequestClient = {
  name: string;
  am: string;
  pocName: string;
  pocEmail: string;
  pocPhone: string;
};

async function teamUser() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  return { supabase, user: user?.email && isEmailAllowed(user.email) ? user : null };
}

/** Clients for the form's picker, with the contact on file to prefill. */
export async function loadRequestClients(): Promise<{ ok: true; clients: RequestClient[] } | { ok: false; error: string }> {
  const { supabase, user } = await teamUser();
  if (!user) return { ok: false, error: "Please sign in." };
  const { data, error } = await supabase
    .from("brands")
    .select("business_name, am, poc_name, poc_email, poc_num")
    .order("business_name", { ascending: true });
  if (error) return { ok: false, error: "Couldn't load clients." };
  const seen = new Set<string>();
  const clients: RequestClient[] = [];
  for (const b of (data ?? []) as Record<string, string | null>[]) {
    const name = (b.business_name ?? "").trim();
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    clients.push({ name, am: b.am ?? "", pocName: b.poc_name ?? "", pocEmail: b.poc_email ?? "", pocPhone: b.poc_num ?? "" });
  }
  return { ok: true, clients };
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export async function submitCreatorProjectRequest(input: CreatorProjectRequest): Promise<CreatorProjectRequestResult> {
  const { supabase, user } = await teamUser();
  if (!user?.email) return { ok: false, error: "Please sign in." };

  const t = (v: unknown, max = 500) => String(v ?? "").trim().slice(0, max);
  const pick = (v: string, list: readonly string[], fallback: string) => (list.includes(v) ? v : fallback);
  const req: CreatorProjectRequest = {
    client: t(input.client, 160),
    projectType: t(input.projectType, 60),
    projectName: t(input.projectName, 160),
    date1: t(input.date1, 10),
    date2: t(input.date2, 10),
    preferredTime: pick(t(input.preferredTime), AVAIL_TIMES, "No preference"),
    duration: pick(t(input.duration), AVAIL_DURATIONS, "TBD"),
    creators: pick(t(input.creators), AVAIL_CREATORS, ""),
    location: t(input.location, 200),
    pocName: t(input.pocName, 120),
    pocEmail: t(input.pocEmail, 160),
    pocPhone: t(input.pocPhone, 60),
    notes: t(input.notes, 2000),
  };
  if (!req.client) return { ok: false, error: "Pick the client." };
  if (!(AVAIL_PROJECT_TYPES as readonly string[]).includes(req.projectType)) return { ok: false, error: "Pick a project type." };
  if (!req.projectName) return { ok: false, error: "Add a project name." };
  if (!ISO.test(req.date1)) return { ok: false, error: "Pick the shoot date." };
  if (req.date2 && !ISO.test(req.date2)) return { ok: false, error: "The backup date isn't a date." };
  if (req.projectType !== "Edit Request" && !req.location) return { ok: false, error: "Add the location." };
  if (!req.pocName) return { ok: false, error: "Add the client's point of contact." };

  // Only real clients: the name has to match the client database.
  const { data: match } = await supabase.from("brands").select("business_name").ilike("business_name", req.client).limit(1);
  if (!match?.length) return { ok: false, error: "That client isn't in the client list. Pick one from the list." };
  req.client = String((match[0] as { business_name: string }).business_name).trim();

  try {
    return await sendCreatorProjectRequest({ ...req, requestedBy: await repName(user.email), requestedByEmail: user.email });
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message.slice(0, 200) : "Couldn't send the request. Try again." };
  }
}
