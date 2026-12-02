// Drop footage — per-project screen. Loads the project header (client, project,
// shoot date, brief link) and the signed-in creator's initials, then hands off
// to the client component that reads the card and uploads to Dropbox.

import { notFound } from "next/navigation";
import { PageContainer } from "@/components/shell/page-container";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { findMondayPerson } from "@/lib/monday/deal-intake";
import { fetchCreatorProject } from "@/lib/creator/shoots";
import { fetchBriefsForClient } from "@/lib/briefs/fetch";
import { initialsFromName } from "@/lib/creator/plan";
import { DropFootage, type CreatorProjectHeader } from "../_components/drop-footage";

export const dynamic = "force-dynamic";

function shootLabel(shootDate: string | null, shootIso: string | null): string | null {
  if (!shootDate) return null;
  const d = new Date(shootIso ?? shootDate);
  if (isNaN(d.getTime())) return shootDate;
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
}

export default async function DropFootagePage({ params }: { params: { projectId: string } }) {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  const email = user?.email ?? null;
  if (!email) notFound();

  const project = await fetchCreatorProject(params.projectId);
  if (!project) notFound();

  // Initials from the team profile name, falling back to the monday person.
  const [{ data: profile }, person] = await Promise.all([
    supabase.from("team_profiles").select("name").eq("email", email.toLowerCase()).maybeSingle(),
    findMondayPerson(email).catch(() => null),
  ]);
  const name = (profile as { name: string | null } | null)?.name ?? person?.name ?? null;
  const initials = initialsFromName(name) || email.slice(0, 2).toUpperCase();

  // Brief link: the project's own link, else match a brief by monday item id.
  let briefUrl = project.briefUrl;
  if (!briefUrl && project.clientName) {
    const briefs = await fetchBriefsForClient(project.clientName).catch(() => null);
    briefUrl = briefs?.briefs.find((b) => b.monday_item_id === project.projectId)?.url ?? null;
  }

  const header: CreatorProjectHeader = {
    projectId: project.projectId,
    projectName: project.projectName,
    clientName: project.clientName,
    shootLabel: shootLabel(project.shootDate, project.shootDateIso),
    briefUrl,
    mondayUrl: project.mondayUrl,
  };

  return (
    <PageContainer>
      <DropFootage project={header} initials={initials} creatorEmail={email} />
    </PageContainer>
  );
}
