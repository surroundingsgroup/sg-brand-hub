"use client";

// On your accounts (My Surroundings): one row per client with the next step,
// a two-week strip, how much is coming up, in progress and in queue, and the
// shortcuts (client page, Monday board, SocialDesk, meeting notes). A row
// opens to the lists behind those counts. Jump to a client (Cmd/Ctrl+K)
// opens any client's page.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, ChevronDown, NotebookPen, Search, SquareKanban } from "lucide-react";
import { cn } from "@/lib/utils";
import type { RunwayClient, RunwayData, RunwayItem, StripKind } from "@/lib/my/accounts-runway";

const FIRST = 6;
const ORDER: StripKind[] = ["shoot", "meet", "due", "todo"];
const KIND_NAME: Record<StripKind, string> = { shoot: "Shoot", meet: "Client meeting", due: "Due", todo: "To-do due" };

const initials = (name: string) =>
  name
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

function Glyph({ kind, className }: { kind: StripKind; className?: string }) {
  if (kind === "shoot") return <span className={cn("block h-3 w-3 rounded-full bg-amber-400 ring-[3px] ring-amber-400/25", className)} />;
  if (kind === "meet") return <span className={cn("block h-3 w-3 rounded-full border-[2.5px] border-foreground bg-panel", className)} />;
  if (kind === "due") return <span className={cn("block h-2.5 w-2.5 rotate-45 bg-foreground", className)} />;
  return <span className={cn("block h-2.5 w-2.5 rounded-[3px] border-2 border-stone-400 bg-stone-400/25", className)} />;
}

export function AccountsRunway({ data }: { data: RunwayData }) {
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const rows = all ? data.clients : data.clients.slice(0, FIRST);

  return (
    <div className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="hidden flex-wrap items-center gap-4 text-[11px] text-muted-foreground md:flex">
          {ORDER.map((k) => (
            <span key={k} className="inline-flex items-center gap-1.5">
              <Glyph kind={k} className="scale-90" />
              {KIND_NAME[k]}
            </span>
          ))}
        </div>
        <JumpToClient everyone={data.everyone} mine={data.clients} />
      </div>

      {/* Day header, lined up with each row's strip */}
      <div className="hidden grid-cols-[minmax(0,1.35fr)_minmax(0,1.25fr)_minmax(0,0.9fr)_auto] gap-4 md:grid">
        <span />
        <div className="grid grid-cols-[repeat(14,minmax(0,1fr))]">
          {data.days.map((d, i) => (
            <span key={d.iso} className={cn("text-center text-[9.5px] leading-tight text-muted-foreground/70", d.weekend && "opacity-50", i === 0 && "font-semibold text-foreground")}>
              {d.dow.slice(0, 1)}
              <span className="block text-[11px] font-semibold tabular-nums">{d.dom}</span>
            </span>
          ))}
        </div>
        <div className="grid grid-cols-3 items-end text-center text-[9.5px] font-semibold uppercase leading-tight tracking-[0.08em] text-muted-foreground/70">
          <span>Coming up</span>
          <span>In progress</span>
          <span>In queue</span>
        </div>
        <span className="w-[132px]" />
      </div>

      <ul className="mt-1">
        {rows.map((c) => (
          <ClientRow key={c.id} c={c} days={data.days} open={open === c.id} onToggle={() => setOpen((o) => (o === c.id ? null : c.id))} />
        ))}
      </ul>

      {data.clients.length > FIRST ? (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="mt-2 inline-flex items-center gap-1 py-1 text-[12px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          {all ? "Show fewer" : `Show all ${data.clients.length}`}
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", all && "rotate-180")} />
        </button>
      ) : null}
    </div>
  );
}

