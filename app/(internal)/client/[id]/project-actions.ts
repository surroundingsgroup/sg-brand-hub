"use server";
// Server actions exposed to the Projects tile so the AM can mutate
// Monday items without leaving the client profile. Each action:
//   • Logs an entry to brand_activity_log so the Activity tile picks it up
//   • Revalidates the client profile so the UI reflects the new status
//
// Caller supplies the Hub brand id (for revalidation + activity log) and
// the Monday item id + new label.

import { revalidatePath } from "next/cache";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { changeProjectStatus, changeProjectShootDate, setProjectStatusCreatingLabel, notifyUsersOnItem } from "@/lib/monday/projects-mutate";
import { postUpdate } from "@/lib/monday/client";
import { getViewer } from "@/lib/access";

// Who every AM request is routed to: the project coordinator and the creative
// lead. Monday user ids on the surroundingsgroup.com account.
const COORDINATOR_ID = "32300148"; // Justin Tarr — project coordinator
const CREATIVE_LEAD_ID = "17204758"; // Austin Tompkins — creative lead
const REQUEST_RECIPIENTS = [COORDINATOR_ID, CREATIVE_LEAD_ID];

// Main Project Status labels an AM request moves the board item to, so the
// coordinator has clarity in the board view even if the tag/notification is
// missed. Distinct from the production statuses and from the separate "AM
// Request" flag column; created on the board the first time they're used.
const CANCEL_STATUS = "Cancel Requested";
const RESCHEDULE_STATUS = "Reschedule Requested";

export async function changeProjectStatusAction(input: {
  brandId: string;
  projectId: string;
  projectName: string;
  newLabel: string;
}) {
  try {
    await changeProjectStatus(input.projectId, input.newLabel);
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }

  const supabase = createSupabaseServerClient();
  await supabase.from("brand_activity_log").insert({
    brand_id: input.brandId,
    event_type: "edited",
    metadata: {
      source: "hub.projects_tile.status_change",
      project_id: input.projectId,
      project_name: input.projectName,
      new_status: input.newLabel,
    },
  });

  revalidatePath(`/client/${input.brandId}`);
  return { ok: true as const };
}

export async function changeProjectShootDateAction(input: {
  brandId: string;
  projectId: string;
  projectName: string;
  newDate: string;            // YYYY-MM-DD, or "" to clear
  newTime?: string;           // HH:mm, optional
}) {
  try {
    const time = input.newTime ? `${input.newTime}:00` : undefined;
    await changeProjectShootDate(
      input.projectId,
      input.newDate || null,
      time
    );
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }

  const supabase = createSupabaseServerClient();
  await supabase.from("brand_activity_log").insert({
    brand_id: input.brandId,
    event_type: "edited",
    metadata: {
      source: "hub.projects_tile.shoot_date_change",
      project_id: input.projectId,
      project_name: input.projectName,
      new_date: input.newDate || null,
      new_time: input.newTime || null,
    },
  });

  revalidatePath(`/client/${input.brandId}`);
  return { ok: true as const };
}

