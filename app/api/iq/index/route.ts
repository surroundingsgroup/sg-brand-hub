// GET /api/iq/index?part=core|sales — what Surroundings IQ searches as you
// type. Filtered by lib/iq/scope: you only get records you could already open.

import { NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { getIqScope } from "@/lib/iq/scope";
import { loadCoreIndex, loadSalesIndex } from "@/lib/iq/index";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request) {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return NextResponse.json({ error: "Signed out" }, { status: 401 });

  const part = new URL(request.url).searchParams.get("part") === "sales" ? "sales" : "core";
  const scope = await getIqScope(supabase);
  try {
    const items = part === "sales" ? await loadSalesIndex(scope) : await loadCoreIndex(supabase, scope);
    return NextResponse.json(
      { items, scope: { sales: scope.sales, leadership: scope.leadership, name: scope.name } },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch {
    return NextResponse.json({ items: [], error: "Couldn't load search" }, { status: 502 });
  }
}
