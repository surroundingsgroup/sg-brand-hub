// The signed-in person's Inbox: their slice of the All Projects conversations
// (lib/monday/inbox.ts) plus when they last looked, which drives the badge.
//
// "Last looked" lives on the person's sign-in account (app_metadata, writable
// only with the service key), so it follows them between phone and desktop
// without a table of its own.

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { fetchBoardThreads, inboxFor, mondayUserForEmail, type InboxEntry, type InboxViewer } from "@/lib/monday/inbox";

// Someone who has never opened the Inbox starts with the last two days unread.
const FIRST_LOOK_MS = 2 * 24 * 3600 * 1000;

export async function getSeenAt(userId: string): Promise<string> {
  const fallback = new Date(Date.now() - FIRST_LOOK_MS).toISOString();
  try {
    const { data } = await createSupabaseAdminClient().auth.admin.getUserById(userId);
    const v = (data.user?.app_metadata as { inbox_seen_at?: string } | undefined)?.inbox_seen_at;
    return typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v : fallback;
  } catch {
    return fallback;
  }
}

export async function setSeenAt(userId: string, iso: string): Promise<void> {
  const admin = createSupabaseAdminClient();
  const { data } = await admin.auth.admin.getUserById(userId);
  const current = (data.user?.app_metadata ?? {}) as Record<string, unknown>;
  const prev = typeof current.inbox_seen_at === "string" ? current.inbox_seen_at : "";
  if (prev && prev >= iso) return; // never move it backwards
  await admin.auth.admin.updateUserById(userId, { app_metadata: { ...current, inbox_seen_at: iso } });
}

export type LoadedInbox =
  | { ok: true; me: InboxViewer; tokenOwnerId: string; seenAt: string; entries: InboxEntry[]; unread: number }
  | { ok: false; reason: "no_monday_user" | "error"; message?: string };

export async function loadInbox(user: { id: string; email: string | null; name?: string | null }): Promise<LoadedInbox> {
  if (!user.email) return { ok: false, reason: "no_monday_user" };
  try {
    const [me, board, seenAt] = await Promise.all([mondayUserForEmail(user.email, user.name ?? null), fetchBoardThreads(), getSeenAt(user.id)]);
    if (!me) return { ok: false, reason: "no_monday_user" };
    const viewer = { mondayId: me.id, name: me.name };
    const entries = inboxFor(board.threads, viewer, seenAt);
    return { ok: true, me: viewer, tokenOwnerId: board.tokenOwnerId, seenAt, entries, unread: entries.reduce((n, e) => n + e.unread, 0) };
  } catch (e) {
    return { ok: false, reason: "error", message: (e as Error).message };
  }
}
