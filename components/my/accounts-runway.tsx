"use client";

// Your clients (My Surroundings): a quick way to get to each client. One small
// card per client, most active first, with a few words on what's next; the
// card opens the client page and the board icon opens their Monday board.
// Jump to a client (Cmd/Ctrl+K) finds any client.

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, Search, SquareKanban } from "lucide-react";
import { cn } from "@/lib/utils";

export type QuickClient = {
  id: string;
  name: string;
  flag: "red" | "yellow" | null;
  short: { text: string; tone: "warn" | "bad" | "plain" | "quiet" };
  board: string | null;
};

const FIRST = 8;

const initials = (name: string) =>
  name
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

export function AccountsRunway({ clients, everyone }: { clients: QuickClient[]; everyone: { id: string; name: string }[] }) {
  const [all, setAll] = useState(false);
  const shown = all ? clients : clients.slice(0, FIRST);

  return (
    <div className="min-w-0">
      <div className="mb-3 flex justify-end">
        <JumpToClient everyone={everyone} mineIds={clients.map((c) => c.id)} />
      </div>

      <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {shown.map((c) => (
          <li key={c.id} className="group/card relative">
            <Link
              href={`/client/${c.id}`}
              className="flex items-center gap-3 rounded-xl border border-border/60 px-3 py-2.5 pr-10 transition-colors hover:border-foreground/25 hover:bg-secondary/40"
            >
              <span className="relative flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-secondary/70 text-[10.5px] font-bold tracking-wide text-foreground/70">
                {initials(c.name)}
                {c.flag ? (
                  <span className={cn("absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-panel", c.flag === "red" ? "bg-red-500" : "bg-amber-400")} />
                ) : null}
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-semibold text-foreground">{c.name}</span>
                <span
                  className={cn(
                    "block truncate text-[11.5px]",
                    c.short.tone === "warn" && "text-amber-700 dark:text-amber-300",
                    c.short.tone === "bad" && "text-red-600 dark:text-red-400",
                    c.short.tone === "plain" && "text-foreground/65",
                    c.short.tone === "quiet" && "text-muted-foreground/70"
                  )}
                >
                  {c.short.text}
                </span>
              </span>
            </Link>
            {c.board ? (
              <a
                href={c.board}
                target="_blank"
                rel="noreferrer"
                title={`Open ${c.name}'s Monday board`}
                aria-label={`Open ${c.name}'s Monday board`}
                className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground/50 transition-colors hover:bg-secondary hover:text-foreground group-hover/card:text-muted-foreground"
              >
                <SquareKanban className="h-4 w-4" />
              </a>
            ) : null}
          </li>
        ))}
      </ul>

      {clients.length > FIRST ? (
        <button
          type="button"
          onClick={() => setAll((v) => !v)}
          className="mt-2 inline-flex items-center gap-1 py-1 text-[12px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          {all ? "Show fewer" : `Show all ${clients.length}`}
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", all && "rotate-180")} />
        </button>
      ) : null}
    </div>
  );
}

// Any client, yours first. Cmd/Ctrl+K focuses it from anywhere on the page.
function JumpToClient({ everyone, mineIds }: { everyone: { id: string; name: string }[]; mineIds: string[] }) {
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
    const mine = new Set(mineIds);
    const needle = q.trim().toLowerCase();
    return everyone
      .filter((c) => !needle || c.name.toLowerCase().includes(needle))
      .sort((a, b) => Number(mine.has(b.id)) - Number(mine.has(a.id)) || a.name.localeCompare(b.name))
      .slice(0, 8);
  }, [q, everyone, mineIds]);

  return (
    <div className="relative w-full sm:w-[260px]">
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
        <kbd className="hidden rounded border border-border px-1 text-[10px] text-muted-foreground/70 sm:inline">⌘K</kbd>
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
