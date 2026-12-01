import { createSupabaseServerClient } from "@/lib/supabase/server";
import { DEFAULT_GOALS, type SalesGoals } from "@/lib/monday/sales-pipeline";

/** The shared, leader-editable sales targets. Falls back to defaults (and
 *  before the sales_goals table exists). Server-side. */
export async function loadSalesGoals(): Promise<SalesGoals> {
  try {
    const supabase = createSupabaseServerClient();
    const { data, error } = await supabase.from("sales_goals").select("revenue_target, new_retainer_goal, retention_goal").eq("id", 1).maybeSingle();
    if (error || !data) return DEFAULT_GOALS;
    return {
      revenueTarget: Number(data.revenue_target) || DEFAULT_GOALS.revenueTarget,
      newRetainerGoal: Number(data.new_retainer_goal) || DEFAULT_GOALS.newRetainerGoal,
      retentionGoal: Number(data.retention_goal) || DEFAULT_GOALS.retentionGoal,
    };
  } catch {
    return DEFAULT_GOALS;
  }
}
