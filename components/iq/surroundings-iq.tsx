"use client";

// Surroundings IQ — the hub's search and its brain, in one place.
//
// Type and it searches everything you can see as you type: clients, people,
// pages, company events, and for sales the deals, prospects and contacts
// (those open in their drawer right here, over whatever page you're on). Ask
// a question and the AI answers from live data, with links to the records it
// used, and you can keep asking follow-ups.
//
// Opens with ⌘K / Ctrl+K anywhere, the rail's IQ button, the phone's IQ tab,
// or openIq() from any component. Mounted once in the internal layout, so an
// answer survives navigating to one of its links and reopening.

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUpRight,
  Building2,
  CalendarDays,
  Check,
  ChevronRight,
  Contact,
  Copy,
  CornerDownLeft,
  Handshake,
  LayoutGrid,
  RotateCcw,
  Sparkles,
  Target,
  UserRound,
  X,
} from "lucide-react";
import { DealDrawer } from "@/components/my/deal-drawer";
import { ProspectDrawer } from "@/components/my/prospect-drawer";
import { ContactDrawer } from "@/components/my/contact-drawer";
import type { IqItem, IqKind } from "@/lib/iq/index";

// ── open from anywhere ───────────────────────────────────────────────────────
export function openIq(detail: { q?: string; ask?: boolean } = {}) {
  window.dispatchEvent(new CustomEvent("sg:iq", { detail }));
}

// ── index cache (module level: survives the palette closing) ────────────────
type IqScopeLite = { sales: boolean; leadership: boolean; name: string | null };
type IndexCache = { core: IqItem[] | null; sales: IqItem[] | null; scope: IqScopeLite | null; at: number; loading: boolean };
const cache: IndexCache = { core: null, sales: null, scope: null, at: 0, loading: false };
const STALE_MS = 5 * 60 * 1000;

async function loadPart(part: "core" | "sales"): Promise<{ items: IqItem[]; scope: IqScopeLite | null }> {
  const r = await fetch(`/api/iq/index?part=${part}`, { cache: "no-store" });
  if (!r.ok) return { items: [], scope: null };
  const j = (await r.json()) as { items?: IqItem[]; scope?: IqScopeLite };
  return { items: j.items ?? [], scope: j.scope ?? null };
}

// ── search ───────────────────────────────────────────────────────────────────
const KIND_META: Record<IqKind, { label: string; icon: typeof Building2; boost: number; limit: number }> = {
  client: { label: "Clients", icon: Building2, boost: 8, limit: 6 },
  deal: { label: "Deals", icon: Handshake, boost: 6, limit: 5 },
  page: { label: "Pages", icon: LayoutGrid, boost: 6, limit: 5 },
  person: { label: "People", icon: UserRound, boost: 5, limit: 4 },
  prospect: { label: "Prospects", icon: Target, boost: 3, limit: 4 },
  event: { label: "Company events", icon: CalendarDays, boost: 3, limit: 3 },
  contact: { label: "Contacts", icon: Contact, boost: 0, limit: 5 },
};
const DRAWER_KINDS = new Set<IqKind>(["deal", "prospect", "contact"]);

function scoreItem(item: IqItem, tokens: string[], full: string): number {
  const t = item.t.toLowerCase();
  const s = item.s.toLowerCase();
  let total = 0;
  for (const tok of tokens) {
    let best = 0;
    if (t.startsWith(tok)) best = 30;
    else if (t.includes(` ${tok}`) || t.includes(`-${tok}`) || t.includes(`(${tok}`)) best = 22;
    else if (t.includes(tok)) best = 14;
    else if (s.includes(tok)) best = 8;
    else if (item.h.includes(tok)) best = 5;
    if (!best) return 0;
    total += best;
  }
  if (t === full) total += 40;
  else if (t.startsWith(full)) total += 18;
  return total + KIND_META[item.k].boost;
}

type Group = { kind: IqKind; items: IqItem[]; top: number };

function searchIndex(items: IqItem[], q: string): Group[] {
  const full = q.trim().toLowerCase();
  if (!full) return [];
  const tokens = full.split(/\s+/).filter(Boolean);
  const byKind = new Map<IqKind, Array<{ item: IqItem; score: number }>>();
  for (const item of items) {
    const sc = scoreItem(item, tokens, full);
    if (!sc) continue;
    const arr = byKind.get(item.k) ?? [];
    arr.push({ item, score: sc });
    byKind.set(item.k, arr);
  }
  const groups: Group[] = [];
  for (const [kind, arr] of byKind) {
    arr.sort((a, b) => b.score - a.score || a.item.t.localeCompare(b.item.t));
    groups.push({ kind, items: arr.slice(0, KIND_META[kind].limit).map((x) => x.item), top: arr[0].score });
  }
  return groups.sort((a, b) => b.top - a.top);
}

