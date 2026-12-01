// /api/my/sales-goals: the shared, editable sales targets behind the Sales
// pipeline card's "Goals & Pace" block. GET returns them (defaults until a row
// is set); PUT updates them (leadership only).

import { NextResponse } from "next/server";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";
import { DEFAULT_GOALS, type SalesGoals } from "@/lib/monday/sales-pipeline";
import { loadSalesGoals } from "@/lib/monday/sales-goals";

export const dynamic = "force-dynamic";

const LEADERS = ["billy@surroundingsgroup.com", "justin@surroundingsgroup.com"];

const missingTable = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || (/sales_goals/.test(e.message ?? "") && /not exist|not find|schema cache/i.test(e.message ?? "")));

const clampInt = (v: unknown, lo: number, hi: number, fallback: number) => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[^0-9.]/g, "")) : NaN;
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;
};

export async function GET() {
  const goals = await loadSalesGoals().catch(() => DEFAULT_GOALS);
  return NextResponse.json({ ok: true, goals });
}

export async function PUT(request: Request) {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  const email = user?.email ?? null;
  if (!email || !isEmailAllowed(email)) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!LEADERS.includes(email.toLowerCase())) return NextResponse.json({ error: "Only leadership can edit the goals." }, { status: 403 });

  const body = (await request.json().catch(() => null)) as Partial<SalesGoals> | null;
  const row = {
    id: 1,
    revenue_target: clampInt(body?.revenueTarget, 0, 1_000_000_000, DEFAULT_GOALS.revenueTarget),
    new_retainer_goal: clampInt(body?.newRetainerGoal, 0, 1000, DEFAULT_GOALS.newRetainerGoal),
    retention_goal: clampInt(body?.retentionGoal, 0, 10000, DEFAULT_GOALS.retentionGoal),
    updated_by: email,
    updated_at: new Date().toISOString(),
  };
  const { error } = await supabase.from("sales_goals").upsert(row, { onConflict: "id" });
  if (missingTable(error)) return NextResponse.json({ error: "Goals aren't switched on yet (run the migration)." }, { status: 503 });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({
    ok: true,
    goals: { revenueTarget: row.revenue_target, newRetainerGoal: row.new_retainer_goal, retentionGoal: row.retention_goal },
  });
}
