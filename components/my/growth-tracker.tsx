"use client";

import { useEffect, useState } from "react";
import { Sprout } from "lucide-react";
import { cn } from "@/lib/utils";
import { InfoTip } from "@/components/my/info-tip";
import type { GrowthStats, GrowthGranularity, GrowthBucket } from "@/lib/monday/growth-stats";

const GRANS: { key: GrowthGranularity; label: string }[] = [
  { key: "week", label: "Week" },
  { key: "month", label: "Month" },
  { key: "quarter", label: "Quarter" },
  { key: "year", label: "Year" },
];
const PERIOD_WORD: Record<GrowthGranularity, string> = { week: "this week", month: "this month", quarter: "this quarter", year: "this year" };

const SERIES: { key: keyof Pick<GrowthBucket, "leads" | "prospects">; label: string; bar: string; dot: string; info: string }[] = [
  { key: "leads", label: "New leads / deals", bar: "bg-gradient-to-t from-accent to-accent-2", dot: "bg-accent", info: "New deals created on the Deals board." },
  { key: "prospects", label: "Prospects", bar: "bg-foreground/40", dot: "bg-foreground/50", info: "New rows added to the Prospects board." },
];

function prefersReduced() {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
function Count({ value }: { value: number }) {
  const [n, setN] = useState(value);
  useEffect(() => {
    if (prefersReduced()) return setN(value);
    let raf = 0;
    const start = performance.now();
    setN(0);
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / 700);
      const e = 1 - Math.pow(1 - p, 3);
      setN(Math.round(value * e));
      if (p < 1) raf = requestAnimationFrame(tick);
      else setN(value);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <>{n}</>;
}

export function GrowthTracker({ stats }: { stats: GrowthStats }) {
  const [gran, setGran] = useState<GrowthGranularity>("month");
  const buckets = stats[gran];
  const current = buckets[buckets.length - 1];
  const prev = buckets[buckets.length - 2];

  return (
    <section className="panel mb-6 p-5 md:mb-8 md:p-6">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-accent-2/20 to-accent/20 text-accent-foreground">
            <Sprout className="h-4 w-4" />
          </span>
          <div>
            <div className="flex items-center gap-1.5 text-[15px] font-semibold tracking-tight text-foreground">
              Growth · new adds
              <InfoTip text="New leads/deals and prospects added to the CRM, by the period you choose." />
            </div>
            <div className="text-[11px] text-muted-foreground">New leads and prospects entering the pipeline</div>
          </div>
        </div>
        <div className="inline-flex gap-0.5 rounded-lg border border-border bg-secondary/60 p-0.5">
          {GRANS.map((g) => (
            <button
              key={g.key}
              type="button"
              onClick={() => setGran(g.key)}
              className={cn(
                "rounded-md px-3 py-1.5 text-[12.5px] font-medium transition-colors",
                gran === g.key ? "bg-panel text-foreground shadow-panel" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {SERIES.map((s) => {
          const max = Math.max(1, ...buckets.map((b) => b[s.key]));
          const now = current?.[s.key] ?? 0;
          const was = prev?.[s.key] ?? 0;
          const delta = now - was;
          return (
            <div key={s.key} className="rounded-xl border border-border/70 bg-secondary/40 p-4">
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                <span className={cn("h-2 w-2 rounded-full", s.dot)} />
                {s.label}
                <InfoTip text={s.info} />
              </div>
              <div className="mt-1 flex items-end gap-2">
                <span className="text-[28px] font-bold leading-none tabular-nums text-foreground">
                  <Count value={now} />
                </span>
                <span className="pb-0.5 text-[11px] text-muted-foreground">{PERIOD_WORD[gran]}</span>
              </div>
              <div className="mt-0.5 text-[11.5px]">
                {delta === 0 ? (
                  <span className="text-muted-foreground">same as prior {gran}</span>
                ) : (
                  <span className={delta > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}>
                    {delta > 0 ? "▲" : "▼"} {Math.abs(delta)} vs prior {gran}
                  </span>
                )}
              </div>
              <div className="mt-3 flex h-[52px] items-end gap-1" aria-hidden>
                {buckets.map((b, i) => (
                  <div key={i} className="flex h-full flex-1 items-end" title={`${b.label}: ${b[s.key]}`}>
                    <div
                      className={cn("w-full rounded-t", i === buckets.length - 1 ? s.bar : "bg-foreground/10")}
                      style={{ height: `${Math.max(4, (b[s.key] / max) * 100)}%`, transition: "height .5s cubic-bezier(.2,.85,.25,1)" }}
                    />
                  </div>
                ))}
              </div>
              <div className="mt-1 flex justify-between text-[9px] text-muted-foreground">
                <span>{buckets[0]?.label}</span>
                <span>{buckets[buckets.length - 1]?.label}</span>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
