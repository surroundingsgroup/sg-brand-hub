"use client";

// "Your clients" on My Surroundings (the On your accounts card): the signed-in
// person's clients, most recently active first, so a client's page or Monday
// board is one click away. The first few show; the rest open below with a
// search box. A client with a contract flag carries a colored dot and the
// reason instead of its last activity.

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, Search, SquareKanban } from "lucide-react";
import { cn } from "@/lib/utils";

export type YourClient = {
  id: string;
  name: string;
  boardUrl: string | null; // the client's Monday board
  line: string; // last activity, or the flag reason
  flag: "red" | "yellow" | null;
};

const FIRST = 6;
const DOT = { red: "bg-red-500", yellow: "bg-amber-400" } as const;

const initials = (name: string) =>
  name
    .replace(/[^A-Za-z0-9 ]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

export function YourClients({ clients }: { clients: YourClient[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");

  const shown = useMemo(() => {
    if (!open) return clients.slice(0, FIRST);
    const needle = q.trim().toLowerCase();
    return needle ? clients.filter((c) => c.name.toLowerCase().includes(needle)) : clients;
  }, [clients, open, q]);

  if (!clients.length) return <p className="py-1.5 text-[12.5px] text-muted-foreground">No clients under your name yet.</p>;

  return (
    <div>
      {open && clients.length > FIRST ? (
        <label className="mb-1 flex items-center gap-2 rounded-lg border border-border/70 bg-secondary/40 px-2.5 py-1.5 focus-within:border-foreground/30">
          <Search className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Find a client"
            autoFocus
            className="w-full bg-transparent text-[12.5px] text-foreground outline-none placeholder:text-muted-foreground"
          />
        </label>
      ) : null}

      <ul className={cn("divide-y divide-border/50", open && clients.length > 10 && "max-h-[360px] overflow-y-auto pr-1")}>
        {shown.map((c) => (
          <li key={c.id} className="group/row flex items-center gap-3 py-2">
            <Link href={`/client/${c.id}`} className="flex min-w-0 flex-1 items-center gap-3">
              <span className="relative flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg border border-border/70 bg-secondary/50 text-[11px] font-bold tracking-wide text-foreground/75">
                {initials(c.name)}
                {c.flag ? (
                  <span className={cn("absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-panel", DOT[c.flag])} />
                ) : null}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-semibold text-foreground group-hover/row:underline">{c.name}</span>
                <span className="block truncate text-[11.5px] text-muted-foreground">{c.line}</span>
              </span>
            </Link>
            {c.boardUrl ? (
              <a
                href={c.boardUrl}
                target="_blank"
                rel="noreferrer"
                title={`Open ${c.name}'s Monday board`}
                aria-label={`Open ${c.name}'s Monday board`}
                className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-secondary hover:text-foreground"
              >
                <SquareKanban className="h-4 w-4" />
              </a>
            ) : null}
          </li>
        ))}
        {open && q && !shown.length ? <li className="py-2 text-[12px] text-muted-foreground">No client matches.</li> : null}
      </ul>

      {clients.length > FIRST ? (
        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v);
            setQ("");
          }}
          className="mt-1 inline-flex items-center gap-1 py-1 text-[11.5px] font-semibold text-muted-foreground transition-colors hover:text-foreground"
        >
          {open ? "Show fewer" : `Show all ${clients.length}`}
          <ChevronDown className={cn("h-3.5 w-3.5 transition-transform", open && "rotate-180")} />
        </button>
      ) : null}
    </div>
  );
}
