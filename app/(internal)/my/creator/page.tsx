// My shoots — the Creator tool's home. Lists the signed-in creator's shoots
// (projects on monday that have a shoot/footage sub-item assigned to them),
// soonest first, each with its upload status (not started, uploading, uploaded).

import Link from "next/link";
import { ArrowLeft, Camera } from "lucide-react";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { findMondayPerson } from "@/lib/monday/deal-intake";
import { fetchCreatorShoots, type CreatorShoot } from "@/lib/creator/shoots";
import { PageContainer } from "@/components/shell/page-container";
import { ShootsList, type UploadStatus } from "./_components/shoots-list";

export const dynamic = "force-dynamic";

function statusFor(rows: { monday_project_id: string; status: string }[], projectId: string): UploadStatus {
  const mine = rows.filter((r) => r.monday_project_id === projectId);
  if (mine.some((r) => r.status === "done")) return "uploaded";
  if (mine.some((r) => r.status === "in_progress")) return "uploading";
  return "not_started";
}

export default async function CreatorShootsPage() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  const email = user?.email ?? null;

  const person = email ? await findMondayPerson(email).catch(() => null) : null;
  const result = person ? await fetchCreatorShoots(person.id) : { ok: false, shoots: [] as CreatorShoot[], error: "no_person" };

  // Upload statuses for these projects (RLS returns the creator's own rows).
  const projectIds = result.shoots.map((s) => s.projectId);
  let statusRows: { monday_project_id: string; status: string }[] = [];
  if (projectIds.length) {
    const { data } = await supabase.from("creator_uploads").select("monday_project_id, status").in("monday_project_id", projectIds);
    statusRows = (data ?? []) as { monday_project_id: string; status: string }[];
  }
  const statuses: Record<string, UploadStatus> = {};
  for (const s of result.shoots) statuses[s.projectId] = statusFor(statusRows, s.projectId);

  return (
    <PageContainer>
      <Link href="/my" className="mb-6 inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" />
        My Surroundings
      </Link>

      <header className="mb-8 border-b border-border/70 pb-6">
        <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">
          <Camera className="h-3.5 w-3.5" />
          Creator
        </div>
        <h1 className="mt-1.5 text-3xl font-bold tracking-tight text-foreground">My shoots</h1>
        <p className="mt-1.5 max-w-2xl text-sm text-muted-foreground">
          Pick a shoot, drop the card folder, and the hub sorts your footage into Dropbox in the standard layout. Works in Chrome or Safari on your Mac.
        </p>
      </header>

      {!person ? (
        <EmptyNote title="We could not match you to monday" body="Your hub sign-in is not linked to a monday person, so we cannot find your shoots. Ask Billy to check your monday account." />
      ) : !result.ok ? (
        <EmptyNote title="Could not load your shoots" body="monday did not answer just now. Refresh in a moment." />
      ) : result.shoots.length === 0 ? (
        <EmptyNote title="No shoots assigned to you" body="When a shoot or footage task is assigned to you on monday, it shows up here." />
      ) : (
        <ShootsList shoots={result.shoots} statuses={statuses} />
      )}
    </PageContainer>
  );
}

function EmptyNote({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border border-dashed border-border bg-panel/50 p-10 text-center">
      <p className="text-sm font-medium text-foreground">{title}</p>
      <p className="mx-auto mt-1 max-w-md text-[13px] text-muted-foreground">{body}</p>
    </div>
  );
}
