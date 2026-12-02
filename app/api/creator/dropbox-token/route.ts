// POST /api/creator/dropbox-token
//
// Mints a short-lived Dropbox access token (from the server's refresh token)
// plus the team path-root header value, for the signed-in creator's browser to
// upload footage straight to Dropbox. No file bytes ever go through the server.
// Signed-in team members only.

import { NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";
import { getUploadCredentials } from "@/lib/dropbox/client";

export const dynamic = "force-dynamic";

export async function POST() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user || !isEmailAllowed(user.email ?? undefined)) {
    return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  }

  try {
    const creds = await getUploadCredentials();
    return NextResponse.json(creds, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