const QUESTION = /^(who|what|when|where|why|how|which|whose|list|show|pull|find|give|compare|summari[sz]e|draft|write|tell|can|could|should|would|is|are|was|were|do|does|did|any|have|has|who's|what's|where's|when's|how's|prep|brief|catch me up)\b/i;
const looksLikeQuestion = (q: string) => /\?\s*$/.test(q) || QUESTION.test(q.trim()) || q.trim().split(/\s+/).length >= 4;

// ── recents ─────────────────────────────────────────────────────────────────
const RECENT_KEY = "sg-iq-recent";
function readRecent(): IqItem[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? (v as IqItem[]).slice(0, 6) : [];
  } catch {
    return [];
  }
}
function pushRecent(item: IqItem) {
  try {
    const next = [item, ...readRecent().filter((r) => !(r.k === item.k && r.id === item.id))].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
}

// ── answers ─────────────────────────────────────────────────────────────────
type Turn = { q: string; a: string; status: string | null; done: boolean; error: string | null };
type DrawerState = { kind: "deal" | "prospect" | "contact"; id: string; name: string } | null;

const LINK_RE = /\[([^\]]+)\]\(([^)\s]+)\)|(https?:\/\/[^\s)\]]+)/g;

function InlineText({ text, onIqLink, onNavigate }: { text: string; onIqLink: (target: string, label: string) => void; onNavigate: () => void }) {
  const clean = text.replace(/\*\*(.+?)\*\*/g, "$1");
  const parts: React.ReactNode[] = [];
  let last = 0;
  let m: RegExpExecArray | null;
  LINK_RE.lastIndex = 0;
  while ((m = LINK_RE.exec(clean))) {
    if (m.index > last) parts.push(clean.slice(last, m.index));
    const label = m[1] ?? m[3];
    const target = m[2] ?? m[3];
    const key = `${m.index}-${target}`;
    const cls = "font-medium text-foreground underline decoration-accent decoration-[1.5px] underline-offset-[3px] hover:decoration-foreground";
    if (target.startsWith("iq:")) {
      parts.push(
        <button key={key} type="button" onClick={() => onIqLink(target, label)} className={cls}>
          {label}
        </button>,
      );
    } else if (target.startsWith("/")) {
      parts.push(
        <Link key={key} href={target} onClick={onNavigate} className={cls}>
          {label}
        </Link>,
      );
    } else if (/^https:\/\//.test(target)) {
      const short = m[3] ? target.replace(/^https:\/\/(www\.)?/, "").slice(0, 42) + (target.length > 50 ? "…" : "") : label;
      parts.push(
        <a key={key} href={target} target="_blank" rel="noopener noreferrer" className={cls}>
          {short}
        </a>,
      );
    } else {
      parts.push(label);
    }
    last = m.index + m[0].length;
  }
  if (last < clean.length) parts.push(clean.slice(last));
  return <>{parts}</>;
}

