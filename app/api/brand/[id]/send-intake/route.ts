// POST /api/brand/[id]/send-intake
//
// From the client page's Brand intake tile: email the client their tied
// intake link (from the teammate who pressed Send; they're copied), or record
// that the link was copied to send another way. Stamps intake_sent_at /
// intake_sent_to so the hub can show "sent 3 days ago, nothing back yet".
//
// Body: { to: string, note: string }  — email it
//       { copied: true }              — the link was copied (first copy counts as sent)
// Response: { ok: true } or { error }

import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { sendBrandIntakeEmail, intakeEmailError } from "@/lib/intake/send";
import { intakeUrl } from "@/lib/intake/link";
import { repName } from "@/lib/team/rep-name";
import { logDealActivity } from "@/lib/monday/pipeline-board";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Body = { to?: string; note?: string; copied?: boolean };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user?.email) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  let input: Body;
  try {
    input = (await req.json()) as Body;
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const admin = createSupabaseAdminClient();
  const { data: brand, error: fetchErr } = await admin
    .from("brands")
    .select("id, business_name, submitter_name, submitter_email, source_deal_id, intake_sent_at")
    .eq("id", params.id)
    .maybeSingle();
  if (fetchErr || !brand) return NextResponse.json({ error: fetchErr?.message ?? "Client not found." }, { status: 404 });
  const b = brand as {
    id: string;
    business_name: string;
    submitter_name: string | null;
    submitter_email: string | null;
    source_deal_id: string | null;
    intake_sent_at: string | null;
  };
  const sender = await repName(user.email);
  const dealId = b.source_deal_id && /^\d+$/.test(b.source_deal_id) ? b.source_deal_id : null;

  if (input.copied) {
    if (!b.intake_sent_at) {
      await admin
        .from("brands")
        .update({ intake_sent_at: new Date().toISOString(), intake_sent_to: null, intake_sent_by: user.id })
        .eq("id", b.id);
      await admin.from("brand_activity_log").insert({
        brand_id: b.id,
        event_type: "intake_sent",
        user_id: user.id,
        metadata: { via: "link", by: sender },
      });
    }
    return NextResponse.json({ ok: true });
  }

  const to = (input.to ?? "").trim();
  if (!EMAIL_RE.test(to)) return NextResponse.json({ error: "A valid recipient email is required." }, { status: 400 });
  const note = (input.note ?? "").trim();
  if (!note) return NextResponse.json({ error: "Add a short note for the client." }, { status: 400 });

  const greeting =
    b.submitter_email && b.submitter_email.toLowerCase() === to.toLowerCase()
      ? (b.submitter_name || "").trim().split(/\s+/)[0] || ""
      : "";
  const sent = await sendBrandIntakeEmail({
    to,
    greetingName: greeting,
    brandName: b.business_name,
    note: note.slice(0, 4000),
    link: intakeUrl(b.id),
    senderName: sender,
    senderEmail: user.email,
  });
  if (!sent.sent) return NextResponse.json({ error: intakeEmailError(sent) }, { status: 502 });

  const { error: updErr } = await admin
    .from("brands")
    .update({ intake_sent_at: new Date().toISOString(), intake_sent_to: to, intake_sent_by: user.id })
    .eq("id", b.id);
  // The email went out; a failed stamp only costs the "sent" label.
  if (updErr) console.error("[send-intake] stamp failed", updErr.message);
  await admin.from("brand_activity_log").insert({
    brand_id: b.id,
    event_type: "intake_sent",
    user_id: user.id,
    metadata: { via: "email", to, by: sender },
  });
  if (dealId) await logDealActivity(dealId, "Email", `Sent the brand intake form to ${to}.`, sender).catch(() => {});

  return NextResponse.json({ ok: true });
}
