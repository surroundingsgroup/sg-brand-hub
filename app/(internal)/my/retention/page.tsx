// Retention tracker — the active retainer book as a renewal/upsell pipeline for
// AM managers (BD can view). Lives under /my (not /accounts, which is admin-only)
// so AM managers reach it. Money is gated per row by lib/access: you see your own
// book's spend, a manager sees their team's, Billy/Justin see all.

import { redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getViewer, seesAccount } from "@/lib/access";
import { fetchRetainers } from "@/lib/monday/retention";
import { PageContainer, PageHeader } from "@/components/shell/page-container";
import { RetentionTracker, type RetainerRowView } from "@/components/my/retention-tracker";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/\s+/g, " ").trim();

export default async function RetentionPage() {
  const supabase = createSupabaseServerClient();
  const viewer = await getViewer(supabase);
  if (!viewer.name) redirect("/my");

  const [retainers, { data: brands }] = await Promise.all([
    fetchRetainers(),
    supabase.from("brands").select("id, business_name"),
  ]);

  const idByName = new Map<string, string>();
  for (const b of brands ?? []) idByName.set(norm(b.business_name as string), b.id as string);

  const rows: RetainerRowView[] = retainers.map((r) => ({
    ...r,
    moneyVisible: viewer.everyone || r.amAll.some((a) => seesAccount(viewer, a)),
    clientHref: idByName.has(norm(r.name)) ? `/client/${idByName.get(norm(r.name))}` : null,
    monthlySpend: viewer.everyone || r.amAll.some((a) => seesAccount(viewer, a)) ? r.monthlySpend : 0,
  }));

  const ams = Array.from(new Set(retainers.flatMap((r) => r.amAll))).sort();

  return (
    <PageContainer>
      <PageHeader
        title="Retention tracker"
        description="Your active retainer book, by renewal urgency. Set a renewal stage, spot at-risk accounts, and catch upsell openings before they slip."
      />
      <RetentionTracker rows={rows} ams={ams} />
    </PageContainer>
  );
}
