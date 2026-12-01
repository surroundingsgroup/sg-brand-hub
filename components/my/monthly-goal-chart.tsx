"use client";

// Monthly goal-vs-actual grouped bar chart — per-month Goal bar + Actual (closed
// revenue) bar, like the Monday "Closed Revenue" widget. Team-level. Toggle
// Total / One-time / Retainer. Shared by the home sales card and /my/sales.

import { useMemo, useState } from "react";
import { Target } from "lucide-react";
import { SALES_GOALS } from "@/lib/monday/sales-dashboard";
import { cn } from "@/lib/utils";

export type MonthRow = { key: string; label: string; current: boolean; total: number; oneTime: number; retainer: number; newBusiness: number };
type Kind = "newBusiness" | "oneTime" | "retainer";

// Per-month goal for each view (annual target ÷ 12, one-time is a flat monthly).
// The sales goal is NEW BUSINESS — the existing retainer base/renewals are not
// counted here (that all-in number is a company KPI, shown as context below).
const MONTH_GOAL: Record<Kind, number> = {
  newBusiness: SALES_GOALS.newBusinessAnnual / 12,
  oneTime: SALES_GOALS.oneTimeMonthly,
  retainer: SALES_GOALS.retainerAnnual / 12,
};
const KIND_LABEL: Record<Kind, string> = { newBusiness: "New business", oneTime: "One-time", retainer: "Retainer" };

