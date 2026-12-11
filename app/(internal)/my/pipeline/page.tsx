// Pipeline board — a full-width kanban of the active deals, drag to re-stage.
// Sales team, account managers + leadership (lib/sales-access).

import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, KanbanSquare, ArrowUpRight, UserSearch, Contact, TrendingUp, FileText } from "lucide-react";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isLeadership, isSalesRole } from "@/lib/sales-access";
import { PageContainer } from "@/components/shell/page-container";
import { PipelineBoard } from "@/components/my/pipeline-board";
import { loadPipelineDeals } from "@/lib/monday/pipeline-board";
import { intakeForCards } from "@/lib/intake/deal";

export const dynamic = "force-dynamic";

const DEALS_BOARD_URL = "https://nauticalnetwork.monday.com/boards/9889817939";

export default async function PipelinePage() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  const email = user?.email ?? null;

  // Gate: sales dept / role, account managers, or leadership (lib/sales-access).
  const e = (email ?? "").toLowerCase();
  const leadership = isLeadership(e);
  let allowed = leadership;
  let viewerName = "";
  if (e) {
    const { data: prof } = await supabase.from("team_profiles").select("department, title, name").eq("email", e).maybeSingle();
    viewerName = (prof?.name as string) ?? "";
    if (!allowed) allowed = isSalesRole(e, prof?.department as string | null, prof?.title as string | null);
  }
  if (!allowed) redirect("/my");

  const data = await loadPipelineDeals().catch(() => null);
  const intakeById = data ? await intakeForCards([...data.cards, ...data.recentWon]).catch(() => ({})) : {};

  return (
    <PageContainer>
      <Link href="/my" className="mb-4 hidden items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground md:inline-flex">
        <ChevronLeft className="h-4 w-4" /> My Surroundings
      </Link>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-accent-soft text-accent-foreground">
            <KanbanSquare className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Pipeline board</h1>
            <p className="mt-0.5 text-[14px] text-muted-foreground">Drag or tap a deal to move it between stages — saves to Monday live.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/my/sales"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-panel hover:bg-secondary"
          >
            <TrendingUp className="h-3.5 w-3.5" /> Sales
          </Link>
          <Link
            href="/my/contacts"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-panel hover:bg-secondary"
          >
            <Contact className="h-3.5 w-3.5" /> Contacts
          </Link>
          <Link
            href="/my/prospects"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-panel hover:bg-secondary"
          >
            <UserSearch className="h-3.5 w-3.5" /> Prospects
          </Link>
          <Link
            href="/my/proposals"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-panel hover:bg-secondary"
          >
            <FileText className="h-3.5 w-3.5" /> Proposals
          </Link>
          <a
            href={DEALS_BOARD_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-panel hover:bg-secondary"
          >
            Deals board <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </header>

      {!data ? (
        <div className="panel p-8 text-center text-[14px] text-muted-foreground">Couldn&rsquo;t load the pipeline just now. Refresh to try again.</div>
      ) : data.cards.length === 0 ? (
        <div className="panel p-8 text-center text-[14px] text-muted-foreground">No active deals in the pipeline right now.</div>
      ) : (
        <PipelineBoard initialCards={data.cards} reps={data.reps} recentWon={data.recentWon} intakeById={intakeById} viewerName={viewerName.trim()} canApprove={allowed} />
      )}
    </PageContainer>
  );
}