function AnswerBody({ text, onIqLink, onNavigate }: { text: string; onIqLink: (t: string, l: string) => void; onNavigate: () => void }) {
  // Lines starting with "- " become a list; everything else a paragraph.
  const blocks: Array<{ list: boolean; lines: string[] }> = [];
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      blocks.push({ list: false, lines: [] });
      continue;
    }
    const isItem = /^\s*[-•]\s+/.test(line);
    const body = isItem ? line.replace(/^\s*[-•]\s+/, "") : line.replace(/^#+\s*/, "");
    const prev = blocks[blocks.length - 1];
    if (prev && prev.list === isItem && prev.lines.length) prev.lines.push(body);
    else blocks.push({ list: isItem, lines: [body] });
  }
  const shown = blocks.filter((b) => b.lines.length);
  // A short lone line right before more content ("Contract", "Deals:") is a
  // section label, so it reads as one rather than as a sentence.
  const isLabel = (b: { list: boolean; lines: string[] }, i: number) =>
    !b.list && b.lines.length === 1 && i < shown.length - 1 && b.lines[0].length <= 48 && !/[.!?,]$/.test(b.lines[0]) && !/\]\(/.test(b.lines[0]);
  return (
    <div className="space-y-2.5 text-[14.5px] leading-relaxed text-foreground/90">
      {shown.map((b, i) =>
          isLabel(b, i) ? (
            <p key={i} className="pt-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
              {b.lines[0].replace(/:$/, "")}
            </p>
          ) : b.list ? (
            <ul key={i} className="space-y-1.5">
              {b.lines.map((l, j) => (
                <li key={j} className="relative pl-4 before:absolute before:left-0 before:top-[0.7em] before:h-[5px] before:w-[5px] before:rounded-full before:bg-accent">
                  <InlineText text={l} onIqLink={onIqLink} onNavigate={onNavigate} />
                </li>
              ))}
            </ul>
          ) : (
            <p key={i}>
              {b.lines.map((l, j) => (
                <Fragment key={j}>
                  {j > 0 ? <br /> : null}
                  <InlineText text={l} onIqLink={onIqLink} onNavigate={onNavigate} />
                </Fragment>
              ))}
            </p>
          ),
        )}
    </div>
  );
}

function plainForCopy(text: string): string {
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label: string, target: string) => (target.startsWith("/") ? `${label} (${origin}${target})` : target.startsWith("http") ? `${label} (${target})` : label));
}

// ── suggestions ─────────────────────────────────────────────────────────────
type Suggestion = { label: string; prefill?: string };
function suggestionsFor(scope: IqScopeLite | null): Suggestion[] {
  const out: Suggestion[] = [];
  if (scope?.leadership) {
    out.push({ label: "Which contracts renew in the next 60 days?" }, { label: "Which accounts are at risk, and why?" }, { label: "How are we pacing on revenue this quarter?" });
  } else if (scope?.sales) {
    out.push({ label: "Which of my deals should close this month?" }, { label: "Prospects I haven't touched in 30 days" });
  } else {
    out.push({ label: "Which of my clients haven't had a shoot in 60 days?" });
  }
  out.push(
    { label: "Pull together everything on a client", prefill: "Pull together everything on " },
    { label: "Find the footage from a shoot", prefill: "Find the footage from " },
    { label: "Who's out this week, and what's coming up at the company?" },
  );
  return out.slice(0, 5);
}

// ── component ────────────────────────────────────────────────────────────────
type Row = { type: "ask"; q: string } | { type: "item"; item: IqItem } | { type: "suggest"; s: Suggestion };

