// Shared sales-access gate for the proposal pages. Uses the app's single sales
// source of truth (lib/sales-access) so proposal access matches the pipeline.

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isSalesRole } from "@/lib/sales-access";

export async function salesGate(): Promise<{ email: string; name: string } | null> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) return null;
  const e = (user.email ?? "").toLowerCase();
  const { data } = await supabase.from("team_profiles").select("department, title, name").eq("email", e).maybeSingle();
  if (!isSalesRole(e, data?.department as string | null, data?.title as string | null)) return null;
  return { email: e, name: (data?.name as string) || user.name || e };
}
