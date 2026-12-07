// Inbox: the All Projects board's Monday conversations, brought into the hub.
//
// Austin and the production side still talk in Monday's item updates. This
// reads those threads (a post plus its replies), works out which ones need the
// signed-in person (they're @mentioned, or someone replied in a thread they
// started, replied in, or were tagged on), and posts their replies back into
// the same Monday thread, so whoever is on Monday sees it exactly where they
// expect and gets Monday's own "mentioned you" alert.
//
// Every API call runs on one token (Billy's). A reply from anyone else is
// signed "— Name via Surroundings" so the author survives in the data, and
// that signature is how the hub tells who really wrote a post.

import { unstable_cache, revalidateTag } from "next/cache";

const API = "https://api.monday.com/v2";
// 2025-10 is the first version with create_update's mentions_list.
const VERSION = "2025-10";
const PAGES = 3; // 100 top-level posts a page: about three weeks of the board
export const INBOX_TAG = "monday-inbox";

const boardId = () => process.env.MONDAY_BOARD_ID_ALL_PROJECTS || "7006062832";

async function mf<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const token = process.env.MONDAY_API_TOKEN;
  if (!token) throw new Error("MONDAY_API_TOKEN is not set");
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token, "API-Version": VERSION },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Monday API HTTP ${res.status}`);
  const body = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (body.errors?.length) throw new Error(`Monday API: ${body.errors.map((e) => e.message).join("; ")}`);
  if (!body.data) throw new Error("Monday API returned no data");
  return body.data;
}

// ── Shapes ───────────────────────────────────────────────────────────────────

export type InboxPost = {
  id: string;
  at: string; // ISO
  authorName: string;
  authorPhoto: string | null;
  /** Monday user id of the real author; null when a hub signature names someone we can't map. */
  authorId: string | null;
  viaHub: boolean;
  text: string; // plain text, signature removed
  mentionIds: string[];
  mentionNames: string[];
};

export type InboxThread = {
  id: string; // the top-level update's id
  itemId: string;
  itemName: string;
  client: string | null; // the item's Client label
  mondayUrl: string;
  root: InboxPost;
  replies: InboxPost[];
};

type RawCreator = { id: string; name: string; photo_thumb_small?: string | null } | null;
type RawPost = { id: string; created_at: string; body: string | null; text_body: string | null; creator: RawCreator };
export type RawUpdate = RawPost & {
  item_id: string | null;
  item: { id: string; name: string; column_values: Array<{ id: string; text: string | null }> } | null;
  replies: RawPost[] | null;
};

// ── Parsing ──────────────────────────────────────────────────────────────────

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z]/g, "");

// "…\n\n— Morgan Finger via Surroundings" (optionally followed by a "cc @…" line),
// or the "↳ Name" byline the CRM notes use.
const SIG_RE = /\n*\s*[—–-]\s*([^\n—]+?)\s+via Surroundings\s*(?:\n+\s*cc\s+([^\n]*))?\s*$/;
const BYLINE_RE = /\n\s*↳\s*([^\n]+)\s*$/;
// Posts the hub and Brief tool make on their own (project requests, footage
// handoffs, listing requests...). They come from the token owner too, but
// nobody "wrote" them: a project request belongs to the AM it names.
const AUTOMATED_RE = /^(?:\p{Extended_Pictographic}|Raw footage uploaded|Hi @|Cancellation requested|Date change requested)/u;

function cleanText(t: string): string {
  return t
    .replace(/[﻿​]/g, "")
    .replace(/ /g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function mentionsIn(body: string | null): { ids: string[]; names: string[] } {
  const ids: string[] = [];
  const names: string[] = [];
  const re = /data-mention-type="User"[^>]*data-mention-id="(\d+)"[^>]*>@?([^<]*)</g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body ?? ""))) {
    if (!ids.includes(m[1])) {
      ids.push(m[1]);
      names.push(m[2].replace(/^[^\p{L}]+/u, "").trim());
    }
  }
  return { ids, names };
}

function toPost(raw: RawPost, tokenOwnerId: string, roster: Map<string, string>): InboxPost {
  let text = cleanText(raw.text_body ?? "");
  const { ids, names } = mentionsIn(raw.body);
  let authorName = raw.creator?.name ?? "Someone";
  let authorId: string | null = raw.creator?.id ? String(raw.creator.id) : null;
  let authorPhoto = raw.creator?.photo_thumb_small ?? null;
  let viaHub = false;

  // Posts made through the hub all come from the token owner; the signature
  // says who actually wrote them.
  const sig = authorId === tokenOwnerId ? text.match(SIG_RE) ?? text.match(BYLINE_RE) : null;
  if (sig) {
    const signed = sig[1].trim();
    text = cleanText(text.slice(0, sig.index));
    viaHub = true;
    if (norm(signed) !== norm(authorName)) {
      authorName = signed;
      authorId = roster.get(norm(signed)) ?? null;
      authorPhoto = null;
    }
    // "cc @Name @Name" on hub comments: count those people as mentioned.
    const cc = sig[2];
    if (cc) {
      for (const n of cc.split("@").map((s) => s.trim()).filter(Boolean)) {
        const id = roster.get(norm(n));
        if (id && !ids.includes(id)) {
          ids.push(id);
          names.push(n);
        }
      }
    }
  }
  if (!sig && authorId === tokenOwnerId && AUTOMATED_RE.test(text)) {
    const am = text.match(/^AM:\s*(.+)$/m)?.[1]?.trim();
    authorName = am || "Surroundings";
    authorId = am ? roster.get(norm(am)) ?? null : null;
    authorPhoto = null;
    viaHub = true;
  }
  return { id: String(raw.id), at: raw.created_at, authorName, authorPhoto, authorId, viaHub, text, mentionIds: ids, mentionNames: names };
}

// ── Reading the board ────────────────────────────────────────────────────────

const POST_FIELDS = `id created_at body text_body creator { id name photo_thumb_small }`;

async function readBoard(): Promise<{ tokenOwnerId: string; updates: RawUpdate[] }> {
  const pages = await Promise.all(
    Array.from({ length: PAGES }, (_, i) =>
      mf<{ me: { id: string }; boards: Array<{ updates: RawUpdate[] }> }>(
        `query ($b: [ID!], $page: Int) {
          me { id }
          boards(ids: $b) {
            updates(limit: 100, page: $page) {
              ${POST_FIELDS}
              item_id
              item { id name column_values(ids: ["dropdown"]) { id text } }
              replies { ${POST_FIELDS} }
            }
          }
        }`,
        { b: [boardId()], page: i + 1 }
      ).catch((e) => {
        if (i === 0) throw e; // the first page has to work; later ones are a bonus
        return null;
      })
    )
  );
  const first = pages[0]!;
  const updates = pages.flatMap((p) => p?.boards?.[0]?.updates ?? []);
  return { tokenOwnerId: String(first.me.id), updates };
}

async function readRoster(): Promise<Array<{ id: string; name: string; email: string | null }>> {
  const data = await mf<{ users: Array<{ id: string; name: string; email: string | null; enabled: boolean }> }>(
    `query { users(limit: 300, kind: non_guests) { id name email enabled } }`
  );
  return (data.users ?? []).filter((u) => u.enabled).map((u) => ({ id: String(u.id), name: u.name, email: u.email?.toLowerCase() ?? null }));
}

const cachedRoster = unstable_cache(readRoster, ["monday-inbox-roster"], { revalidate: 6 * 3600 });

/** Raw board updates into threads (pure; exported for testing). */
export function buildThreads(updates: RawUpdate[], tokenOwnerId: string, roster: Array<{ id: string; name: string }>): InboxThread[] {
  const byName = new Map(roster.map((u) => [norm(u.name), u.id]));
  const seen = new Set<string>();
  const threads: InboxThread[] = [];
  for (const u of updates) {
    const itemId = u.item_id ?? u.item?.id;
    if (!itemId || seen.has(String(u.id))) continue;
    seen.add(String(u.id));
    const client = u.item?.column_values?.find((c) => c.id === "dropdown")?.text?.trim() || null;
    threads.push({
      id: String(u.id),
      itemId: String(itemId),
      itemName: u.item?.name ?? "Project",
      client,
      mondayUrl: `https://nauticalnetwork.monday.com/boards/${boardId()}/pulses/${itemId}/posts/${u.id}`,
      root: toPost(u, tokenOwnerId, byName),
      replies: (u.replies ?? []).map((r) => toPost(r, tokenOwnerId, byName)).sort((a, b) => a.at.localeCompare(b.at)),
    });
  }
  return threads;
}

