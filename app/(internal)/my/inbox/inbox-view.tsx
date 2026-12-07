"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowUpRight, AtSign, CornerDownLeft, CornerUpLeft, Loader2, RefreshCw } from "lucide-react";
import { cn, initials } from "@/lib/utils";
import type { InboxEntry, InboxPost, InboxViewer } from "@/lib/monday/inbox";
import { INBOX_SEEN_EVENT } from "@/lib/inbox/events";
import { markInboxSeen, replyInThread } from "./actions";

type Entry = InboxEntry & { brandId: string | null };
type Filter = "all" | "unread" | "mentions";


function timeAgo(iso: string): string {
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (!Number.isFinite(s)) return "";
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Post text with its @mentions picked out. */
function PostText({ post }: { post: InboxPost }) {
  const names = post.mentionNames.filter(Boolean);
  if (!names.length) return <>{post.text}</>;
  const re = new RegExp(`(@(?:${names.map(escapeRe).join("|")}))`, "g");
  const parts = post.text.split(re);
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <span key={i} className="font-medium text-accent-foreground">
            {p}
          </span>
        ) : (
          <Fragment key={i}>{p}</Fragment>
        )
      )}
    </>
  );
}

function Avatar({ post }: { post: InboxPost }) {
  if (post.authorPhoto) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={post.authorPhoto} alt="" className="h-7 w-7 flex-none rounded-full object-cover" />;
  }
  return (
    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-full bg-secondary text-[10px] font-semibold text-secondary-foreground">
      {initials(post.authorName)}
    </span>
  );
}

function Post({ post, fresh, isMe }: { post: InboxPost; fresh: boolean; isMe: boolean }) {
  return (
    <div className={cn("relative flex gap-2.5 rounded-lg py-2 pl-2 pr-1", fresh && "bg-accent-soft/50")}>
      {fresh ? <span className="absolute left-0 top-2 bottom-2 w-[3px] rounded-full bg-accent" aria-hidden /> : null}
      <Avatar post={post} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="truncate text-[12.5px] font-semibold text-foreground">{isMe ? "You" : post.authorName}</span>
          <span className="flex-none text-[11px] text-muted-foreground">{timeAgo(post.at)}</span>
          {fresh ? <span className="flex-none text-[10px] font-semibold uppercase tracking-wide text-accent-foreground">New</span> : null}
        </div>
        <p className="mt-0.5 whitespace-pre-wrap break-words text-[13px] leading-relaxed text-foreground/90">
          <PostText post={post} />
        </p>
      </div>
    </div>
  );
}

function Composer({ entry, me, onPosted }: { entry: Entry; me: InboxViewer; onPosted: (p: InboxPost) => void }) {
  const posts = [entry.root, ...entry.replies];
  // Who can be tagged: everyone else who has posted here, latest first.
  const people = useMemo(() => {
    const out: Array<{ id: string; name: string }> = [];
    for (const p of [...posts].reverse()) {
      if (!p.authorId || p.authorId === me.mondayId || out.some((o) => o.id === p.authorId)) continue;
      out.push({ id: p.authorId, name: p.authorName });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.root.id, entry.replies.length, me.mondayId]);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [tagged, setTagged] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);

  function start() {
    setOpen(true);
    // Like Monday's own Reply: tag whoever wrote last (if it wasn't you).
    if (!text && !tagged.length && people[0]) setTagged([people[0].id]);
    window.setTimeout(() => ref.current?.focus(), 0);
  }

  async function send() {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    const res = await replyInThread({ threadId: entry.id, text: body, mentionIds: tagged });
    setBusy(false);
    if (!res.ok) {
      toast.error(res.error);
      return;
    }
    onPosted(res.post);
    setText("");
    setTagged([]);
    setOpen(false);
    toast.success(tagged.length ? "Replied in Monday and tagged them." : "Replied in Monday.");
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={start}
        className="mt-1 inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-1.5 text-[12.5px] font-medium text-foreground transition-colors hover:border-foreground/40"
      >
        <CornerUpLeft className="h-3.5 w-3.5" /> Reply
      </button>
    );
  }

  return (
    <div className="mt-2 rounded-xl border border-border bg-secondary/30 p-2.5">
      {people.length ? (
        <div className="mb-2 flex flex-wrap items-center gap-1">
          <span className="mr-0.5 inline-flex items-center gap-1 text-[11px] text-muted-foreground">
            <AtSign className="h-3 w-3" /> Tag
          </span>
          {people.map((p) => {
            const on = tagged.includes(p.id);
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setTagged((t) => (on ? t.filter((x) => x !== p.id) : [...t, p.id]))}
                className={cn(
                  "rounded-full border px-2.5 py-0.5 text-[11.5px] font-medium transition-colors",
                  on ? "border-accent/50 bg-accent-soft text-accent-foreground" : "border-border bg-panel text-muted-foreground hover:text-foreground"
                )}
              >
                @{p.name}
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="flex items-end gap-1.5">
        <textarea
          ref={ref}
          rows={3}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              send();
            }
            if (e.key === "Escape" && !text) setOpen(false);
          }}
          placeholder="Write a reply… (⌘↵ to send)"
          className="w-full resize-none rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground outline-none transition-colors focus:border-foreground/45"
        />
        <button
          type="button"
          onClick={send}
          disabled={!text.trim() || busy}
          aria-label="Send reply"
          className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-accent text-[hsl(30_25%_12%)] transition-opacity disabled:opacity-40"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CornerDownLeft className="h-4 w-4" />}
        </button>
      </div>
      <p className="mt-1.5 text-[11px] text-muted-foreground">
        Posts as a reply on this Monday update{tagged.length ? "; tagged people get Monday's mention alert" : ""}.
      </p>
    </div>
  );
}

