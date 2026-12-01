// GET /client/[id]/team — the Monday users you can tag in a project comment.
// Signed-in team members only. The list is cached; see lib/monday/directory.

import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";
import { fetchTaggableUsers } from "@/lib/monday/directory";

export const dynamic = "force-dynamic";

export async function GET() {
  const supabase = createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isEmailAllowed(user.email)) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const users = await fetchTaggableUsers();
  return NextResponse.json({ users });
}
