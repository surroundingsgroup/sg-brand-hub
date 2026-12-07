// GET /api/my/events/invitees: everyone on the team, the default guest list
// for a company-wide calendar invite.
import { NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";
import { teamInvitees } from "@/lib/team/company-invite";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user?.email || !isEmailAllowed(user.email)) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const people = await teamInvitees(supabase);
  return NextResponse.json({ ok: true, me: user.email.toLowerCase(), people }, { headers: { "Cache-Control": "no-store" } });
}