function money(v: number): string {
  const n = Math.round(v);
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  if (abs >= 1_000) return `$${(n / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  return `$${n}`;
}
// Compact label for the per-bar readouts (no decimals → stays narrow on mobile).
function kLabel(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `$${(v / 1_000_000).toFixed(1)}M`;
  return `$${Math.round(v / 1000)}k`;
}

const GOAL_COLOR = "hsl(84 16% 52%)"; // muted sage — the hub's secondary chart color (pairs with taupe accent)

export function MonthlyGoalChart({ rows, show = true, year: yearProp }: { rows: MonthRow[]; show?: boolean; year?: number }) {
  const [kind, setKind] = useState<Kind>("newBusiness");
  // Tap the Goal legend to drop the goal bars and read the actuals on their own.
  const [showGoal, setShowGoal] = useState(true);
  // Prefer the server-anchored year passed by the parent (hydration-safe); fall
  // back to the client clock only if a caller doesn't provide one.
  const fallbackYear = useMemo(() => new Date().getFullYear(), []);
  const year = yearProp ?? fallbackYear;

  // Show only this calendar year's elapsed months (Jan → current), like the ref.
  const months = useMemo(() => rows.filter((m) => m.key.startsWith(String(year))), [rows, year]);

  const goalPer = MONTH_GOAL[kind];
  const actualOf = (m: MonthRow) => (kind === "newBusiness" ? m.newBusiness : kind === "oneTime" ? m.oneTime : m.retainer);

  const max = Math.max(1, ...months.map(actualOf), showGoal ? goalPer : 0);
  const ytdGoal = goalPer * months.length;
  const ytdActual = months.reduce((s, m) => s + actualOf(m), 0);
  const pct = ytdGoal > 0 ? (ytdActual / ytdGoal) * 100 : 0;
  const ahead = ytdActual >= ytdGoal;
  const ytdAllIn = months.reduce((s, m) => s + m.total, 0); // company context: every closed dollar

  return (
    <section className="rounded-2xl border border-border bg-panel p-4 shadow-panel">
      <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <h2 className="flex items-center gap-1.5 text-[14px] font-semibold text-foreground">
          <Target className="h-4 w-4 flex-none text-accent-foreground" /> Goal vs actual · {year}
        </h2>
        <div className="flex self-start rounded-full border border-border bg-secondary/60 p-0.5 sm:self-auto">
          {(["newBusiness", "oneTime", "retainer"] as Kind[]).map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setKind(v)}
              className={cn(
                "rounded-full px-2.5 py-1 text-[11.5px] font-semibold transition-colors",
                kind === v ? "bg-panel text-foreground shadow-panel" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {KIND_LABEL[v]}
            </button>
          ))}
        </div>
      </div>

      {/* legend — the Goal swatch is a toggle (tap to hide/show the goal bars) */}
      <div className="mb-2 flex items-center gap-4 text-[11px] text-muted-foreground">
        <button
          type="button"
          onClick={() => setShowGoal((v) => !v)}
          aria-pressed={showGoal}
          title={showGoal ? "Hide the goal bars" : "Show the goal bars"}
          className={cn("inline-flex items-center gap-1.5 rounded-full px-1 transition-opacity hover:text-foreground", showGoal ? "" : "opacity-45")}
        >
          <span className="h-2.5 w-2.5 rounded-sm border" style={{ background: showGoal ? GOAL_COLOR : "transparent", borderColor: GOAL_COLOR }} />
          <span className={cn(showGoal ? "" : "line-through")}>Goal {money(goalPer)}/mo</span>
        </button>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: "hsl(var(--accent))" }} /> Actual
        </span>
      </div>

      {/* grouped bars — scrolls horizontally on narrow screens. No fixed outer
          height: the columns size to content so the value labels on top are never
          clipped by the horizontal-scroll container (overflow-y resolves to auto). */}
      <div className="-mx-1 overflow-x-auto px-1 pb-1 pt-1 [scrollbar-width:thin]">
        <div className="flex min-w-[500px] items-end gap-2">
          {months.map((m, i) => {
            const a = actualOf(m);
            const gH = show ? Math.max(2, Math.round((goalPer / max) * 116)) : 0;
            const aH = show ? Math.max(2, Math.round((a / max) * 116)) : 0;
            return (
              <div key={m.key} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                <div className="flex h-4 items-end text-[9px] font-semibold tabular-nums text-foreground">{a >= 1000 ? kLabel(a) : ""}</div>
                <div className="flex w-full items-end justify-center gap-[3px]" style={{ height: 120 }}>
                  {showGoal ? (
                    <div
                      className="w-1/2 max-w-[13px] rounded-t-[3px]"
                      style={{ height: `${gH}px`, background: GOAL_COLOR, transition: "height .6s cubic-bezier(.22,.61,.36,1)", transitionDelay: `${i * 30}ms` }}
                    />
                  ) : null}
                  <div
                    className={cn("max-w-[13px] rounded-t-[3px]", showGoal ? "w-1/2" : "w-[13px]")}
                    style={{
                      height: `${aH}px`,
                      background: m.current ? "hsl(var(--accent))" : "hsl(var(--accent) / 0.78)",
                      transition: "height .6s cubic-bezier(.22,.61,.36,1)",
                      transitionDelay: `${i * 30 + 60}ms`,
                    }}
                  />
                </div>
                <div className={cn("text-[10px] tabular-nums", m.current ? "font-semibold text-foreground" : "text-muted-foreground")}>{m.label}</div>
              </div>
            );
          })}
          {months.length === 0 ? <div className="flex-1 py-8 text-center text-[12px] text-muted-foreground">No closed revenue yet this year.</div> : null}
        </div>
      </div>

      {/* YTD tiles */}
      <div className="mt-3 grid grid-cols-2 gap-3 border-t border-border pt-3">
        <div className="rounded-xl bg-secondary/40 p-3">
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">YTD goal</div>
          <div className="mt-0.5 text-[20px] font-bold leading-none tabular-nums text-foreground">{money(ytdGoal)}</div>
        </div>
        <div className="rounded-xl p-3" style={{ background: ahead ? "hsl(142 60% 42% / 0.12)" : "hsl(var(--accent) / 0.1)" }}>
          <div className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">YTD actual</div>
          <div className="mt-0.5 flex items-baseline gap-1.5">
            <span className="text-[20px] font-bold leading-none tabular-nums text-foreground">{money(ytdActual)}</span>
            <span className={cn("text-[11px] font-semibold", ahead ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground")}>{Math.round(pct)}%</span>
          </div>
        </div>
      </div>

      <p className="mt-2.5 text-center text-[11px] text-muted-foreground">
        All-in revenue (company): <span className="font-semibold tabular-nums text-foreground/80">{money(ytdAllIn)}</span> YTD · goal {money(SALES_GOALS.totalAnnual)}
      </p>
    </section>
  );
}
