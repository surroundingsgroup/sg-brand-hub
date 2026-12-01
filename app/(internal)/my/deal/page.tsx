// New deal / prospect — the hub's own deal form (no external PIN'd form). Files
// straight to the Monday Deals board; a card or screenshot can fill it in.

import Link from "next/link";
import { ChevronLeft, Handshake } from "lucide-react";
import { PageContainer } from "@/components/shell/page-container";
import { NewDealWidget } from "@/components/my/new-deal-widget";

export const dynamic = "force-dynamic";

export default function NewDealPage() {
  return (
    <PageContainer>
      <div className="mx-auto max-w-xl">
        <Link href="/my" className="mb-4 hidden items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground md:inline-flex">
          <ChevronLeft className="h-4 w-4" /> My Surroundings
        </Link>
        <header className="mb-5 flex items-start gap-3">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-accent-soft text-accent-foreground">
            <Handshake className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">New deal or prospect</h1>
            <p className="mt-0.5 text-[14px] text-muted-foreground">Logs straight to Monday. Scan a business card or screenshot to fill it in.</p>
          </div>
        </header>
        <div className="panel p-5 md:p-6">
          <NewDealWidget />
        </div>
      </div>
    </PageContainer>
  );
}
