import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, FileText, LayoutTemplate } from "lucide-react";
import { PageContainer } from "@/components/shell/page-container";
import { ProposalsDashboard } from "@/components/my/proposals-dashboard";
import { salesGate } from "@/lib/proposals/guard";
import { listProposals } from "@/lib/proposals/store";

export const dynamic = "force-dynamic";

export default async function ProposalsPage() {
  const gate = await salesGate();
  if (!gate) redirect("/my");

  const proposals = await listProposals().catch(() => []);

  return (
    <PageContainer>
      <div className="mb-4 hidden items-center gap-2.5 text-[13px] md:flex">
        <Link href="/my/pipeline" className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
          <ChevronLeft className="h-4 w-4" /> Pipeline board
        </Link>
        <span className="text-border">·</span>
        <Link href="/my/sales" className="text-muted-foreground hover:text-foreground">
          Sales
        </Link>
      </div>
      <div className="mb-6 flex items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">Proposals</h1>
          <p className="mt-0.5 text-[14px] text-muted-foreground">Build, send, and track client proposals from your deals.</p>
        </div>
        <Link href="/my/proposals/templates" className="inline-flex flex-none items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] font-medium text-foreground shadow-panel hover:bg-secondary">
          <LayoutTemplate className="h-4 w-4" /> Templates
        </Link>
      </div>

      {proposals.length === 0 ? (
        <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-border bg-panel p-8 text-center">
          <FileText className="mx-auto h-8 w-8 text-muted-foreground" />
          <p className="mt-3 text-[14px] font-medium text-foreground">No proposals yet</p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Open a deal on the <Link href="/my/pipeline" className="text-foreground underline underline-offset-4">pipeline</Link> and choose Create proposal to start one from the deal.
          </p>
        </div>
      ) : (
        <ProposalsDashboard proposals={proposals} />
      )}
    </PageContainer>
  );
}