// Post a comment on a Monday project as a Monday "update" on that item. This
// is how an account manager weighs in on a project from the Hub — they don't
// change the production status here, they leave a note the production team
// sees on the board. The author is taken from the session, not the client.
export async function postProjectCommentAction(input: {
  brandId: string;
  projectId: string;
  projectName: string;
  body: string;
  tags?: { id: string; name: string }[]; // Monday users to tag + notify
}) {
  const text = input.body.trim();
  if (!text) return { ok: false as const, error: "Write something first." };
  if (text.length > 4000) return { ok: false as const, error: "That comment is too long." };

  const supabase = createSupabaseServerClient();
  const viewer = await getViewer(supabase);
  const author = viewer.name || "A teammate";

  // Tagged teammates: named in the comment and sent a Monday notification.
  const tags = (input.tags ?? []).filter((t) => /^\d+$/.test(t.id) && t.name?.trim()).slice(0, 10);
  const cc = tags.length ? `\n\ncc ${tags.map((t) => `@${t.name.trim()}`).join(" ")}` : "";

  try {
    await postUpdate({ itemId: input.projectId, body: `${text}\n\n— ${author} via Surroundings${cc}` });
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }

  if (tags.length) {
    await notifyUsersOnItem(
      tags.map((t) => t.id),
      input.projectId,
      `${author} tagged you on ${input.projectName}: ${text.slice(0, 120)}`
    ).catch(() => null);
  }

  await supabase.from("brand_activity_log").insert({
    brand_id: input.brandId,
    event_type: "commented",
    metadata: {
      source: "hub.projects_tile.comment",
      project_id: input.projectId,
      project_name: input.projectName,
      author,
      tagged: tags.map((t) => t.name),
      body: text.slice(0, 500),
    },
  });

  revalidatePath(`/client/${input.brandId}`);
  return { ok: true as const };
}

// Request a shoot-date change on a project. An account manager can't move the
// Monday date themselves (that's the project coordinator's call) — this posts
// the request as a Monday update, moves the item's main Project Status to
// "Reschedule Requested" / "Cancel Requested" so it's visible in the board view
// as a fail-safe, and notifies Justin (coordinator) + Austin (creative lead).
export async function requestProjectChangeAction(input: {
  brandId: string;
  projectId: string;
  projectName: string;
  kind: "date" | "cancel";
  requestedDate?: string; // YYYY-MM-DD (date requests only)
  reason: string;
}) {
  const reason = input.reason.trim();
  if (!reason) return { ok: false as const, error: "Add the reason / client context." };
  if (reason.length > 4000) return { ok: false as const, error: "That note is too long." };

  const supabase = createSupabaseServerClient();
  const viewer = await getViewer(supabase);
  const author = viewer.name || "An account manager";
  const isCancel = input.kind === "cancel";
  const dateLabel = /^\d{4}-\d{2}-\d{2}$/.test(input.requestedDate ?? "")
    ? new Date(`${input.requestedDate}T12:00:00`).toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        year: "numeric",
      })
    : "a new date (not set yet)";

  const headline = isCancel ? "Cancellation requested" : "Date change requested";
  const body = [
    `${headline} — ${author} (via Surroundings)`,
    ...(isCancel ? [] : [`Requested new date: ${dateLabel}`]),
    `Reason: ${reason}`,
    `cc Justin Tarr (coordinator), Austin Tompkins (creative lead)`,
  ].join("\n");

  // The update is the record — if it fails, the request didn't land.
  try {
    await postUpdate({ itemId: input.projectId, body });
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }

  // Fail-safes, best-effort: move the main Project Status (so the coordinator
  // sees it in the board view even if the tag/notification is missed) and notify
  // the coordinator + creative lead directly.
  const requestStatus = isCancel ? CANCEL_STATUS : RESCHEDULE_STATUS;
  await setProjectStatusCreatingLabel(input.projectId, requestStatus).catch(() => null);
  await notifyUsersOnItem(
    REQUEST_RECIPIENTS,
    input.projectId,
    isCancel
      ? `Cancellation requested on ${input.projectName} (by ${author})`
      : `Date change requested on ${input.projectName} → ${dateLabel} (by ${author})`
  ).catch(() => null);

  await supabase.from("brand_activity_log").insert({
    brand_id: input.brandId,
    event_type: "requested",
    metadata: {
      source: `hub.projects_tile.${isCancel ? "cancel" : "date_change"}_request`,
      project_id: input.projectId,
      project_name: input.projectName,
      author,
      requested_date: input.requestedDate || null,
      new_status: requestStatus,
      reason: reason.slice(0, 500),
    },
  });

  revalidatePath(`/client/${input.brandId}`);
  return { ok: true as const };
}
