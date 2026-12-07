// /api/my/deal/contacts?client=Name: the point of contact (and other people on
// file) for an existing client, so the New deal form can fill them in.

import { NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";
import { contactsForClient } from "@/lib/monday/client-contacts";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user?.email || !isEmailAllowed(user.email)) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const client = (new URL(request.url).searchParams.get("client") ?? "").slice(0, 160);
  try {
    const out = await contactsForClient(supabase, client);
    return NextResponse.json({ ok: true, ...out }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ ok: true, existing: false, contacts: [] });
  }
}