/** The board's recent threads. Cached for a minute and shared by everyone
 *  (each person's view is filtered from it). */
export const fetchBoardThreads = unstable_cache(
  async (): Promise<{ tokenOwnerId: string; threads: InboxThread[] }> => {
    const [{ tokenOwnerId, updates }, roster] = await Promise.all([readBoard(), cachedRoster().catch(() => [])]);
    return { tokenOwnerId, threads: buildThreads(updates, tokenOwnerId, roster) };
  },
  ["monday-inbox-board"],
  { revalidate: 60, tags: [INBOX_TAG] }
);

/** The signed-in person as a Monday user (id + name). Matched on email first;
 *  some Monday accounts sit on another domain (Billy's is nautical.network),
 *  so then the same name before the @, then their name. */
export const mondayUserForEmail = unstable_cache(
  async (email: string, name?: string | null): Promise<{ id: string; name: string } | null> => {
    const want = email.toLowerCase();
    const roster = await cachedRoster().catch(() => []);
    const pick = (u: { id: string; name: string } | undefined) => (u ? { id: u.id, name: u.name } : null);
    const exact = roster.find((u) => u.email === want);
    if (exact) return pick(exact);
    if (!roster.length) {
      const data = await mf<{ users: Array<{ id: string; name: string }> }>(`query ($e: [String]) { users(emails: $e) { id name } }`, { e: [want] });
      return pick(data.users?.[0] ? { id: String(data.users[0].id), name: data.users[0].name } : undefined);
    }
    const local = want.split("@")[0];
    const sameLocal = roster.filter((u) => u.email?.split("@")[0] === local);
    if (sameLocal.length === 1) return pick(sameLocal[0]);
    const byName = name ? roster.filter((u) => norm(u.name) === norm(name)) : [];
    if (byName.length === 1) return pick(byName[0]);
    return null;
  },
  ["monday-inbox-user-v2"],
  { revalidate: 24 * 3600 }
);

