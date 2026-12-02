import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, FileText, LayoutTemplate, Eye } from "lucide-react";
import { PageContainer } from "@/components/shell/page-container";
import { StatusBadge } from "@/components/my/proposal-blocks";
import { salesGate } from "@/lib/proposals/guard";
import { listProposals } from "@/lib/proposals/store";
import { money } from "@/lib/proposals/totals";

export const dynamic = "force-dynamic";

function timeAgo(iso: string): string {
  const d = Math.round((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (d < 1) return "today";
  if (d === 1) return "yesterday";
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

export default async function ProposalsPage() {
  const gate = await salesGate();
  if (!gate) redirect("/my");

  const proposals = await listProposals().catch(() => []);

  return (
    <PageContainer>
      <Link href="/my/sales" className="mb-4 hidden items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground md:inline-flex">
        <ChevronLeft className="h-4 w-4" /> Sales
      </Link>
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
        <div className="overflow-hidden rounded-2xl border border-border bg-panel">
          {proposals.map((p, i) => (
            <Link
              key={p.id}
              href={`/my/proposals/${p.id}`}
              className={`flex items-center gap-3 px-4 py-3 transition-colors hover:bg-secondary/50 ${i > 0 ? "border-t border-border" : ""}`}
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[14px] font-medium text-foreground">{p.title}</span>
                </div>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[12px] text-muted-foreground">
                  {p.brand ? <span>{p.brand}</span> : null}
                  <span className="inline-flex items-center gap-1"><Eye className="h-3 w-3" /> {p.view_count}</span>
                  <span>Updated {timeAgo(p.updated_at)}</span>
                </div>
              </div>
              <div className="flex flex-none flex-col items-end gap-1">
                <StatusBadge status={p.status} />
                <span className="text-[13px] font-semibold text-foreground">
                  {p.recurring_total > 0 ? (
                    <>
                      {money(p.recurring_total, p.currency)}<span className="text-[11px] font-normal text-muted-foreground">/mo</span>
                    </>
                  ) : (
                    money(p.total, p.currency)
                  )}
                </span>
              </div>
            </Link>
          ))}
        </div>
      )}
    </PageContainer>
  );
}
