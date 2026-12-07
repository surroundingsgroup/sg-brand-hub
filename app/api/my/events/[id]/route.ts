// DELETE /api/my/events/:id: take a dated item off Company updates. If a
// calendar invite went out for it, the invite is cancelled first (Google
// emails the guests). Only the person who posted it, or Billy and Justin.
import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/access";
import { cancelTeamInvite, type InviteEvent } from "@/lib/team/company-invite";
import { isOver } from "@/lib/team/events";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createSupabaseServerClient();
  const viewer = await getViewer(supabase);
  if (!viewer.email) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const { data: ev } = await supabase
    .from("team_events")
    .select("id, title, starts_at, ends_at, location, notes, created_by_email")
    .eq("id", params.id)
    .maybeSingle();
  if (!ev) return NextResponse.json({ error: "Not found." }, { status: 404 });
  const mine = (ev.created_by_email ?? "").toLowerCase() === viewer.email.toLowerCase();
  if (!mine && !viewer.everyone) return NextResponse.json({ error: "Only the person who posted this can remove it." }, { status: 403 });

  // Over already: leave the invite on people's calendars as a record, no
  // cancellation emails for something that has happened.
  const cancel = isOver(ev) ? { ok: true, cancelled: false } : await cancelTeamInvite(ev as InviteEvent);
  if (!cancel.ok) return NextResponse.json({ error: `Couldn't cancel the calendar invite: ${"error" in cancel ? cancel.error : ""}` }, { status: 502 });
  const { error } = await supabase.from("team_events").delete().eq("id", params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true, inviteCancelled: cancel.cancelled });
}
