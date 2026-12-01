// New project request — the hub's native, AI-assisted way to kick off a brief.
// Pick the client, dump notes (type, dictate, or drop a screenshot), and the
// Brief tool's AI drafts the full brief in our voice, then opens it to finish.

import Link from "next/link";
import { ChevronLeft, Sparkles } from "lucide-react";
import { PageContainer } from "@/components/shell/page-container";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { RequestForm } from "@/components/my/request-form";

export const dynamic = "force-dynamic";

export default async function NewRequestPage() {
  const supabase = createSupabaseServerClient();
  const { data } = await supabase
    .from("brands")
    .select("id, business_name, am")
    .order("business_name", { ascending: true });

  const clients = (data ?? []).filter((b) => (b.business_name ?? "").trim()) as {
    id: string;
    business_name: string;
    am: string | null;
  }[];

  return (
    <PageContainer>
      <div className="mx-auto max-w-2xl">
        <Link href="/my" className="mb-4 hidden items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground md:inline-flex">
          <ChevronLeft className="h-4 w-4" /> My Surroundings
        </Link>
        <header className="mb-5 flex items-start gap-3">
          <span className="flex h-10 w-10 flex-none items-center justify-center rounded-xl bg-accent-soft text-accent-foreground">
            <Sparkles className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-foreground">New project request</h1>
            <p className="mt-0.5 text-[14px] text-muted-foreground">
              Pick the client, dump what you know — type it, say it, or drop a screenshot. AI drafts the brief in our voice, then opens it for you to finish.
            </p>
          </div>
        </header>
        <RequestForm clients={clients} />
      </div>
    </PageContainer>
  );
}
