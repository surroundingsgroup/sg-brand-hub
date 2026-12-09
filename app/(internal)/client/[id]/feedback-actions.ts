"use server";
// Ask a client for feedback on a project: the "Feedback" button on each
// Projects-tile row (and the "Ask for feedback" callout once a project wraps).
// Billy, 2026-12-09: make the survey link easy to copy and send, or send it in
// one click from the account manager. Each ask is logged to brand_activity_log
// (source hub.projects_tile.feedback_request) so the row shows when it went.

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/access";
import { FEEDBACK_SOURCE, feedbackLink, projectTitle } from "@/lib/feedback/link";
import { sendFeedbackRequestEmail } from "@/lib/feedback/email";

const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z]+/g, " ").trim();

type Input = {
  brandId: string;
  projectId: string;
  projectName: string;
  shootDate?: string | null;
  projectAm?: string | null;
};

async function brandFor(supabase: ReturnType<typeof createSupabaseServerClient>, brandId: string) {
  const { data } = await supabase.from("brands").select("business_name, submitter_name").eq("id", brandId).single();
  return data as { business_name: string; submitter_name: string | null } | null;
}

async function log(
  supabase: ReturnType<typeof createSupabaseServerClient>,
  input: Input,
  meta: { via: "email" | "link"; to?: string | null; by: string | null; byEmail: string | null }
) {
  await supabase.from("brand_activity_log").insert({
    brand_id: input.brandId,
    event_type: "requested",
    metadata: {
      source: FEEDBACK_SOURCE,
      via: meta.via,
      project_id: input.projectId,
      project_name: input.projectName,
      to: meta.to ?? null,
      by: meta.by,
      by_email: meta.byEmail,
    },
  });
}

/** Email the survey to the client from the signed-in AM. */
export async function requestFeedbackAction(
  input: Input & { to: string; greetingName: string; note: string }
): Promise<{ ok: true } | { ok: false; error: string }> {
  const to = input.to.trim();
  const note = input.note.trim().slice(0, 2000);
  if (!EMAIL.test(to)) return { ok: false, error: "Enter the client's email address." };
  if (!note) return { ok: false, error: "Add a short note for the client." };

  const supabase = createSupabaseServerClient();
  const viewer = await getViewer(supabase);
  if (!viewer.email) return { ok: false, error: "Your session expired. Refresh and sign in again." };
  const brand = await brandFor(supabase, input.brandId);
  if (!brand) return { ok: false, error: "Couldn't find this client." };

  const project = projectTitle(input.projectName, brand.business_name);
  const greetingName = input.greetingName.trim().slice(0, 80);
  const link = feedbackLink({ company: brand.business_name, project, name: brand.submitter_name, date: input.shootDate });

  // Copy the sender, and the project's AM when someone else sends it.
  const cc = [viewer.email];
  if (input.projectAm && norm(input.projectAm) !== norm(viewer.name)) {
    const { data: team } = await supabase.from("team_profiles").select("email, name");
    const am = ((team ?? []) as { email: string; name: string | null }[]).find((t) => norm(t.name) === norm(input.projectAm));
    if (am?.email) cc.push(am.email);
  }

  const sent = await sendFeedbackRequestEmail({
    to,
    greetingName,
    project,
    note,
    link,
    senderName: viewer.name || "",
    senderEmail: viewer.email,
    cc,
  });
  if (!sent.sent) {
    return {
      ok: false,
      error: sent.reason === "email_not_configured" ? "Email isn't set up here. Copy the link and send it yourself." : "The email didn't go through. Try again, or copy the link and send it yourself.",
    };
  }

  await log(supabase, input, { via: "email", to, by: viewer.name, byEmail: viewer.email });
  revalidatePath(`/client/${input.brandId}`);
  return { ok: true };
}

/** Note that someone copied the link to send it themselves. */
export async function feedbackLinkCopiedAction(input: Input): Promise<{ ok: boolean }> {
  const supabase = createSupabaseServerClient();
  const viewer = await getViewer(supabase);
  if (!viewer.email) return { ok: false };
  await log(supabase, input, { via: "link", by: viewer.name, byEmail: viewer.email });
  revalidatePath(`/client/${input.brandId}`);
  return { ok: true };
}
