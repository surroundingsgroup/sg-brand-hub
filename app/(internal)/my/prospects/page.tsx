// Prospects — leads that haven't become deals yet. Work them inline (status,
// last touch, owner, contact) and convert to a deal. Sales + leadership only.

import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, UserSearch, KanbanSquare, Contact } from "lucide-react";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { PageContainer } from "@/components/shell/page-container";
import { ProspectsList } from "@/components/my/prospects-list";
import { fetchProspects } from "@/lib/monday/prospects";

export const dynamic = "force-dynamic";

const PROSPECTS_BOARD_URL = "https://nauticalnetwork.monday.com/boards/9889827523";

export default async function ProspectsPage() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  const email = user?.email ?? null;

  const e = (email ?? "").toLowerCase();
  const leadership = ["billy@surroundingsgroup.com", "justin@surroundingsgroup.com"].includes(e);
  let allowed = leadership;
  if (!allowed && e) {
    const { data } = await supabase.from("team_profiles").select("department, title").eq("email", e).maybeSingle();
    const dept = (data?.department ?? "").toLowerCase();
    const title = (data?.title ?? "").toLowerCase();
    allowed = dept === "strategy" || dept === "sales" || /business development|sales|account executive/.test(title);
  }
  if (!allowed) redirect("/my");

  const rows = await fetchProspects().catch(() => null);

  return (
    <PageContainer>
      <Link href="/my" className="mb-4 hidden items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground md:inline-flex">
        <ChevronLeft className="h-4 w-4" /> My Surroundings
      </Link>
      <header className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-accent-soft text-accent-foreground">
            <UserSearch className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Prospects</h1>
            <p className="mt-0.5 text-[14px] text-muted-foreground">Leads before they&rsquo;re deals — work them inline, convert when they&rsquo;re ready.</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link
            href="/my/contacts"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-panel hover:bg-secondary"
          >
            <Contact className="h-3.5 w-3.5" /> Contacts
          </Link>
          <Link
            href="/my/pipeline"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-panel hover:bg-secondary"
          >
            <KanbanSquare className="h-3.5 w-3.5" /> Pipeline
          </Link>
        </div>
      </header>

      {!rows ? (
        <div className="panel p-8 text-center text-[14px] text-muted-foreground">Couldn&rsquo;t load prospects just now. Refresh to try again.</div>
      ) : rows.length === 0 ? (
        <div className="panel p-8 text-center text-[14px] text-muted-foreground">No prospects on the board yet.</div>
      ) : (
        <ProspectsList initial={rows} boardUrl={PROSPECTS_BOARD_URL} />
      )}
    </PageContainer>
  );
}
