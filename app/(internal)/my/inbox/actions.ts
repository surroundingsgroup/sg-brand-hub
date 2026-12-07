"use server";

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";
import { fetchBoardThreads, mondayUserForEmail, postThreadReply, type InboxPost } from "@/lib/monday/inbox";
import { setSeenAt } from "@/lib/inbox/load";

async function signedIn() {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user?.email || !isEmailAllowed(user.email)) return null;
  return user as { id: string; email: string; name: string | null };
}

/** Reply in a Monday thread from the Inbox. Lands as a reply on the same
 *  Monday update; tagged people get Monday's "mentioned you" alert. */
export async function replyInThread(input: { threadId: string; text: string; mentionIds: string[] }) {
  const user = await signedIn();
  if (!user) return { ok: false as const, error: "Sign in again." };
  const text = input.text.replace(/\r/g, "").trim();
  if (!text) return { ok: false as const, error: "Write something first." };
  if (text.length > 4000) return { ok: false as const, error: "That reply is too long." };

  // Only reply to a thread that's really on the board (and use its item id
  // from Monday, not from the browser).
  const [board, me] = await Promise.all([fetchBoardThreads(), mondayUserForEmail(user.email, user.name)]);
  const thread = board.threads.find((t) => t.id === String(input.threadId));
  if (!thread) return { ok: false as const, error: "That conversation isn't on the board anymore. Refresh and try again." };
  if (!me) return { ok: false as const, error: "Your email isn't a Monday user, so replies can't be posted for you." };

  // Replies post from the token owner's account; anyone else signs theirs.
  const authorName = me.id === board.tokenOwnerId ? null : me.name;
  const mentionIds = Array.from(new Set(input.mentionIds.map(String))).filter((id) => id !== me.id);

  try {
    const res = await postThreadReply({ itemId: thread.itemId, threadId: thread.id, text, authorName, mentionIds });
    const mentionNames = mentionIds.map((id) => [thread.root, ...thread.replies].find((p) => p.authorId === id)?.authorName ?? "").filter(Boolean);
    const post: InboxPost = {
      id: res.id,
      at: res.at || new Date().toISOString(),
      authorName: me.name,
      authorPhoto: null,
      authorId: me.id,
      viaHub: true,
      text: mentionNames.length ? `${text} ${mentionNames.map((n) => `@${n}`).join(" ")}` : text,
      mentionIds,
      mentionNames,
    };
    return { ok: true as const, post };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

/** Mark everything up to `upTo` as seen (clears the badge). */
export async function markInboxSeen(upTo: string) {
  const user = await signedIn();
  if (!user) return { ok: false as const };
  const t = Date.parse(upTo);
  if (Number.isNaN(t)) return { ok: false as const };
  // Never ahead of now (a clock-skewed browser can't hide future posts).
  const iso = new Date(Math.min(t, Date.now())).toISOString();
  await setSeenAt(user.id, iso).catch(() => undefined);
  return { ok: true as const };
}