// ── One person's inbox ───────────────────────────────────────────────────────

export type InboxEntry = InboxThread & {
  /** Posts in this thread that are for this person (ids). */
  forYou: string[];
  /** Why it's here, for the label: mentioned or a reply in their thread. */
  reason: "mention" | "reply";
  lastAt: string; // latest post for this person
  unread: number;
};

export type InboxViewer = { mondayId: string; name: string };

export function inboxFor(threads: InboxThread[], me: InboxViewer, seenAt: string): InboxEntry[] {
  const mine = (p: InboxPost) => (p.authorId ? p.authorId === me.mondayId : norm(p.authorName) === norm(me.name));
  const out: InboxEntry[] = [];
  for (const t of threads) {
    // In the thread = started it, was tagged on it, or has replied so far.
    let inThread = mine(t.root) || t.root.mentionIds.includes(me.mondayId);
    const forYou: string[] = [];
    let mentioned = false;
    if (!mine(t.root) && t.root.mentionIds.includes(me.mondayId)) {
      forYou.push(t.root.id);
      mentioned = true;
    }
    for (const r of t.replies) {
      if (mine(r)) {
        inThread = true;
        continue;
      }
      const tagged = r.mentionIds.includes(me.mondayId);
      if (tagged || inThread) forYou.push(r.id);
      if (tagged) {
        mentioned = true;
        inThread = true;
      }
    }
    if (!forYou.length) continue;
    const posts = [t.root, ...t.replies].filter((p) => forYou.includes(p.id));
    const lastAt = posts.reduce((a, p) => (p.at > a ? p.at : a), "");
    out.push({ ...t, forYou, reason: mentioned ? "mention" : "reply", lastAt, unread: posts.filter((p) => p.at > seenAt).length });
  }
  return out.sort((a, b) => b.lastAt.localeCompare(a.lastAt)).slice(0, 60);
}

// ── Replying ─────────────────────────────────────────────────────────────────

/** Post a reply into a Monday thread. Tagged people get Monday's own
 *  "mentioned you" alert (Monday adds the @Name to the end of the reply). */
export async function postThreadReply(input: {
  itemId: string;
  threadId: string;
  text: string;
  authorName: string | null; // null when the author IS the token owner
  mentionIds: string[];
}): Promise<{ id: string; at: string }> {
  const body = input.authorName ? `${input.text}\n\n— ${input.authorName} via Surroundings` : input.text;
  const mentions = input.mentionIds.filter((id) => /^\d+$/.test(id)).slice(0, 10).map((id) => ({ id, type: "User" }));
  const data = await mf<{ create_update: { id: string; created_at: string } }>(
    `mutation ($item: ID!, $parent: ID!, $body: String!, $mentions: [UpdateMention]) {
      create_update(item_id: $item, parent_id: $parent, body: $body, mentions_list: $mentions) { id created_at }
    }`,
    { item: input.itemId, parent: input.threadId, body, mentions: mentions.length ? mentions : null }
  );
  revalidateTag(INBOX_TAG);
  return { id: String(data.create_update.id), at: data.create_update.created_at };
}
