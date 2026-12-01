import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// ── POST /my/request/draft ────────────────────────────────────────────────────
//
// The hub's native "New project request". Takes the client, raw notes (typed or
// dictated) and optional screenshots as multipart form data, uploads the
// screenshots to the shared Supabase "brief-attachments" bucket, then hands the
// lot to the Brief tool's AI brain (/api/hub/ai-intake) which drafts a full
// brief in the house voice. Returns { brief_id } so the form can open the
// AI-filled brief at briefs.surroundingsgroup.com/briefs/{id} to finish.

export async function POST(req: NextRequest) {
  // Must be a signed-in team member.
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user?.email) {
    return NextResponse.json({ error: "Please sign in." }, { status: 401 });
  }

  const base = (process.env.BRIEF_TOOL_URL ?? "https://briefs.surroundingsgroup.com").replace(/\/$/, "");
  const token = process.env.HUB_BRIEF_API_TOKEN;
  if (!token) {
    return NextResponse.json({ error: "The brief connection isn't configured yet." }, { status: 503 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }

  const brandId = String(form.get("brand_id") ?? "").trim();
  const notes = String(form.get("notes") ?? "").trim();
  const files = form.getAll("images").filter((f): f is File => f instanceof File && f.size > 0);

  if (!brandId) return NextResponse.json({ error: "Pick a client first." }, { status: 400 });
  if (!notes && files.length === 0) {
    return NextResponse.json({ error: "Add some notes or a screenshot first." }, { status: 400 });
  }

  // ── Upload screenshots to the shared brief-attachments bucket ──────────────
  const admin = createSupabaseAdminClient();
  const imageUrls: string[] = [];
  for (const file of files.slice(0, 8)) {
    if (!file.type.startsWith("image/")) continue;
    const safe = (file.name || "shot.png").replace(/[^a-zA-Z0-9._\-() ]/g, "_");
    const path = `ai-intake/${Date.now()}_${Math.random().toString(36).slice(2, 8)}_${safe}`;
    const buf = Buffer.from(await file.arrayBuffer());
    const { error } = await admin.storage
      .from("brief-attachments")
      .upload(path, buf, { contentType: file.type || "image/png", upsert: false });
    if (error) {
      return NextResponse.json({ error: `Couldn't upload a screenshot: ${error.message}` }, { status: 500 });
    }
    const { data } = admin.storage.from("brief-attachments").getPublicUrl(path);
    imageUrls.push(data.publicUrl);
  }

  // ── Hand off to the Brief tool's AI brain ──────────────────────────────────
  try {
    const res = await fetch(new URL("/api/hub/ai-intake", base).toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ brand_id: brandId, notes, image_urls: imageUrls }),
    });
    const data = (await res.json().catch(() => ({}))) as { brief_id?: string; error?: string };
    if (!res.ok || !data.brief_id) {
      return NextResponse.json({ error: data.error || "The brief couldn't be drafted. Try again." }, { status: 502 });
    }
    return NextResponse.json({ ok: true, brief_id: data.brief_id, brief_url: `${base}/briefs/${data.brief_id}` });
  } catch (e) {
    return NextResponse.json({ error: `Couldn't reach the brief tool: ${(e as Error).message}` }, { status: 502 });
  }
}
