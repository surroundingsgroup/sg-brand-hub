// Pre-close availability request, sent from the deal drawer. The Brief tool owns
// the project-request pipeline (brief + All Projects item flagged "🔒 Not Sold
// Yet" + Chat card + client-board mirror + write-back to the deal), so the hub
// calls its bridge (/api/hub/availability-request, bearer HUB_BRIEF_API_TOKEN)
// instead of rebuilding any of that here.

// Same lists the Brief tool's project-request form uses, so the request lands
// with values production already recognises.
export const AVAIL_PROJECT_TYPES = ["Professional Content Shoot", "Standard Listing", "Micro Content Shoot", "Edit Request", "Custom / Other"] as const;
export const AVAIL_DURATIONS = ["TBD", "Half Day (4hr)", "Full Day (8hr)", "2 Days", "3 Days"] as const;
export const AVAIL_TIMES = ["No preference", "Morning (8am–12pm)", "Afternoon (12pm–5pm)", "Evening (5pm+)", "Flexible"] as const;
export const AVAIL_CREATORS = ["1", "2", "3", "4", "5+"] as const;

export type AvailabilityRequest = {
  projectType: string;
  projectName: string;
  when: string; // the date window / flexibility — the heart of the request
  preferredTime: string;
  duration: string;
  creators: string;
  location: string;
  pocName: string;
  pocEmail: string;
  pocPhone: string;
  notes: string;
};

export type AvailabilityPayload = AvailabilityRequest & {
  dealId: string;
  client: string;
  requestedBy: string;
};

export type AvailabilityResult =
  | { ok: true; briefUrl: string | null; projectUrl: string | null }
  | { ok: false; error: string };

function briefBase(): string {
  return (process.env.BRIEF_TOOL_URL ?? "https://briefs.surroundingsgroup.com").replace(/\/$/, "");
}

export async function sendAvailabilityRequest(p: AvailabilityPayload, opts: { dry?: boolean } = {}): Promise<AvailabilityResult> {
  const token = process.env.HUB_BRIEF_API_TOKEN;
  if (!token) return { ok: false, error: "The Brief tool connection isn't configured (HUB_BRIEF_API_TOKEN)." };
  try {
    const res = await fetch(`${briefBase()}/api/hub/availability-request${opts.dry ? "?dry=1" : ""}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(p),
      cache: "no-store",
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string; briefUrl?: string | null; projectUrl?: string | null };
    if (!res.ok || body.error) return { ok: false, error: body.error || `Brief tool error (${res.status})` };
    return { ok: true, briefUrl: body.briefUrl ?? null, projectUrl: body.projectUrl ?? null };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't reach the Brief tool." };
  }
}
