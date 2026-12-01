"use client";

// Reply radar — on-demand scan of your own open deals for client emails you
// haven't answered yet. The catch-net for "we missed one." Scoped to the
// viewer's deals (impersonates only their mailbox), so it's bounded + private.

import { useState } from "react";
import { Radar, Loader2, AlertTriangle, ChevronRight, Check } from "lucide-react";
import { scanReplyRadar, type ReplyRadarItem } from "@/app/(internal)/my/pipeline/actions";
import { cn } from "@/lib/utils";

function waitText(h: number): string {
  if (h < 1) return "under 1h";
  if (h < 36) return `${Math.round(h)}h`;
  return `${Math.round(h / 24)}d`;
}

export function ReplyRadar({ onOpenDeal }: { onOpenDeal: (id: string, label: string) => void }) {
  const [state, setState] = useState<"idle" | "loading" | "done">("idle");
  const [items, setItems] = useState<ReplyRadarItem[]>([]);
  const [scanned, setScanned] = useState(0);
  const [err, setErr] = useState<string | null>(null);

  async function run() {
    setState("loading");
    setErr(null);
    const r = await scanReplyRadar();
    if (!r.ok) {
      setErr(r.error);
      setState("idle");
      return;
    }
    setItems(r.items);
    setScanned(r.scanned);
    setState("done");
  }

  const overdue = items.filter((i) => i.waitingHours >= 24);

  return (
    <div className="rounded-xl border border-border bg-panel p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-accent-soft text-accent-foreground">
            <Radar className="h-4 w-4" />
          </span>
          <div>
            <div className="text-[13px] font-semibold text-foreground">Reply radar</div>
            <div className="text-[11px] text-muted-foreground">
              {state === "done" ? `Scanned ${scanned} of your deals` : "Clients waiting on your reply"}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={run}
          disabled={state === "loading"}
          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-[12.5px] font-semibold text-[hsl(30_25%_12%)] transition-opacity disabled:opacity-50"
        >
          {state === "loading" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Radar className="h-3.5 w-3.5" />}
          {state === "idle" ? "Scan my deals" : state === "loading" ? "Checking Gmail…" : "Rescan"}
        </button>
      </div>

      {err ? <p className="mt-2 text-[12px] text-destructive">{err}</p> : null}

      {state === "done" ? (
        items.length === 0 ? (
          <div className="mt-2.5 flex items-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2.5 text-[12.5px] text-muted-foreground">
            <Check className="h-4 w-4 flex-none text-accent" /> All caught up — no client is waiting on a reply.
          </div>
        ) : (
          <div className="mt-2.5 space-y-1.5">
            {overdue.length ? (
              <p className="text-[11px] font-semibold uppercase tracking-wide text-accent-foreground">{overdue.length} overdue · {items.length} waiting</p>
            ) : null}
            {items.map((it) => (
              <button
                key={it.id}
                type="button"
                onClick={() => onOpenDeal(it.id, it.label)}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors",
                  it.waitingHours >= 24 ? "border-accent/45 bg-accent-soft/50 hover:bg-accent-soft" : "border-border bg-panel hover:border-accent/40"
                )}
              >
                <AlertTriangle className={cn("h-4 w-4 flex-none", it.waitingHours >= 24 ? "text-accent-foreground" : "text-muted-foreground")} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[13px] font-medium text-foreground">{it.label}</span>
                    <span className={cn("flex-none text-[11.5px] font-semibold tabular-nums", it.waitingHours >= 24 ? "text-accent-foreground" : "text-muted-foreground")}>{waitText(it.waitingHours)}</span>
                  </div>
                  {it.subject ? <div className="truncate text-[11.5px] text-muted-foreground">{it.subject}</div> : null}
                </div>
                <ChevronRight className="h-4 w-4 flex-none text-muted-foreground" />
              </button>
            ))}
          </div>
        )
      ) : null}
    </div>
  );
}
