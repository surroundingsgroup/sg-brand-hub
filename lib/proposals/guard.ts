// Shared sales-access gate for the proposal pages. Mirrors the pipeline's rule:
// leadership, or anyone in strategy / sales (by department or title).

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";

const LEADERSHIP = ["billy@surroundingsgroup.com", "justin@surroundingsgroup.com"];

export async function salesGate(): Promise<{ email: string; name: string } | null> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return null;
  const e = (user.email ?? "").toLowerCase();
  if (LEADERSHIP.includes(e)) return { email: e, name: user.name ?? e };
  const { data } = await supabase.from("team_profiles").select("department, title, name").eq("email", e).maybeSingle();
  const dept = (data?.department ?? "").toLowerCase();
  const title = (data?.title ?? "").toLowerCase();
  const allowed = dept === "strategy" || dept === "sales" || /business development|sales|account executive/.test(title);
  if (!allowed) return null;
  return { email: e, name: (data?.name as string) || user.name || e };
}
