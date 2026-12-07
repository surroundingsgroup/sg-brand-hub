// POST /api/my/events/:id/invite { attendees: string[] }: send (or re-send,
// as an update) the calendar invite for a dated Company update. It comes from
// the poster's calendar, so only they, or Billy and Justin, can send it.
import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/access";
import { sendTeamInvite, type InviteEvent } from "@/lib/team/company-invite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createSupabaseServerClient();
  const viewer = await getViewer(supabase);
  if (!viewer.email) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { attendees?: unknown };
  const attendees = Array.isArray(body.attendees) ? body.attendees.map((e) => String(e).trim().toLowerCase()).filter(Boolean) : [];
  if (!attendees.length) return NextResponse.json({ error: "Pick at least one person to invite." }, { status: 400 });
  const { data: ev } = await supabase
    .from("team_events")
    .select("id, title, starts_at, ends_at, location, notes, created_by_email")
    .eq("id", params.id)
    .maybeSingle();
  if (!ev) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const mine = (ev.created_by_email ?? "").toLowerCase() === viewer.email.toLowerCase();
  if (!mine && !viewer.everyone) return NextResponse.json({ error: "The invite comes from the poster's calendar, so only they can send it." }, { status: 403 });
  const invite = await sendTeamInvite(ev as InviteEvent, attendees);
  if (!invite.ok) return NextResponse.json({ error: invite.error }, { status: 502 });
  return NextResponse.json({ ok: true, invite });
}
