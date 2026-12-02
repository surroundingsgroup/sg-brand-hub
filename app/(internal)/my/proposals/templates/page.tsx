import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { PageContainer } from "@/components/shell/page-container";
import { ProposalTemplatesManager } from "@/components/my/proposal-templates-manager";
import { salesGate } from "@/lib/proposals/guard";
import { listTemplates } from "@/lib/proposals/store";

export const dynamic = "force-dynamic";

export default async function ProposalTemplatesPage() {
  const gate = await salesGate();
  if (!gate) redirect("/my");

  const templates = await listTemplates().catch(() => []);

  return (
    <PageContainer>
      <Link href="/my/proposals" className="mb-4 inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="h-4 w-4" /> Proposals
      </Link>
      <div className="mb-6">
        <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">Proposal templates</h1>
        <p className="mt-0.5 text-[14px] text-muted-foreground">Reusable starting points. New proposals seed from the template that matches the deal type.</p>
      </div>
      <ProposalTemplatesManager initial={templates} />
    </PageContainer>
  );
}
