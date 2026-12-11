// Sales CRM — the sales team's home: the "Ask your pipeline" bar, the full
// pipeline card (KPIs, funnel, goals, pace, drill-downs) and the growth
// tracker, wired to the live Monday Deals board. Sales team, account managers + leadership.
// (Lives on its own page so My Surroundings stays personal — day/to-dos/ask.)

import { redirect } from "next/navigation";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isLeadership, isSalesRole } from "@/lib/sales-access";
import { PageContainer } from "@/components/shell/page-container";
import { SalesPipelineCard } from "@/components/my/sales-pipeline-card";
import { AskBar } from "@/components/my/sales-dashboard";
import { GrowthTracker } from "@/components/my/growth-tracker";
import { loadSalesPipeline } from "@/lib/monday/sales-pipeline";
import { loadSalesGoals } from "@/lib/monday/sales-goals";
import { loadGrowthStats } from "@/lib/monday/growth-stats";
import { etNowParts } from "@/lib/my/now";

export const dynamic = "force-dynamic";

// Growth tracker — new leads/prospects/contacts over time (its own async read).
async function GrowthSection() {
  const stats = await loadGrowthStats().catch(() => null);
  if (!stats) return null;
  return <GrowthTracker stats={stats} />;
}

export default async function SalesPage() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  const email = user?.email ?? null;

  // Gate: sales dept / role, account managers, or leadership (lib/sales-access).
  const e = (email ?? "").toLowerCase();
  const leadership = isLeadership(e);
  let allowed = leadership;
  let fullName = "";
  if (e) {
    const { data } = await supabase.from("team_profiles").select("department, title, name").eq("email", e).maybeSingle();
    if (!allowed) allowed = isSalesRole(e, data?.department as string | null, data?.title as string | null);
    fullName = (data?.name as string) ?? "";
  }
  if (!allowed) redirect("/my");

  // The page renders on the pipeline read alone (fast); the Ask bar pulls its
  // own grounding context in the background via /api/my/sales/context, so we
  // don't block the whole page on a second full board read.
  const [pipeline, goals] = await Promise.all([
    loadSalesPipeline().catch(() => null),
    loadSalesGoals().catch(() => null),
  ]);

  return (
    <PageContainer>
      <header className="mb-5">
        <div className="text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Sales CRM</div>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-foreground md:text-[1.75rem]">Pipeline &amp; goals</h1>
      </header>

      <div className="mb-4">
        <AskBar period="month" />
      </div>

      {!pipeline ? (
        <div className="mx-auto max-w-xl panel p-8 text-center text-[14px] text-muted-foreground">
          Couldn&rsquo;t load the sales numbers just now. Refresh to try again.
        </div>
      ) : (
        <>
          <SalesPipelineCard data={pipeline} goals={goals ?? undefined} canEditGoals={leadership} viewerName={fullName.trim()} nowParts={etNowParts()} />
          <GrowthSection />
        </>
      )}
    </PageContainer>
  );
}
