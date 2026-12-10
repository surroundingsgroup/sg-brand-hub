// GET /api/creators/availability?from=YYYY-MM-DD&days=14
// GET /api/creators/availability?dates=YYYY-MM-DD,YYYY-MM-DD
//   → also { checked: [{ date, label, summary }], note } for those days, so a
//     form can show who's open and drop the note into the request.
//
// Who is open, shooting, traveling, holding or off on each day (see
// lib/creators/availability.ts). Used by the deal drawer's availability
// request (team session) and the Brief tool's project request form (server
// to server, Bearer HUB_BRIEF_API_TOKEN, the secret the two apps already
// share). Listed in the middleware's public paths so the bearer call isn't
// bounced to /login; this route does its own check and fails closed.

import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";
import { loadCreatorAvailability } from "@/lib/creators/availability";
import { availabilityNote, dayLabel, summarizeDay } from "@/lib/creators/availability-shared";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function bearerOk(request: Request): boolean {
  const expected = process.env.HUB_BRIEF_API_TOKEN;
  if (!expected) return false;
  const supplied = (request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!supplied) return false;
  const a = Buffer.from(supplied);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(request: Request) {
  if (!bearerOk(request)) {
    const user = await currentUser(createSupabaseServerClient()).catch(() => null);
    if (!user?.email || !isEmailAllowed(user.email)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const url = new URL(request.url);
  const iso = /^\d{4}-\d{2}-\d{2}$/;
  const dates = Array.from(new Set((url.searchParams.get("dates") ?? "").split(",").map((d) => d.trim()).filter((d) => iso.test(d)))).sort().slice(0, 4);
  if (dates.length) {
    // From the first date through two weeks past the last, so "closest open
    // day" has somewhere to look.
    const span = Math.round((Date.parse(`${dates[dates.length - 1]}T12:00:00Z`) - Date.parse(`${dates[0]}T12:00:00Z`)) / 86_400_000);
    if (span > 45) return NextResponse.json({ error: "dates must be within 45 days of each other" }, { status: 400 });
    const av = await loadCreatorAvailability(dates[0], span + 15);
    const checked = dates.map((d) => ({ date: d, label: dayLabel(d), summary: summarizeDay(av, d) }));
    return NextResponse.json(
      { ok: av.ok, error: av.error, checked, note: av.ok ? availabilityNote(av, dates) : "" },
      { status: av.ok ? 200 : 502, headers: { "Cache-Control": "no-store" } }
    );
  }
  const from = url.searchParams.get("from");
  if (from && !iso.test(from)) return NextResponse.json({ error: "from must be YYYY-MM-DD" }, { status: 400 });
  const days = Number(url.searchParams.get("days") ?? 14);
  const av = await loadCreatorAvailability(from, days);
  return NextResponse.json(av, { status: av.ok ? 200 : 502, headers: { "Cache-Control": "no-store" } });
}
