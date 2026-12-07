// /api/my/inbox: the signed-in person's unread count for the Inbox badge
// (GET). The board read behind it is cached for a minute and shared.

import { NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";
import { loadInbox } from "@/lib/inbox/load";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user?.email || !isEmailAllowed(user.email)) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const inbox = await loadInbox(user);
  if (!inbox.ok) return NextResponse.json({ unread: 0, ok: false });
  return NextResponse.json({ ok: true, unread: inbox.unread }, { headers: { "Cache-Control": "no-store" } });
}
