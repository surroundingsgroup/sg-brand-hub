// POST /api/creator/complete
//
// Called once when a drop finishes. Posts the SINGLE monday update ("Raw
// footage uploaded" with counts and the folder link), ensures the empty
// Processed folder exists, and finalizes the creator_uploads row. Idempotent:
// a resumed tab that calls this again will not double-post, because the row
// carries monday_update_posted. Does NOT tag editors or touch the Brief tool
// (handoff section 6). Signed-in team members only.

import { NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";
import { postUpdate } from "@/lib/monday/client";
import { ensureProcessedFolder } from "@/lib/dropbox/client";
import { formatBytes } from "@/lib/creator/plan";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Body = {
  uploadId?: string;
  projectId?: string;
  folderPath?: string;
  folderUrl?: string | null;
  notes?: string | null;
  totals?: { uploadFiles?: number; uploadBytes?: number };
  folders?: { path: string; fileCount: number; bytes: number }[];
  skipped?: { relativePath: string; reason: string; bytes: number }[];
};

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function POST(request: Request) {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user || !isEmailAllowed(user.email ?? undefined)) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as Body;
  const uploadId = String(body.uploadId ?? "").trim();
  const projectId = String(body.projectId ?? "").trim();
  const folderPath = String(body.folderPath ?? "").trim();
  if (!uploadId || !projectId || !folderPath) {
    return NextResponse.json({ error: "Missing upload, project, or folder." }, { status: 400 });
  }

  // Load the row under RLS (own rows only) and confirm ownership.
  const { data: row, error: readErr } = await supabase
    .from("creator_uploads")
    .select("id, creator_email, monday_update_posted")
    .eq("id", uploadId)
    .maybeSingle();
  if (readErr) return NextResponse.json({ error: readErr.message }, { status: 500 });
  if (!row || (row.creator_email ?? "").toLowerCase() !== (user.email ?? "").toLowerCase()) {
    return NextResponse.json({ error: "Upload not found." }, { status: 404 });
  }
  if (row.monday_update_posted) {
    return NextResponse.json({ ok: true, alreadyPosted: true });
  }

  // Build the single monday update (plain, no em dashes or emoji).
  const files = body.totals?.uploadFiles ?? 0;
  const bytes = body.totals?.uploadBytes ?? 0;
  const folderLines = (body.folders ?? [])
    .filter((f) => f.fileCount > 0)
    .map((f) => `${esc(f.path)}: ${f.fileCount} ${f.fileCount === 1 ? "file" : "files"} (${formatBytes(f.bytes)})`);
  const skippedCount = (body.skipped ?? []).length;
  const lines = [
    "Raw footage uploaded.",
    `${files} ${files === 1 ? "file" : "files"}, ${formatBytes(bytes)} total.`,
    ...folderLines,
  ];
  if (skippedCount > 0) lines.push(`${skippedCount} ${skippedCount === 1 ? "clip or photo was" : "clips or photos were"} skipped (NG or deselected) and not uploaded.`);
  const linkLine = body.folderUrl
    ? `Dropbox: <a href="${esc(body.folderUrl)}">${esc(folderPath)}</a>`
    : `Dropbox: ${esc(folderPath)}`;
  const updateBody = lines.map(esc).join("<br>") + "<br>" + linkLine;

  try {
    await postUpdate({ itemId: projectId, body: updateBody });
  } catch (e) {
    return NextResponse.json({ error: `Could not post the monday update: ${(e as Error).message}` }, { status: 502 });
  }

  // Reserve Processed for Phase 2 (best-effort; never blocks completion).
  await ensureProcessedFolder(folderPath).catch(() => undefined);

  const { error: updErr } = await supabase
    .from("creator_uploads")
    .update({
      status: "done",
      monday_update_posted: true,
      finished_at: new Date().toISOString(),
      file_count: files,
      total_bytes: bytes,
      dropbox_path: folderPath,
      dropbox_url: body.folderUrl ?? null,
      notes: body.notes ?? null,
      skipped: body.skipped ?? [],
    })
    .eq("id", uploadId);
  if (updErr) return NextResponse.json({ error: updErr.message }, { status: 500 });

  return NextResponse.json({ ok: true });
}
