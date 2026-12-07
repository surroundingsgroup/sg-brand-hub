// Team events + meetings. One feed covers both recurring and one-off.
import { NextRequest, NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { etIso } from "@/lib/team/events";
import { sendTeamInvite, type InviteResult } from "@/lib/team/company-invite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KINDS = ["meeting", "all_hands", "event", "offsite", "holiday", "other"] as const;

export async function GET() {
  const supabase = createSupabaseServerClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  // Upcoming + anything in the last 14 days (for reference).
  const horizon = new Date(Date.now() - 14 * 86400 * 1000).toISOString();
  const { data, error } = await supabase
    .from("team_events")
    .select("*")
    .gte("starts_at", horizon)
    .order("starts_at", { ascending: true })
    .limit(100);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }
  return NextResponse.json({ events: data ?? [] });
}

export async function POST(req: NextRequest) {
  const supabase = createSupabaseServerClient();
  const { data: user } = await supabase.auth.getUser();
  if (!user.user?.email) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }
  const body = (await req.json().catch(() => ({}))) as {
    title?: string;
    kind?: string;
    starts_at?: string;
    ends_at?: string;
    location?: string;
    notes?: string;
    // Or, from the Company updates composer: a date with optional times, in
    // Eastern (no times = all day), and who to send a calendar invite to.
    date?: string;
    end_date?: string;
    start_time?: string;
    end_time?: string;
    invite?: string[];
  };
  const title = body.title?.toString().trim();
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const hm = /^\d{2}:\d{2}$/;
  let starts = body.starts_at?.toString().trim();
  let ends = body.ends_at?.toString().trim() || null;
  if (body.date && day.test(body.date)) {
    const lastDay = body.end_date && day.test(body.end_date) && body.end_date >= body.date ? body.end_date : body.date;
    if (body.start_time && hm.test(body.start_time)) {
      starts = etIso(body.date, body.start_time);
      ends = body.end_time && hm.test(body.end_time) ? etIso(lastDay, body.end_time) : null;
      if (ends && Date.parse(ends) <= Date.parse(starts)) ends = null;
    } else {
      starts = etIso(body.date, "00:00");
      ends = etIso(lastDay, "23:59");
    }
  }
  if (!title || !starts) {
    return NextResponse.json(
      { error: "Title and date are required." },
      { status: 400 }
    );
  }
  const startsDate = new Date(starts);
  if (isNaN(startsDate.getTime())) {
    return NextResponse.json({ error: "Invalid start time." }, { status: 400 });
  }
  const kind = (KINDS as readonly string[]).includes(body.kind ?? "")
    ? body.kind
    : "meeting";
  const endsDate = ends ? new Date(ends) : null;
  const email = user.user.email.toLowerCase();
  const { data: profile } = await supabase
    .from("team_profiles")
    .select("name")
    .eq("email", email)
    .maybeSingle();

  const { data, error } = await supabase
    .from("team_events")
    .insert({
      title: title.slice(0, 200),
      kind,
      starts_at: startsDate.toISOString(),
      ends_at: endsDate && !isNaN(endsDate.getTime()) ? endsDate.toISOString() : null,
      location: body.location?.toString().slice(0, 200) || null,
      notes: body.notes?.toString().slice(0, 2000) || null,
      created_by_email: email,
      created_by_name: profile?.name ?? email.split("@")[0],
    })
    .select("id, title, starts_at, ends_at, location, notes, created_by_email")
    .single();
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  // Posted; now the calendar invite, if asked for. A failed invite doesn't
  // undo the post (it can be sent again from the Events page).
  let invite: InviteResult | null = null;
  const guests = Array.isArray(body.invite) ? body.invite.map((e) => String(e).trim().toLowerCase()).filter(Boolean) : [];
  if (guests.length) invite = await sendTeamInvite(data, guests);
  return NextResponse.json({ id: data.id, invite });
}
