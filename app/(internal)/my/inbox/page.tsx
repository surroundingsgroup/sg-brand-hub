// Inbox: the All Projects conversations that need you (lib/monday/inbox.ts).
// Someone @mentions you on a project, or replies in a thread you started or
// joined, and it shows up here with the whole back-and-forth; your reply goes
// into the same Monday thread.

import { redirect } from "next/navigation";
import { PageContainer } from "@/components/shell/page-container";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { loadInbox } from "@/lib/inbox/load";
import { InboxView } from "./inbox-view";

export const dynamic = "force-dynamic";

const squash = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");

export default async function InboxPage() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user) redirect("/login");

  const [inbox, brandsRes] = await Promise.all([loadInbox(user), supabase.from("brands").select("id, business_name")]);
  const brandIdByName: Record<string, string> = {};
  for (const b of (brandsRes.data ?? []) as Array<{ id: string; business_name: string | null }>) {
    if (b.business_name) brandIdByName[squash(b.business_name)] = b.id;
  }

  return (
    <PageContainer className="max-w-[880px]">
      <header className="mb-6 border-b border-border/70 pb-5 md:mb-8 md:pb-6">
        <div className="text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">My Surroundings · Inbox</div>
        <h1 className="mt-1.5 text-3xl font-semibold tracking-tight text-foreground md:text-[2.25rem]">Inbox</h1>
        <p className="mt-2.5 max-w-prose text-[13px] leading-relaxed text-muted-foreground">
          Project conversations from Monday&apos;s All Projects board that need you: someone @mentioned you, or replied in a thread
          you&apos;re in. Your reply goes into the same Monday thread, so the production team sees it where they always do.
        </p>
      </header>

      {inbox.ok ? (
        <InboxView
          entries={inbox.entries.map((e) => ({ ...e, brandId: e.client ? brandIdByName[squash(e.client)] ?? null : null }))}
          me={inbox.me}
          seenAt={inbox.seenAt}
        />
      ) : inbox.reason === "no_monday_user" ? (
        <p className="rounded-xl border border-border bg-panel p-5 text-[13px] text-muted-foreground">
          Your sign-in email isn&apos;t on a Monday account, so there&apos;s no inbox to show yet.
        </p>
      ) : (
        <p className="rounded-xl border border-border bg-panel p-5 text-[13px] text-muted-foreground">
          Monday didn&apos;t answer just now. Refresh in a minute.
        </p>
      )}
    </PageContainer>
  );
}