function ThreadCard({ entry, me, seenAt }: { entry: Entry; me: InboxViewer; seenAt: string }) {
  const [replies, setReplies] = useState(entry.replies);
  const [expanded, setExpanded] = useState(false);
  const live = { ...entry, replies };
  const mine = (p: InboxPost) => (p.authorId ? p.authorId === me.mondayId : p.authorName === me.name);
  const fresh = (p: InboxPost) => entry.forYou.includes(p.id) && p.at > seenAt;

  // Long threads: keep the opening post and the last three replies in view.
  const SHOW = 3;
  const hidden = expanded ? 0 : Math.max(0, replies.length - SHOW);
  const shown = replies.slice(hidden);
  const [project, ...rest] = entry.itemName.split("|").map((s) => s.trim());
  const title = rest.length ? rest.join(" | ") : project;

  return (
    <article className="rounded-2xl border border-border bg-panel p-3.5 md:p-4">
      <div className="mb-1.5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]">
            <span
              className={cn(
                "rounded-full px-2 py-0.5 font-semibold uppercase tracking-wide",
                entry.reason === "mention" ? "bg-accent-soft text-accent-foreground" : "bg-secondary text-muted-foreground"
              )}
            >
              {entry.reason === "mention" ? "Mentioned you" : "Reply in your thread"}
            </span>
            {entry.client ? (
              entry.brandId ? (
                <Link href={`/client/${entry.brandId}`} className="font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                  {entry.client}
                </Link>
              ) : (
                <span className="font-medium text-muted-foreground">{entry.client}</span>
              )
            ) : null}
          </div>
          <h2 className="mt-1 text-[15px] font-semibold leading-snug tracking-tight text-foreground">{title}</h2>
        </div>
        <a
          href={entry.mondayUrl}
          target="_blank"
          rel="noreferrer"
          className="inline-flex flex-none items-center gap-1 rounded-md px-2 py-1 text-[11.5px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          Monday <ArrowUpRight className="h-3.5 w-3.5" />
        </a>
      </div>

      <Post post={entry.root} fresh={fresh(entry.root)} isMe={mine(entry.root)} />
      {replies.length ? (
        <div className="ml-[18px] border-l border-border pl-3">
          {hidden ? (
            <button type="button" onClick={() => setExpanded(true)} className="py-1.5 text-[12px] font-medium text-muted-foreground hover:text-foreground">
              Show {hidden} earlier {hidden === 1 ? "reply" : "replies"}
            </button>
          ) : null}
          {shown.map((r) => (
            <Post key={r.id} post={r} fresh={fresh(r)} isMe={mine(r)} />
          ))}
        </div>
      ) : null}
      <div className="ml-[18px] pl-3">
        <Composer entry={live} me={me} onPosted={(p) => setReplies((rs) => [...rs, p])} />
      </div>
    </article>
  );
}

export function InboxView({ entries, me, seenAt }: { entries: Entry[]; me: InboxViewer; seenAt: string }) {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const [refreshing, setRefreshing] = useState(false);
  const loadedAt = useRef(Date.now());
  const unread = entries.filter((e) => e.unread > 0).length;
  const mentions = entries.filter((e) => e.reason === "mention").length;

  // Opening the Inbox clears the badge (the "New" marks stay for this visit).
  useEffect(() => {
    const latest = entries.reduce((a, e) => (e.lastAt > a ? e.lastAt : a), "");
    if (!latest || latest <= seenAt) return;
    const t = window.setTimeout(() => {
      markInboxSeen(latest).then(() => window.dispatchEvent(new Event(INBOX_SEEN_EVENT)));
    }, 1200);
    return () => window.clearTimeout(t);
  }, [entries, seenAt]);

  // Coming back to the tab after a while picks up new replies.
  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - loadedAt.current < 60_000) return;
      loadedAt.current = Date.now();
      router.refresh();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [router]);

  const list = entries.filter((e) => (filter === "unread" ? e.unread > 0 : filter === "mentions" ? e.reason === "mention" : true));

  const chip = (key: Filter, label: string, n?: number) => (
    <button
      type="button"
      onClick={() => setFilter(key)}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[12px] font-medium transition-colors",
        filter === key ? "border-foreground bg-foreground text-background" : "border-border bg-panel text-muted-foreground hover:text-foreground"
      )}
    >
      {label}
      {n ? <span className={cn("text-[11px]", filter === key ? "opacity-70" : "")}>{n}</span> : null}
    </button>
  );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-1.5">
        {chip("all", "All", entries.length)}
        {chip("unread", "New", unread)}
        {chip("mentions", "Mentions", mentions)}
        <button
          type="button"
          onClick={() => {
            setRefreshing(true);
            loadedAt.current = Date.now();
            router.refresh();
            window.setTimeout(() => setRefreshing(false), 1200);
          }}
          className="ml-auto inline-flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] text-muted-foreground transition-colors hover:text-foreground"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", refreshing && "animate-spin")} /> Refresh
        </button>
      </div>

      {list.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-6 text-center text-[13px] text-muted-foreground">
          {entries.length === 0
            ? "Nothing needs you right now. When someone @mentions you on a project, or replies in a thread you're in, it lands here."
            : "Nothing here under this filter."}
        </p>
      ) : (
        <div className="space-y-3">
          {list.map((e) => (
            <ThreadCard key={e.id} entry={e} me={me} seenAt={seenAt} />
          ))}
        </div>
      )}
    </div>
  );
}
