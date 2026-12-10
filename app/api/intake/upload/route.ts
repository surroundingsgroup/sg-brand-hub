// POST /api/intake/upload
//
// Logo / reference uploads for a brand form that landed on an EXISTING client
// record (a tied link, or a general submission matched to its client). The
// form's normal path uploads with the public key, which the database only
// allows for a record created in the last 15 minutes; an existing record is
// older, so its logos would be refused. Here the submit's upload pass (an
// hour-long signed token from /api/intake) authorizes:
//   { token, step: "url", fileName, kind, index } → a one-time signed upload URL
//   { token, step: "row", path, fileName, kind, index } → saves the logo row
// The file itself goes straight to Storage (no size limit from this function).

import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { verifyUploadToken } from "@/lib/intake/link";

export const dynamic = "force-dynamic";

const BUCKET = "brand-logos";

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const brandId = verifyUploadToken(typeof body.token === "string" ? body.token : null);
  if (!brandId) return NextResponse.json({ error: "This upload link has expired. Please email your files to your account manager." }, { status: 403 });

  const kind = body.kind === "reference" ? "reference" : "logo";
  const index = Math.max(0, Math.min(500, Math.floor(Number(body.index) || 0)));
  const fileName = String(body.fileName ?? "").slice(0, 200).trim();
  if (!fileName) return NextResponse.json({ error: "Missing file name" }, { status: 400 });
  const admin = createSupabaseAdminClient();

  if (body.step === "url") {
    const safeName = fileName.replace(/\s+/g, "-").replace(/[^A-Za-z0-9._-]/g, "");
    const path = `${brandId}/${kind}/${Date.now()}-${index}-${safeName || "file"}`;
    const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
    if (error || !data) return NextResponse.json({ error: error?.message ?? "Could not start the upload" }, { status: 500 });
    return NextResponse.json({ path: data.path, signedToken: data.token });
  }

  if (body.step === "row") {
    const path = String(body.path ?? "");
    if (!path.startsWith(`${brandId}/${kind}/`) || path.includes("..")) {
      return NextResponse.json({ error: "That file isn't part of this upload" }, { status: 400 });
    }
    const { data: pub } = admin.storage.from(BUCKET).getPublicUrl(path);
    const { error } = await admin.from("brand_logos").insert({
      brand_id: brandId,
      file_name: fileName,
      file_path: path,
      public_url: pub.publicUrl,
      display_order: index,
      logo_type: kind === "reference" ? "reference" : null,
    });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown step" }, { status: 400 });
}
