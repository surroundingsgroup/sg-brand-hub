"use client";

// The Surroundings IQ bar at the top of My Surroundings. It looks like an input
// but opens the IQ palette (where search and answers live), so there's one
// place to ask, not two. Chips ask straight away.

import { Sparkles } from "lucide-react";
import { openIq } from "@/components/iq/surroundings-iq";

export function IqLauncher({ chips }: { chips: string[] }) {
  return (
    <div className="mb-5">
      <button
        type="button"
        onClick={() => openIq()}
        className="group flex h-12 w-full items-center gap-3 rounded-2xl border border-border bg-panel px-4 text-left shadow-sm transition-colors hover:border-accent/60"
      >
        <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg bg-accent-soft text-accent-foreground">
          <Sparkles className="h-[15px] w-[15px]" strokeWidth={2} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[15px] text-muted-foreground">Search anything, or ask Surroundings IQ…</span>
        <kbd className="hidden flex-none rounded-md border border-border px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground md:block">⌘K</kbd>
      </button>
      {chips.length ? (
        <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto">
          {chips.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => openIq({ q: c, ask: true })}
              className="flex-none rounded-full border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              {c}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
