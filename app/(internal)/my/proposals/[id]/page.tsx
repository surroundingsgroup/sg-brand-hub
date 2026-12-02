import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ChevronLeft, ArrowUpRight } from "lucide-react";
import { PageContainer } from "@/components/shell/page-container";
import { ProposalEditor } from "@/components/my/proposal-editor";
import { salesGate } from "@/lib/proposals/guard";
import { getProposal, getSectionEngagement } from "@/lib/proposals/store";

export const dynamic = "force-dynamic";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
const MONDAY_BASE = "https://nauticalnetwork.monday.com";
const DEALS_BOARD = process.env.MONDAY_BOARD_ID_DEALS || "9889817939";

export default async function ProposalEditorPage({ params }: { params: { id: string } }) {
  const gate = await salesGate();
  if (!gate) redirect("/my");

  const proposal = await getProposal(params.id);
  if (!proposal) notFound();

  const engagement = await getSectionEngagement(proposal.id).catch(() => []);
  const dealUrl = `${MONDAY_BASE}/boards/${DEALS_BOARD}/pulses/${proposal.deal_id}`;

  return (
    <PageContainer>
      <div className="mb-4 flex items-center justify-between">
        <Link href="/my/proposals" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
          <ChevronLeft className="h-4 w-4" /> Proposals
        </Link>
        <a href={dealUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground">
          Open deal on Monday <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
      </div>
      <ProposalEditor initial={proposal} appUrl={APP_URL} engagement={engagement} />
    </PageContainer>
  );
}
