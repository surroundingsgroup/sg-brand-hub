// /api/my/sales/context: the compact live Deals-board summary the "Ask your
// pipeline" bar grounds Claude in. The Sales page used to block its render on
// this read; now the page loads on the pipeline read alone and the Ask bar
// fetches this in the background, so answers stay fast without slowing the page.
// Read-only, sales/leadership gated.

import { NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isSalesEmail } from "@/lib/sales-access";
import { loadSalesDashboard } from "@/lib/monday/sales-dashboard";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function isSales(email: string | null): Promise<boolean> {
  return isSalesEmail(email);
}

export async function GET() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!(await isSales(user?.email ?? null))) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const data = await loadSalesDashboard().catch(() => null);
  if (!data) return NextResponse.json({ error: "unavailable" }, { status: 502 });
  return NextResponse.json({ data });
}
