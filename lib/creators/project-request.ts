// "Request a project" from the Creator availability widget. The Brief tool owns
// the project-request pipeline (brief, All Projects item, client-board mirror,
// Chat card, AM notice), so the hub sends the form to its bridge
// (/api/hub/project-request, bearer HUB_BRIEF_API_TOKEN), the same way the deal
// drawer's availability request does (lib/deals/availability.ts).

export type CreatorProjectRequest = {
  client: string;
  projectType: string;
  projectName: string;
  date1: string; // YYYY-MM-DD, the day picked in the widget
  date2: string; // optional backup date
  preferredTime: string;
  duration: string;
  creators: string;
  location: string;
  pocName: string;
  pocEmail: string;
  pocPhone: string;
  notes: string;
};

export type CreatorProjectRequestResult =
  | { ok: true; briefUrl: string | null; projectUrl: string | null }
  | { ok: false; error: string };

export function briefToolBase(): string {
  return (process.env.BRIEF_TOOL_URL ?? "https://briefs.surroundingsgroup.com").replace(/\/$/, "");
}

export async function sendCreatorProjectRequest(
  p: CreatorProjectRequest & { requestedBy: string; requestedByEmail: string },
  opts: { dry?: boolean } = {}
): Promise<CreatorProjectRequestResult> {
  const token = process.env.HUB_BRIEF_API_TOKEN;
  if (!token) return { ok: false, error: "The Brief tool connection isn't configured (HUB_BRIEF_API_TOKEN)." };
  try {
    const res = await fetch(`${briefToolBase()}/api/hub/project-request${opts.dry ? "?dry=1" : ""}`, {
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