function ClientRow({ c, days, open, onToggle }: { c: RunwayClient; days: RunwayData["days"]; open: boolean; onToggle: () => void }) {
  // One glyph per day: the most important kind that day; the tooltip lists all.
  const byDay = new Map<number, { kind: StripKind; titles: string[] }>();
  for (const s of c.strip) {
    const cur = byDay.get(s.day);
    if (!cur) byDay.set(s.day, { kind: s.kind, titles: [s.title] });
    else {
      cur.titles.push(s.title);
      if (ORDER.indexOf(s.kind) < ORDER.indexOf(cur.kind)) cur.kind = s.kind;
    }
  }
  const counts = [
    { n: c.upcoming.length, label: "coming up" },
    { n: c.working.length, label: "in progress" },
    { n: c.queue.length, label: "in queue" },
  ];

  return (
    <li className="border-t border-border/60">
      <div className="grid grid-cols-1 items-center gap-x-4 gap-y-2 py-3 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1.25fr)_minmax(0,0.9fr)_auto]">
        <div className="flex min-w-0 items-center gap-3">
          <span className="relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-border/70 bg-secondary/50 text-[11px] font-bold tracking-wide text-foreground/75">
            {initials(c.name)}
            {c.flag ? (
              <span className={cn("absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-panel", c.flag === "red" ? "bg-red-500" : "bg-amber-400")} />
            ) : null}
          </span>
          <span className="min-w-0">
            <Link href={c.links.page} className="block truncate text-[13.5px] font-semibold text-foreground hover:underline">
              {c.name}
            </Link>
            <span
              className={cn(
                "block truncate text-[11.5px]",
                c.next.tone === "warn" && "font-medium text-amber-700 dark:text-amber-300",
                c.next.tone === "bad" && "font-medium text-red-600 dark:text-red-400",
                c.next.tone === "plain" && "text-foreground/75",
                c.next.tone === "quiet" && "text-muted-foreground"
              )}
              title={c.next.text}
            >
              {c.next.text}
            </span>
          </span>
        </div>

        <div className="relative hidden h-9 grid-cols-[repeat(14,minmax(0,1fr))] md:grid" aria-label="Next two weeks">
          {days.map((d, i) => {
            const hit = byDay.get(i);
            return (
              <span
                key={d.iso}
                title={hit ? `${d.dow} ${d.dom}: ${hit.titles.join(", ")}` : undefined}
                className={cn(
                  "flex items-center justify-center border-l border-dashed border-border/50",
                  d.weekend && "bg-secondary/40",
                  i === 0 && "border-solid border-amber-400/70 bg-amber-400/10"
                )}
              >
                {hit ? <Glyph kind={hit.kind} /> : null}
              </span>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          title="Show what's coming up, in progress and in queue"
          className="grid grid-cols-3 items-center rounded-lg py-1 text-[11.5px] text-muted-foreground transition-colors hover:bg-secondary/60 md:text-center"
        >
          {counts.map((x) => (
            <span key={x.label} className={cn("whitespace-nowrap", !x.n && "opacity-40")}>
              <b className="text-[14px] font-semibold tabular-nums text-foreground">{x.n}</b>
              <span className="md:hidden"> {x.label}</span>
            </span>
          ))}
        </button>

        <div className="flex items-center gap-0.5 md:w-[132px] md:justify-end">
          <Shortcut href={c.links.page} label={`${c.name} client page`}>
            <ArrowUpRight className="h-4 w-4" />
          </Shortcut>
          {c.links.board ? (
            <Shortcut href={c.links.board} label={`${c.name} Monday board`} external>
              <SquareKanban className="h-4 w-4" />
            </Shortcut>
          ) : null}
          {c.links.social ? (
            <Shortcut href={c.links.social} label={`${c.name} SocialDesk calendar`} external>
              <CalendarDays className="h-4 w-4" />
            </Shortcut>
          ) : null}
          <Shortcut href={c.links.notes} label={`Start meeting notes for ${c.name}`}>
            <NotebookPen className="h-4 w-4" />
          </Shortcut>
          <button
            type="button"
            onClick={onToggle}
            aria-label={open ? "Hide details" : "Show details"}
            aria-expanded={open}
            className="ml-0.5 flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
          </button>
        </div>
      </div>

      {open ? (
        <div className="mb-3 grid grid-cols-1 gap-5 rounded-xl border border-border/60 bg-secondary/25 p-4 md:grid-cols-3">
          <ItemList title="Coming up" sub="next two weeks" items={c.upcoming} empty="Nothing dated in the next two weeks." />
          <ItemList title="In progress" items={c.working} empty="Nothing in progress." />
          <ItemList title="In queue" items={c.queue} empty="Nothing waiting to start." />
          <div className="flex flex-wrap gap-2 md:col-span-3">
            <Link href={c.links.page} className="inline-flex h-8 items-center gap-1.5 rounded-full bg-foreground px-3.5 text-[12px] font-semibold text-background">
              Open client page
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
            {c.links.board ? (
              <a href={c.links.board} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border px-3.5 text-[12px] font-semibold text-foreground hover:border-foreground/40">
                Monday board
                <SquareKanban className="h-3.5 w-3.5" />
              </a>
            ) : null}
          </div>
        </div>
      ) : null}
    </li>
  );
}

function ItemList({ title, sub, items, empty }: { title: string; sub?: string; items: RunwayItem[]; empty: string }) {
  const MAX = 6;
  return (
    <div className="min-w-0">
      <div className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {title}
        {sub ? <span className="ml-1.5 normal-case tracking-normal text-muted-foreground/70">{sub}</span> : null}
      </div>
      {items.length ? (
        <ul className="divide-y divide-border/50">
          {items.slice(0, MAX).map((it) => (
            <li key={it.key} className="py-1.5">
              {it.href ? (
                <a href={it.href} target={it.external ? "_blank" : undefined} rel={it.external ? "noreferrer" : undefined} className="group/it block min-w-0">
                  <span className="block truncate text-[12.5px] font-medium text-foreground group-hover/it:underline">{it.title}</span>
                  <span className={cn("block truncate text-[11px]", it.tone === "warn" ? "text-amber-700 dark:text-amber-300" : "text-muted-foreground")}>{it.sub}</span>
                </a>
              ) : (
                <>
                  <span className="block truncate text-[12.5px] font-medium text-foreground">{it.title}</span>
                  <span className="block truncate text-[11px] text-muted-foreground">{it.sub}</span>
                </>
              )}
            </li>
          ))}
          {items.length > MAX ? <li className="py-1.5 text-[11px] text-muted-foreground">{items.length - MAX} more on the client page</li> : null}
        </ul>
      ) : (
        <p className="py-1 text-[12px] text-muted-foreground">{empty}</p>
      )}
    </div>
  );
}

function Shortcut({ href, label, external, children }: { href: string; label: string; external?: boolean; children: React.ReactNode }) {
  const cls = "flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground/75 transition-colors hover:bg-secondary hover:text-foreground";
  return external ? (
    <a href={href} target="_blank" rel="noreferrer" title={label} aria-label={label} className={cls}>
      {children}
    </a>
  ) : (
    <Link href={href} title={label} aria-label={label} className={cls}>
      {children}
    </Link>
  );
}

// Any client, yours first. Cmd/Ctrl+K focuses it from anywhere on the page.
function JumpToClient({ everyone, mine }: { everyone: RunwayData["everyone"]; mine: RunwayClient[] }) {
  const [q, setQ] = useState("");
  const [focus, setFocus] = useState(false);
  const [sel, setSel] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const results = useMemo(() => {
    const mineIds = new Set(mine.map((c) => c.id));
    const needle = q.trim().toLowerCase();
    const list = everyone.filter((c) => !needle || c.name.toLowerCase().includes(needle));
    return list.sort((a, b) => Number(mineIds.has(b.id)) - Number(mineIds.has(a.id)) || a.name.localeCompare(b.name)).slice(0, 8);
  }, [q, everyone, mine]);

  return (
    <div className="relative w-full md:w-[260px]">
      <label className="flex h-8 items-center gap-2 rounded-lg border border-border/70 bg-secondary/40 px-2.5 focus-within:border-foreground/30">
        <Search className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
        <input
          ref={input}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setSel(0);
          }}
          onFocus={() => setFocus(true)}
          onBlur={() => setTimeout(() => setFocus(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setSel((s) => Math.min(s + 1, results.length - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setSel((s) => Math.max(s - 1, 0));
            } else if (e.key === "Enter" && results[sel]) {
              e.preventDefault();
              window.location.href = `/client/${results[sel].id}`;
            } else if (e.key === "Escape") {
              input.current?.blur();
            }
          }}
          placeholder="Jump to a client"
          aria-label="Jump to a client"
          className="w-full bg-transparent text-[12.5px] text-foreground outline-none placeholder:text-muted-foreground"
        />
        <kbd className="hidden rounded border border-border px-1 text-[10px] text-muted-foreground/70 md:inline">⌘K</kbd>
      </label>
      {focus && results.length ? (
        <ul className="absolute right-0 z-20 mt-1 w-full overflow-hidden rounded-lg border border-border bg-panel py-1 shadow-lg">
          {results.map((r, i) => (
            <li key={r.id}>
              <Link
                href={`/client/${r.id}`}
                onMouseEnter={() => setSel(i)}
                className={cn("block truncate px-3 py-1.5 text-[12.5px] text-foreground", i === sel && "bg-secondary")}
              >
                {r.name}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
