// Surroundings IQ sees what you see. Every search result and every tool the
// AI can call is filtered by the same rules the pages use:
//   - leadership (Billy, Justin): everything, money included
//   - sales role (lib/sales-access): deals, prospects, contacts, pipeline numbers
//   - everyone: clients, projects and briefs, the team, footage, company events,
//     their own time off and their reports', and account health for the
//     accounts they (or their reports) manage
// Nothing here grants access a page doesn't already give.

import type { createSupabaseServerClient } from "@/lib/supabase/server";
import { getViewer, type Viewer } from "@/lib/access";
import { isSalesRole } from "@/lib/sales-access";

export type IqScope = {
  viewer: Viewer;
  email: string | null;
  name: string | null;
  leadership: boolean;
  sales: boolean;
};

export async function getIqScope(supabase: ReturnType<typeof createSupabaseServerClient>): Promise<IqScope> {
  const viewer = await getViewer(supabase);
  const email = viewer.email;
  let sales = viewer.everyone;
  if (!sales && email) {
    const { data } = await supabase.from("team_profiles").select("department, title").eq("email", email.toLowerCase()).maybeSingle();
    sales = isSalesRole(email, data?.department as string | null, data?.title as string | null);
  }
  return { viewer, email, name: viewer.name, leadership: viewer.everyone, sales };
}
