// POST /api/creator/resolve-folder  { projectId }
//
// Resolves the existing Dropbox project folder from the monday item's Dropbox
// Path column (text_mm7fcj2p). We never create project folders; if the path is
// missing or the folder is not found, we say so and the creator stops rather
// than guessing (handoff section 5). Signed-in team members only.

import { NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";
import { fetchCreatorProject } from "@/lib/creator/shoots";
import { resolveProjectFolder } from "@/lib/dropbox/client";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user || !isEmailAllowed(user.email ?? undefined)) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  const body = (await request.json().catch(() => ({}))) as { projectId?: string };
  const projectId = String(body.projectId ?? "").trim();
  if (!projectId) return NextResponse.json({ error: "Missing project." }, { status: 400 });

  const project = await fetchCreatorProject(projectId);
  if (!project) {
    return NextResponse.json({ ok: false, reason: "no_project", message: "That project could not be read from monday." }, { status: 200 });
  }

  const resolved = await resolveProjectFolder(project.dropboxPath);
  if (!resolved.ok) {
    const message =
      resolved.reason === "missing_path"
        ? "This project has no Dropbox Path set on monday, so there is nowhere to file the footage. Add the path on the monday item and try again."
        : resolved.reason === "not_found"
          ? `The Dropbox folder for this project was not found (${project.dropboxPath}). Check the path on the monday item.`
          : `Could not reach Dropbox to confirm the folder: ${resolved.detail ?? "unknown error"}.`;
    return NextResponse.json({ ok: false, reason: resolved.reason, message, dropboxPath: project.dropboxPath ?? null }, { status: 200 });
  }

  return NextResponse.json({
    ok: true,
    path: resolved.path,
    url: resolved.url,
    clientName: project.clientName,
    projectName: project.projectName,
  });
}
