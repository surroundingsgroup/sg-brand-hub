"use client";
// "Comment" on a Projects-tile row. An account manager can't change the
// Monday production status from the Hub — instead they leave a note here (and
// can tag teammates), which posts as a Monday update on that project item and
// notifies anyone tagged. Author is attached server-side from the session.

import { useEffect, useMemo, useState, useTransition } from "react";
import { AtSign, Loader2, MessageSquarePlus, Send, X } from "lucide-react";
import { toast } from "sonner";
import { postProjectCommentAction } from "@/app/(internal)/client/[id]/project-actions";

type User = { id: string; name: string };

export function ProjectComment({
  brandId,
  projectId,
  projectName,
}: {
  brandId: string;
  projectId: string;
  projectName: string;
}) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [tags, setTags] = useState<User[]>([]);
  const [users, setUsers] = useState<User[] | null>(null);
  const [q, setQ] = useState("");
  const [picking, setPicking] = useState(false);
  const [pending, startTransition] = useTransition();

  // Load the taggable team the first time the composer opens.
  useEffect(() => {
    if (!open || users !== null) return;
    let live = true;
    fetch(`/client/${brandId}/team`)
      .then((r) => (r.ok ? r.json() : { users: [] }))
      .then((j) => live && setUsers(Array.isArray(j.users) ? j.users : []))
      .catch(() => live && setUsers([]));
    return () => {
      live = false;
    };
  }, [open, users, brandId]);

  const matches = useMemo(() => {
    if (!users) return [];
    const needle = q.trim().toLowerCase();
    const chosen = new Set(tags.map((t) => t.id));
    return users
      .filter((u) => !chosen.has(u.id) && (!needle || u.name.toLowerCase().includes(needle)))
      .slice(0, 6);
  }, [users, q, tags]);

  function submit() {
    const body = text.trim();
    if (!body || pending) return;
    startTransition(async () => {
      const res = await postProjectCommentAction({ brandId, projectId, projectName, body, tags });
      if (!res.ok) {
        toast.error(`Couldn't post the comment: ${res.error}`);
        return;
      }
      toast.success(tags.length ? "Comment posted — tagged teammates notified" : "Comment posted to Monday");
      setText("");
      setTags([]);
      setQ("");
      setPicking(false);
      setOpen(false);
    });
  }

  if (!open) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          setOpen(true);
        }}
        title="Leave a note on this project (posts to Monday)"
        className="tap-target inline-flex flex-shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-border px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
      >
        <MessageSquarePlus className="h-3 w-3" />
        Comment
      </button>
    );
  }

  return (
    <div className="w-full rounded-lg border border-border/80 bg-background p-2 sm:w-80" onClick={(e) => e.preventDefault()}>
      <div className="mb-1.5 flex items-center justify-between">
        <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Comment on Monday</span>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            setOpen(false);
          }}
          aria-label="Close"
          className="text-muted-foreground hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <textarea
        autoFocus
        rows={3}
        value={text}
        disabled={pending}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
        placeholder="A note for the production team on this project…"
        className="w-full resize-none bg-transparent text-[13px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/70"
      />

      {/* Tagged people */}
      {tags.length ? (
        <div className="mb-1 mt-1 flex flex-wrap gap-1">
          {tags.map((u) => (
            <span key={u.id} className="inline-flex items-center gap-1 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground">
              {u.name}
              <button type="button" onClick={() => setTags((cur) => cur.filter((t) => t.id !== u.id))} aria-label={`Remove ${u.name}`} className="text-muted-foreground hover:text-foreground">
                <X className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      ) : null}

      {/* Tag control */}
      {picking ? (
        <div className="relative mt-1">
          <input
            autoFocus
            value={q}
            disabled={pending}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                setPicking(false);
                setQ("");
              } else if (e.key === "Enter" && matches[0]) {
                e.preventDefault();
                setTags((cur) => [...cur, matches[0]]);
                setQ("");
              }
            }}
            placeholder={users === null ? "Loading team…" : "Type a name to tag…"}
            className="w-full rounded-md border border-border bg-panel px-2 py-1 text-[12.5px] text-foreground outline-none focus:border-foreground/40"
          />
          {q.trim() && matches.length ? (
            <ul className="absolute left-0 right-0 top-full z-30 mt-1 max-h-44 overflow-auto rounded-md border border-border bg-panel py-1 shadow-lg">
              {matches.map((u) => (
                <li key={u.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setTags((cur) => [...cur, u]);
                      setQ("");
                    }}
                    className="block w-full px-3 py-1.5 text-left text-[12.5px] text-foreground hover:bg-secondary"
                  >
                    {u.name}
                  </button>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      <div className="mt-2 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPicking((v) => !v)}
          title="Tag a teammate (they get notified)"
          className="inline-flex items-center gap-1 rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/40 hover:text-foreground"
        >
          <AtSign className="h-3 w-3" />
          Tag
        </button>
        <span className="hidden text-[10px] text-muted-foreground/70 sm:inline">⌘↵ to post</span>
        <button
          type="button"
          disabled={pending || !text.trim()}
          onClick={submit}
          className="ml-auto inline-flex h-7 items-center gap-1.5 rounded-full bg-foreground px-3 text-[12px] font-semibold text-background transition-opacity disabled:opacity-40"
        >
          {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
          {pending ? "Posting" : "Post"}
        </button>
      </div>
    </div>
  );
}
