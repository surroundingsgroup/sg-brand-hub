// Sales dashboard — mobile-first "at a glance" numbers for the sales team,
// wired to the live Monday Deals board. Sales team + leadership only.

import Link from "next/link";
import { redirect } from "next/navigation";
import { KanbanSquare, Contact, UserSearch, FileText } from "lucide-react";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { PageContainer } from "@/components/shell/page-container";
import { SalesDashboard } from "@/components/my/sales-dashboard";
import { loadSalesDashboard } from "@/lib/monday/sales-dashboard";
import { etNowParts } from "@/lib/my/now";

export const dynamic = "force-dynamic";

function firstNameFrom(email: string | null): string {
  if (!email) return "";
  const local = email.split("@")[0] ?? "";
  const token = local.split(/[.\-_]/)[0] ?? local;
  return token ? token.charAt(0).toUpperCase() + token.slice(1) : "";
}

export default async function SalesDashboardPage() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  const email = user?.email ?? null;

  // Gate: sales dept / role or leadership.
  const e = (email ?? "").toLowerCase();
  const leadership = ["billy@surroundingsgroup.com", "justin@surroundingsgroup.com"].includes(e);
  let allowed = leadership;
  let fullName = "";
  if (e) {
    const { data } = await supabase.from("team_profiles").select("department, title, name").eq("email", e).maybeSingle();
    if (!allowed) {
      const dept = (data?.department ?? "").toLowerCase();
      const title = (data?.title ?? "").toLowerCase();
      allowed = dept === "strategy" || dept === "sales" || /business development|sales|account executive/.test(title);
    }
    fullName = (data?.name as string) ?? "";
  }
  if (!allowed) redirect("/my");

  const firstName = (fullName.trim().split(/\s+/)[0] || firstNameFrom(email)).trim();
  const data = await loadSalesDashboard().catch(() => null);

  return (
    <PageContainer>
      <div className="mb-4 hidden items-center justify-end gap-2 md:flex">
        <Link
          href="/my/pipeline"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-panel hover:bg-secondary"
        >
          <KanbanSquare className="h-3.5 w-3.5" /> Board
        </Link>
        <Link
          href="/my/proposals"
          className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-panel hover:bg-secondary"
        >
          <FileText className="h-3.5 w-3.5" /> Proposals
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
      </div>

      {!data ? (
        <div className="mx-auto max-w-xl panel p-8 text-center text-[14px] text-muted-foreground">
          Couldn&rsquo;t load the sales numbers just now. Refresh to try again.
        </div>
      ) : (
        <SalesDashboard data={data} firstName={firstName} viewerName={fullName.trim()} nowParts={etNowParts()} />
      )}
    </PageContainer>
  );
}
