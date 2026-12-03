// POST /api/creator/handoff
//
// The editor handoff from the Creator tool. Takes the picked deliverables (with
// per-deliverable Creator Post-Shoot Notes built by lib/creator/handoff.ts) plus
// the Dropbox link, and forwards them to the Brief tool's /api/creator-handoff,
// which fills the brief's Editor Direction tab and returns a deep-link the
// creator opens to review and Sync to Monday.
//
// The HUB_BRIEF_API_TOKEN stays server-side (same shared secret used to READ
// briefs in lib/briefs/fetch.ts). Signed-in team members only.
//
// NOTE: the exact request/response contract of the Brief-tool endpoint is being
// finalized in the sg-brief-tool repo; this matches the proposed shape and is
// the single place to reconcile if a field name changes.

import { NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type HandoffDeliverable = {
  subitem_id?: string | null;
  type: string;
  creator_notes: string;
  suggested_audio?: string | null;
  edit_features?: string | null;
};

type Body = {
  projectId?: string; // monday All Projects item id the brief is tied to
  dropboxLink?: string;
  editDirection?: string | null;
  deliverables?: HandoffDeliverable[];
};

export async function POST(request: Request) {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user || !isEmailAllowed(user.email ?? undefined)) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Body;
  const projectId = String(body.projectId ?? "").trim();
  const dropboxLink = String(body.dropboxLink ?? "").trim();
  const deliverables = Array.isArray(body.deliverables) ? body.deliverables : [];
  if (!projectId || deliverables.length === 0) {
    return NextResponse.json({ error: "Pick at least one deliverable to hand off." }, { status: 400 });
  }

  const base = (process.env.BRIEF_TOOL_URL ?? "https://briefs.surroundingsgroup.com").replace(/\/$/, "");
  const token = process.env.HUB_BRIEF_API_TOKEN;
  if (!token) {
    return NextResponse.json({ error: "The Brief tool connection is not configured." }, { status: 503 });
  }

  try {
    const res = await fetch(`${base}/api/creator-handoff`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        monday_project_id: projectId,
        dropbox_link: dropboxLink,
        edit_direction: body.editDirection ?? undefined,
        deliverables: deliverables.map((d) => ({
          subitem_id: d.subitem_id ?? undefined,
          type: d.type,
          creator_notes: d.creator_notes,
          suggested_audio: d.suggested_audio ?? undefined,
          edit_features: d.edit_features ?? undefined,
        })),
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; editor_direction_url?: string; error?: string };
    if (!res.ok || !data.ok) {
      return NextResponse.json({ error: data.error ?? `Brief tool returned HTTP ${res.status}.` }, { status: 502 });
    }
    return NextResponse.json({ ok: true, editorDirectionUrl: data.editor_direction_url ?? null });
  } catch (e) {
    return NextResponse.json({ error: `Could not reach the Brief tool: ${(e as Error).message}` }, { status: 502 });
  }
}
