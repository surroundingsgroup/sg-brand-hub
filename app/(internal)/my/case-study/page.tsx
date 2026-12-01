// Submit a case study — the hub's own form. Files on the Monday "Shout Outs &
// Showcases" board and emails the team. Opened from the card on My Surroundings.

import Link from "next/link";
import { ChevronLeft, Trophy } from "lucide-react";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { PageContainer } from "@/components/shell/page-container";
import { CaseStudyWidget } from "@/components/my/case-study-widget";

export const dynamic = "force-dynamic";

export default async function CaseStudyPage() {
  const supabase = createSupabaseServerClient();
  const { data: clientRows } = await supabase.from("brands").select("business_name").eq("status", "approved").order("business_name");
  const clientNames = (clientRows ?? []).map((b) => b.business_name as string).filter(Boolean);

  return (
    <PageContainer>
      <div className="mx-auto max-w-xl">
        <Link href="/my" className="mb-4 hidden items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground md:inline-flex">
          <ChevronLeft className="h-4 w-4" /> My Surroundings
        </Link>
        <header className="mb-5 flex items-start gap-3">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-accent-soft text-accent-foreground">
            <Trophy className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Submit a case study</h1>
            <p className="mt-0.5 text-[14px] text-muted-foreground">Goes to Shout Outs &amp; Showcases. The team is emailed when you submit.</p>
          </div>
        </header>
        <div className="panel p-5 md:p-6">
          <CaseStudyWidget clients={clientNames} />
        </div>
      </div>
    </PageContainer>
  );
}
