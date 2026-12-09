// POST a receipt (photo/PDF) or a Google Maps route screenshot; returns what
// Claude read off it so the expense form can fill itself in. Signed-in team
// members only. The form compresses photos first, so uploads stay well under
// Vercel's 4.5 MB request limit.

import { NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { scanReceipt, signScan, SCAN_IMAGE_TYPES } from "@/lib/expense/scan";
import { todayEastern } from "@/lib/expense/policy";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_BYTES = 4 * 1024 * 1024;

export async function POST(req: Request) {
  const user = await currentUser(createSupabaseServerClient());
  if (!user) return NextResponse.json({ ok: false, error: "Your session expired. Refresh and sign in again." }, { status: 401 });

  let file: File | null = null;
  try {
    const fd = await req.formData();
    const f = fd.get("file");
    file = f instanceof File ? f : null;
  } catch {
    file = null;
  }
  if (!file || file.size === 0) return NextResponse.json({ ok: false, error: "No file received." }, { status: 400 });
  if (file.size > MAX_BYTES) return NextResponse.json({ ok: false, error: "That file is over 4 MB. Upload a photo or screenshot instead." }, { status: 413 });

  const type = file.type || "";
  const supported = type === "application/pdf" || (SCAN_IMAGE_TYPES as readonly string[]).includes(type);
  if (!supported) return NextResponse.json({ ok: false, error: "That file type can't be read. Use a JPG, PNG or PDF." }, { status: 415 });

  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const scan = await scanReceipt(bytes, type, todayEastern());
    return NextResponse.json({ ok: true, scan, sig: signScan(scan, bytes) });
  } catch (e) {
    console.error(`[expense-scan] ${(e as Error).message}`);
    return NextResponse.json({ ok: false, error: "Couldn't read that one. Fill in the details below." }, { status: 502 });
  }
}