export function SurroundingsIQ() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [items, setItems] = useState<{ core: IqItem[] | null; sales: IqItem[] | null }>({ core: cache.core, sales: cache.sales });
  const [scope, setScope] = useState<IqScopeLite | null>(cache.scope);
  const [salesLoading, setSalesLoading] = useState(false);
  const [sel, setSel] = useState(0);
  const [thread, setThread] = useState<Turn[]>([]);
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [recent, setRecent] = useState<IqItem[]>([]);
  const [copied, setCopied] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const busy = thread.length > 0 && !thread[thread.length - 1].done;

  // Load (or refresh) the index whenever IQ opens.
  const refreshIndex = useCallback(() => {
    if (cache.loading || (cache.core && Date.now() - cache.at < STALE_MS)) return;
    cache.loading = true;
    setSalesLoading(true);
    const core = loadPart("core").then(({ items: it, scope: sc }) => {
      cache.core = it;
      if (sc) cache.scope = sc;
      setItems((p) => ({ ...p, core: it }));
      if (sc) setScope(sc);
      return sc;
    });
    const sales = loadPart("sales").then(({ items: it }) => {
      cache.sales = it;
      setItems((p) => ({ ...p, sales: it }));
    });
    Promise.allSettled([core, sales]).then(() => {
      cache.loading = false;
      cache.at = Date.now();
      setSalesLoading(false);
    });
  }, []);

  const close = useCallback(() => {
    setOpen(false);
    setDrawer(null);
  }, []);

  // Ask the AI. Earlier finished turns go along so follow-ups have context.
  const ask = useCallback(
    async (question: string) => {
      const text = question.trim();
      if (!text) return;
      const history = thread.filter((t) => t.done && !t.error && t.a).map((t) => ({ q: t.q, a: t.a }));
      setThread((prev) => [...prev, { q: text, a: "", status: "Thinking", done: false, error: null }]);
      setQ("");
      const patch = (fn: (t: Turn) => Turn) => setThread((prev) => (prev.length ? [...prev.slice(0, -1), fn(prev[prev.length - 1])] : prev));
      try {
        const res = await fetch("/api/iq/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ question: text, history }) });
        if (!res.ok || !res.body) {
          const j = (await res.json().catch(() => null)) as { error?: string } | null;
          patch((t) => ({ ...t, done: true, status: null, error: j?.error ?? "Surroundings IQ couldn't answer just now. Try again." }));
          return;
        }
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf("\n")) >= 0) {
            const line = buf.slice(0, i).trim();
            buf = buf.slice(i + 1);
            if (!line) continue;
            let ev: { t: string; v?: string };
            try {
              ev = JSON.parse(line);
            } catch {
              continue;
            }
            if (ev.t === "status") patch((t) => ({ ...t, status: ev.v ?? "Working", a: "" }));
            else if (ev.t === "text") patch((t) => ({ ...t, status: null, a: t.a + (ev.v ?? "") }));
            else if (ev.t === "error") patch((t) => ({ ...t, error: ev.v ?? "Something went wrong.", status: null, done: true }));
            else if (ev.t === "done") patch((t) => ({ ...t, status: null, done: true }));
          }
        }
        patch((t) => (t.done ? t : { ...t, status: null, done: true }));
      } catch {
        patch((t) => ({ ...t, done: true, status: null, error: "Lost the connection. Try again." }));
      }
    },
    [thread],
  );
  const askRef = useRef(ask);
  askRef.current = ask;

  // ⌘K / Ctrl+K anywhere, and openIq() events.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    const onOpen = (e: Event) => {
      const d = ((e as CustomEvent).detail ?? {}) as { q?: string; ask?: boolean };
      setOpen(true);
      if (d.q && d.ask) askRef.current(d.q);
      else if (d.q) setQ(d.q);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("sg:iq", onOpen);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("sg:iq", onOpen);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    refreshIndex();
    setRecent(readRecent());
    setSel(0);
    const t = setTimeout(() => inputRef.current?.focus(), 30);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(t);
      document.body.style.overflow = prevOverflow;
    };
  }, [open, refreshIndex]);

  const all = useMemo(() => [...(items.core ?? []), ...(items.sales ?? [])], [items]);
  const groups = useMemo(() => searchIndex(all, q), [all, q]);
  const suggestions = useMemo(() => suggestionsFor(scope), [scope]);
  const homePages = useMemo(() => (items.core ?? []).filter((i) => i.k === "page").slice(0, 5), [items.core]);

  // The rows the arrow keys move through, in the order they're drawn.
  const rows: Row[] = useMemo(() => {
    if (q.trim()) return [{ type: "ask", q: q.trim() }, ...groups.flatMap((g) => g.items.map((item) => ({ type: "item" as const, item })))];
    if (thread.length) return [];
    return [...suggestions.map((s) => ({ type: "suggest" as const, s })), ...(recent.length ? recent : homePages).map((item) => ({ type: "item" as const, item }))];
  }, [q, groups, thread.length, suggestions, recent, homePages]);

  // Questions default to "Ask IQ"; names default to the best match.
  useEffect(() => {
    if (!q.trim()) setSel(0);
    else setSel(looksLikeQuestion(q) || rows.length < 2 ? 0 : 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, groups.length]);

  useEffect(() => {
    listRef.current?.querySelector(`[data-row="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  // Keep the newest answer in view while it streams.
  const lastLen = thread.length ? thread[thread.length - 1].a.length : 0;
  useEffect(() => {
    if (!q && thread.length && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight;
  }, [lastLen, thread.length, q]);

  const activate = useCallback(
    (row: Row | undefined) => {
      if (!row) return;
      if (row.type === "ask") return void ask(row.q);
      if (row.type === "suggest") {
        if (row.s.prefill) {
          setQ(row.s.prefill);
          inputRef.current?.focus();
        } else ask(row.s.label);
        return;
      }
      const item = row.item;
      pushRecent(item);
      if (DRAWER_KINDS.has(item.k)) {
        setDrawer({ kind: item.k as "deal" | "prospect" | "contact", id: item.id, name: item.t });
        return;
      }
      if (item.href) {
        router.push(item.href);
        close();
      }
    },
    [ask, close, router],
  );

  const onIqLink = useCallback((target: string, label: string) => {
    const m = /^iq:(deal|prospect|contact)\/(.+)$/.exec(target);
    if (m) setDrawer({ kind: m[1] as "deal" | "prospect" | "contact", id: m[2], name: label });
  }, []);

  const onInputKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSel((s) => Math.min(rows.length - 1, s + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSel((s) => Math.max(0, s - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (busy && !q.trim()) return;
      activate(rows[sel]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      if (q) setQ("");
      else close();
    }
  };

  const copyLast = async () => {
    const last = thread[thread.length - 1];
    if (!last?.a) return;
    try {
      await navigator.clipboard.writeText(plainForCopy(last.a));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard blocked */
    }
  };

  if (!open) return null;

  let rowIndex = -1;
  const rowProps = (i: number) => ({
    "data-row": i,
    onMouseMove: () => sel !== i && setSel(i),
    className: `flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors ${sel === i ? "bg-secondary" : ""}`,
  });

  const itemRow = (item: IqItem) => {
    rowIndex += 1;
    const i = rowIndex;
    const Icon = KIND_META[item.k].icon;
    return (
      <button key={`${item.k}-${item.id}`} type="button" {...rowProps(i)} onClick={() => activate({ type: "item", item })}>
        <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-secondary text-muted-foreground">
          <Icon className="h-4 w-4" strokeWidth={1.8} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[14px] font-medium">{item.t}</span>
          {item.s ? <span className="block truncate text-xs text-muted-foreground">{item.s}</span> : null}
        </span>
        {DRAWER_KINDS.has(item.k) ? (
          <span className="flex-none text-[11px] text-muted-foreground">Opens here</span>
        ) : item.k === "page" ? (
          <ArrowUpRight className="h-4 w-4 flex-none text-muted-foreground/60" />
        ) : (
          <ChevronRight className="h-4 w-4 flex-none text-muted-foreground/60" />
        )}
      </button>
    );
  };

  const header = (label: string) => <p className="px-3 pb-1 pt-3 text-[11px] font-medium uppercase tracking-[0.08em] text-muted-foreground">{label}</p>;

  return (
    <>
      <div className="fixed inset-0 z-[65]" role="dialog" aria-modal="true" aria-label="Surroundings IQ">
        <button type="button" aria-label="Close" onClick={close} className="absolute inset-0 hidden bg-black/45 backdrop-blur-[2px] animate-in fade-in duration-150 md:block" />
        <div className="absolute inset-0 flex flex-col bg-panel pt-[env(safe-area-inset-top)] animate-in fade-in duration-150 md:inset-auto md:left-1/2 md:top-[9vh] md:max-h-[80vh] md:w-[min(700px,92vw)] md:-translate-x-1/2 md:overflow-hidden md:rounded-2xl md:border md:border-border md:pt-0 md:shadow-2xl md:zoom-in-95">
          {/* Input */}
          <div className="flex flex-none items-center gap-3 border-b border-border px-4">
            <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg bg-accent-soft text-accent-foreground">
              <Sparkles className="h-[15px] w-[15px]" strokeWidth={2} />
            </span>
            <input
              ref={inputRef}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={onInputKey}
              type="search"
              inputMode="search"
              enterKeyHint={q && looksLikeQuestion(q) ? "send" : "search"}
              autoComplete="off"
              spellCheck={false}
              placeholder={thread.length ? "Ask a follow-up, or search…" : "Search anything, or ask Surroundings IQ…"}
              className="h-14 w-full min-w-0 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
            />
            {q ? (
              <button type="button" onClick={() => setQ("")} className="flex-none rounded-md px-2 py-1 text-xs text-muted-foreground hover:bg-secondary">
                Clear
              </button>
            ) : null}
            <button type="button" onClick={close} aria-label="Close" className="flex h-8 w-8 flex-none items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary">
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Body */}
          <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 md:max-h-[calc(80vh-3.5rem-2.5rem)]">
            {q.trim() ? (
              <>
                {(() => {
                  rowIndex += 1;
                  const i = rowIndex;
                  return (
                    <button type="button" {...rowProps(i)} onClick={() => ask(q)}>
                      <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-accent-soft text-accent-foreground">
                        <Sparkles className="h-4 w-4" strokeWidth={1.9} />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-medium">
                          {thread.length ? "Ask a follow-up" : "Ask Surroundings IQ"}
                          <span className="font-normal text-muted-foreground"> &ldquo;{q.trim()}&rdquo;</span>
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">Answers from live data, with links to the records</span>
                      </span>
                      {sel === i ? <CornerDownLeft className="h-4 w-4 flex-none text-muted-foreground" /> : null}
                    </button>
                  );
                })()}
                {groups.map((g) => (
                  <div key={g.kind}>
                    {header(KIND_META[g.kind].label)}
                    {g.items.map(itemRow)}
                  </div>
                ))}
                {items.core === null || (salesLoading && scope?.sales !== false && items.sales === null) ? (
                  <p className="px-3 py-3 text-xs text-muted-foreground">{items.core === null ? "Loading records…" : "Still loading deals, prospects and contacts…"}</p>
                ) : groups.length === 0 ? (
                  <p className="px-3 py-4 text-sm text-muted-foreground">Nothing by that name. Press Enter to ask IQ instead.</p>
                ) : null}
              </>
            ) : thread.length ? (
              <div className="space-y-6 px-2 py-3 md:px-3">
                {thread.map((t, ti) => (
                  <div key={ti} className="space-y-2.5">
                    <p className="text-[15px] font-semibold tracking-[-0.01em]">{t.q}</p>
                    {t.error ? (
                      <div className="flex flex-wrap items-center gap-2 text-sm text-destructive">
                        <span>{t.error}</span>
                        {ti === thread.length - 1 ? (
                          <button
                            type="button"
                            onClick={() => {
                              setThread((p) => p.slice(0, -1));
                              ask(t.q);
                            }}
                            className="rounded-md border border-border px-2 py-0.5 text-xs text-foreground hover:bg-secondary"
                          >
                            Try again
                          </button>
                        ) : null}
                      </div>
                    ) : t.a ? (
                      <AnswerBody text={t.a} onIqLink={onIqLink} onNavigate={close} />
                    ) : null}
                    {t.status && !t.done ? (
                      <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
                        <span className="relative flex h-2 w-2">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-accent opacity-60" />
                          <span className="relative inline-flex h-2 w-2 rounded-full bg-accent" />
                        </span>
                        {t.status}…
                      </p>
                    ) : null}
                  </div>
                ))}
                {!busy ? (
                  <div className="flex flex-wrap items-center gap-2 border-t border-border pt-3">
                    <button type="button" onClick={copyLast} className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-secondary">
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      {copied ? "Copied" : "Copy answer"}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setThread([]);
                        inputRef.current?.focus();
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-secondary"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                      Start over
                    </button>
                    <span className="ml-auto text-[11px] text-muted-foreground">Type below to ask a follow-up</span>
                  </div>
                ) : null}
              </div>
            ) : (
              <>
                {header("Ask Surroundings IQ")}
                {suggestions.map((s) => {
                  rowIndex += 1;
                  const i = rowIndex;
                  return (
                    <button key={s.label} type="button" {...rowProps(i)} onClick={() => activate({ type: "suggest", s })}>
                      <Sparkles className="h-4 w-4 flex-none text-accent" strokeWidth={1.8} />
                      <span className="min-w-0 flex-1 truncate text-[14px]">{s.label}</span>
                      {s.prefill ? <span className="flex-none text-[11px] text-muted-foreground">Fill in</span> : null}
                    </button>
                  );
                })}
                {header(recent.length ? "Recent" : "Jump to")}
                {(recent.length ? recent : homePages).map(itemRow)}
              </>
            )}
          </div>

          {/* Footer (desktop) */}
          <div className="hidden h-10 flex-none items-center gap-4 border-t border-border px-4 text-[11px] text-muted-foreground md:flex">
            <span>
              <kbd className="font-sans">↑↓</kbd> move
            </span>
            <span>
              <kbd className="font-sans">↵</kbd> open or ask
            </span>
            <span>
              <kbd className="font-sans">esc</kbd> close
            </span>
            <span className="ml-auto font-medium tracking-[0.02em]">Surroundings IQ · ⌘K</span>
          </div>
        </div>
      </div>

      {drawer?.kind === "deal" ? <DealDrawer dealId={drawer.id} initialName={drawer.name} onClose={() => setDrawer(null)} /> : null}
      {drawer?.kind === "prospect" ? <ProspectDrawer prospectId={drawer.id} initialName={drawer.name} onClose={() => setDrawer(null)} /> : null}
      {drawer?.kind === "contact" ? <ContactDrawer contactId={drawer.id} initialName={drawer.name} onClose={() => setDrawer(null)} /> : null}
    </>
  );
}
