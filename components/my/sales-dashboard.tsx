"use client";

// Mobile-first sales dashboard — the "at a glance" numbers for the sales team,
// wired to the live Monday Deals board. Period math runs client-side so Month /
// Quarter / Year switch instantly. Motion is pure CSS + SVG (no deps): cards
// stagger-reveal, numbers count up, bars transition when the period changes.

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  TrendingUp,
  TrendingDown,
  KanbanSquare,
  ArrowUpRight,
  Trophy,
  Layers,
  Flame,
  Sparkles,
  ArrowUp,
  Loader2,
  Users,
  ChevronDown,
} from "lucide-react";
import type { SalesData, OpenDeal } from "@/lib/monday/sales-dashboard";
import { ACTIVE_STAGES, ONE_TIME_TYPES } from "@/lib/monday/sales-dashboard";
import { DealDrawer } from "@/components/my/deal-drawer";
import { MonthlyGoalChart } from "@/components/my/monthly-goal-chart";
import { dateFromParts, type NowParts } from "@/lib/my/now";
import { cn } from "@/lib/utils";

type Period = "week" | "month" | "quarter" | "year";

const PERIOD_LABEL: Record<Period, string> = { week: "This week", month: "This month", quarter: "This quarter", year: "This year" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DOW = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];

// "Total" sentinel for the person filter.
const ALL = "__all__";

const ONE_TIME_SET = new Set<string>(ONE_TIME_TYPES);
// New/upsell recurring deal types (excludes "Renewal", which is retention).
const RECURRING_SET = new Set<string>(["Retainer", "Retainer Upsell", "Mix (One time + Recurring)"]);

// Per-deal credited value for the selected person: full for Total or a solo deal,
// split evenly when a deal has more than one owner (Billy: shared deals count half).
function creditOf(owners: string[], value: number, person: string): number {
  if (person === ALL) return value;
  if (!owners.includes(person)) return 0;
  return value / Math.max(1, owners.length);
}
function onDeal(owners: string[], person: string): boolean {
  return person === ALL || owners.includes(person);
}

function parseDate(d: string): Date {
  return new Date(d + "T00:00:00");
}

// [start, end) for the selected period, offset 0 = current, -1 = previous.
function rangeFor(period: Period, offset: number, now: Date): { start: Date; end: Date } {
  const y = now.getFullYear();
  const m = now.getMonth();
  if (period === "week") {
    const sow = new Date(y, m, now.getDate() - now.getDay() + offset * 7);
    return { start: sow, end: new Date(sow.getFullYear(), sow.getMonth(), sow.getDate() + 7) };
  }
  if (period === "month") return { start: new Date(y, m + offset, 1), end: new Date(y, m + offset + 1, 1) };
  if (period === "quarter") {
    const qs = Math.floor(m / 3) * 3 + offset * 3;
    return { start: new Date(y, qs, 1), end: new Date(y, qs + 3, 1) };
  }
  return { start: new Date(y + offset, 0, 1), end: new Date(y + offset + 1, 0, 1) };
}

type Bucket = { label: string; value: number; current: boolean };

function bucketsFor(period: Period, start: Date, end: Date, now: Date, deals: { d: Date; v: number }[]): Bucket[] {
  const within = deals.filter((x) => x.d >= start && x.d < end);
  if (period === "week") {
    const b: Bucket[] = DOW.map((label) => ({ label, value: 0, current: false }));
    for (const x of within) b[x.d.getDay()].value += x.v;
    if (now >= start && now < end) b[now.getDay()].current = true;
    return b;
  }
  if (period === "month") {
    const days = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
    const n = Math.ceil(days / 7);
    const b: Bucket[] = Array.from({ length: n }, (_, i) => ({ label: `W${i + 1}`, value: 0, current: false }));
    for (const x of within) b[Math.min(n - 1, Math.floor((x.d.getDate() - 1) / 7))].value += x.v;
    const curIdx = now >= start && now < end ? Math.min(n - 1, Math.floor((now.getDate() - 1) / 7)) : -1;
    if (curIdx >= 0) b[curIdx].current = true;
    return b;
  }
  if (period === "quarter") {
    const b: Bucket[] = Array.from({ length: 3 }, (_, i) => ({ label: MONTHS[start.getMonth() + i], value: 0, current: false }));
    for (const x of within) b[x.d.getMonth() - start.getMonth()].value += x.v;
    if (now >= start && now < end) b[now.getMonth() - start.getMonth()].current = true;
    return b;
  }
  const b: Bucket[] = MONTHS.map((label) => ({ label, value: 0, current: false }));
  for (const x of within) b[x.d.getMonth()].value += x.v;
  if (now >= start && now < end) b[now.getMonth()].current = true;
  return b;
}

function money(v: number): string {
  const n = Math.round(v);
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(abs >= 10_000_000 ? 1 : 2)}M`;
  if (abs >= 1_000) return `$${(n / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}k`;
  return `$${n}`;
}
function moneyFull(v: number): string {
  return `$${Math.round(v).toLocaleString("en-US")}`;
}

// ── count-up hook: eases to `target` over ~750ms when `ready`, re-runs on change
function useCountUp(target: number, ready: boolean): number {
  const [val, setVal] = useState(0);
  const fromRef = useRef(0);
  useEffect(() => {
    if (!ready) return;
    const from = fromRef.current;
    const start = performance.now();
    const dur = 750;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      const eased = 1 - Math.pow(1 - p, 3);
      const cur = from + (target - from) * eased;
      setVal(cur);
      if (p < 1) raf = requestAnimationFrame(tick);
      else fromRef.current = target;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ready]);
  return val;
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { v: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex w-full rounded-full border border-border bg-secondary/60 p-0.5">
      {options.map((o) => (
        <button
          key={o.v}
          type="button"
          onClick={() => onChange(o.v)}
          className={cn(
            "flex-1 rounded-full px-2 py-1.5 text-center text-[12.5px] font-semibold transition-colors",
            value === o.v ? "bg-panel text-foreground shadow-panel" : "text-muted-foreground hover:text-foreground"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Sparkline({ values }: { values: number[] }) {
  const max = Math.max(1, ...values);
  const w = 72;
  const h = 24;
  const pts = values.map((v, i) => {
    const x = values.length > 1 ? (i / (values.length - 1)) * w : w / 2;
    const y = h - (v / max) * (h - 3) - 1.5;
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="overflow-visible" aria-hidden>
      <polyline
        points={pts.join(" ")}
        fill="none"
        style={{ stroke: "hsl(var(--accent))" }}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {values.length > 0 ? (
        <circle
          cx={values.length > 1 ? w : w / 2}
          cy={h - (values[values.length - 1] / max) * (h - 3) - 1.5}
          r={2.5}
          style={{ fill: "hsl(var(--accent))" }}
        />
      ) : null}
    </svg>
  );
}

// People to keep out of the filter (non-sales owners who show up on a stray deal).
const EXCLUDE_PEOPLE = new Set<string>(["Noah Rahman"]);

export function SalesDashboard({ data, firstName, viewerName = "", nowParts }: { data: SalesData; firstName: string; viewerName?: string; nowParts: NowParts }) {
  const people = useMemo(() => data.people.filter((p) => !EXCLUDE_PEOPLE.has(p)), [data.people]);
  const [period, setPeriod] = useState<Period>("month");
  // Default the view to the person looking at it (their own numbers); they can
  // switch to Total / anyone else.
  const [person, setPerson] = useState<string>(() => (viewerName && people.includes(viewerName) ? viewerName : ALL));
  const [tab, setTab] = useState<"reps" | "verticals" | "open">("reps");
  const [ready, setReady] = useState(false);
  // Which pipeline stage is expanded to show its deals.
  const [stageDrill, setStageDrill] = useState<string | null>(null);
  const [openDeal, setOpenDeal] = useState<{ id: string; name: string } | null>(null);
  const [openList, setOpenList] = useState<OpenDeal[]>(data.open);
  // Eastern "now" rebuilt from server-provided parts — identical component
  // reads on the UTC server and the ET client, so the period math and labels
  // below hydrate cleanly (no #425).
  const now = useMemo(() => dateFromParts(nowParts), [nowParts]);

  useEffect(() => {
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, []);

  const wonDeals = useMemo(() => data.won.map((w) => ({ ...w, date: parseDate(w.d) })), [data.won]);
  const lostDates = useMemo(() => data.lostDates.map(parseDate), [data.lostDates]);

  const m = useMemo(() => {
    const { start, end } = rangeFor(period, 0, now);
    const prev = rangeFor(period, -1, now);
    const inRange = (d: Date, r: { start: Date; end: Date }) => d >= r.start && d < r.end;

    const cur = wonDeals.filter((w) => inRange(w.date, { start, end })); // team, this period
    const prevAll = wonDeals.filter((w) => inRange(w.date, prev)); // team, prev period

    // Person-scoped, split-credit values drive the headline metrics.
    const curScoped = cur.filter((w) => onDeal(w.owners, person));
    const prevScoped = prevAll.filter((w) => onDeal(w.owners, person));
    const wonValue = curScoped.reduce((s, w) => s + creditOf(w.owners, w.v, person), 0);
    const prevValue = prevScoped.reduce((s, w) => s + creditOf(w.owners, w.v, person), 0);
    const wonCount = curScoped.length;
    const avg = wonCount > 0 ? wonValue / wonCount : 0;
    const delta = prevValue > 0 ? ((wonValue - prevValue) / prevValue) * 100 : wonValue > 0 ? 100 : 0;

    // Win rate stays team-level — Lost deals aren't owner-attributed in the feed.
    const lostCount = lostDates.filter((d) => inRange(d, { start, end })).length;
    const teamWon = cur.length;
    const winRate = teamWon + lostCount > 0 ? (teamWon / (teamWon + lostCount)) * 100 : 0;

    const buckets = bucketsFor(
      period,
      start,
      end,
      now,
      curScoped.map((w) => ({ d: w.date, v: creditOf(w.owners, w.v, person) }))
    );

    // Reps leaderboard: always team-wide with split credit so shares reconcile.
    const byOwner = new Map<string, { value: number; count: number }>();
    for (const w of cur) {
      const owners = w.owners.length ? w.owners : ["Unassigned"];
      const credit = w.v / owners.length;
      for (const o of owners) {
        const a = byOwner.get(o) ?? { value: 0, count: 0 };
        a.value += credit;
        a.count += 1;
        byOwner.set(o, a);
      }
    }
    const reps = [...byOwner.entries()].map(([name, x]) => ({ name, ...x })).sort((a, b) => b.value - a.value).slice(0, 6);

    // Verticals follow the person filter (their own won-by-vertical).
    const byVert = new Map<string, { value: number; count: number }>();
    for (const w of curScoped) {
      const b = byVert.get(w.vert) ?? { value: 0, count: 0 };
      b.value += creditOf(w.owners, w.v, person);
      b.count += 1;
      byVert.set(w.vert, b);
    }
    const verticals = [...byVert.entries()].map(([name, x]) => ({ name, ...x })).sort((a, b) => b.value - a.value).slice(0, 6);

    return { wonValue, prevValue, wonCount, winRate, avg, delta, buckets, reps, verticals };
  }, [period, wonDeals, lostDates, now, person]);

  // Open pipeline, person-scoped. Derived from openList so drawer saves + the
  // person filter both reflect here.
  const openView = useMemo(() => {
    const list = openList.filter((d) => onDeal(d.owners, person));
    const map = new Map<string, { stage: string; count: number; value: number }>();
    for (const s of ACTIVE_STAGES) map.set(s, { stage: s, count: 0, value: 0 });
    for (const d of list) {
      const b = map.get(d.stage);
      if (b) {
        b.count += 1;
        b.value += creditOf(d.owners, d.value, person);
      }
    }
    const byStage = ACTIVE_STAGES.map((s) => map.get(s)!);
    const value = byStage.reduce((s, b) => s + b.value, 0);
    const count = byStage.reduce((s, b) => s + b.count, 0);
    const weighted = list.reduce((s, d) => s + creditOf(d.owners, d.value, person) * (d.prob / 100), 0);
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const soon = new Date(today.getTime() + 7 * 86400000);
    const closingSoon = list.filter((d) => {
      if (!d.closeDate) return false;
      const cd = parseDate(d.closeDate);
      return cd >= today && cd <= soon;
    }).length;
    return { list, byStage, value, count, weighted, closingSoon };
  }, [openList, person, now]);

  // Team monthly rows for the goal-vs-actual chart (always team, ignores person).
  const teamMonths = useMemo(() => {
    const y = now.getFullYear();
    const curMo = now.getMonth();
    const map = new Map<string, { total: number; oneTime: number; retainer: number; newBusiness: number }>();
    for (let mo = 0; mo <= curMo; mo++) map.set(`${y}-${String(mo + 1).padStart(2, "0")}`, { total: 0, oneTime: 0, retainer: 0, newBusiness: 0 });
    for (const w of data.won) {
      const cell = map.get(w.d.slice(0, 7));
      if (!cell) continue;
      cell.total += w.v; // all closed revenue
      if (ONE_TIME_SET.has(w.type)) cell.oneTime += w.v; // one-off projects
      if (RECURRING_SET.has(w.type) && w.nb) cell.retainer += w.v; // new retainers only
      if (w.nb) cell.newBusiness += w.v; // all net-new business
    }
    return [...map.entries()].map(([key, c]) => ({ key, label: MONTHS[Number(key.slice(5, 7)) - 1], current: key === `${y}-${String(curMo + 1).padStart(2, "0")}`, ...c }));
  }, [data.won, now]);

  const wonAnim = useCountUp(m.wonValue, ready);
  const rateAnim = useCountUp(m.winRate, ready);
  const openAnim = useCountUp(openView.value, ready);
  const avgAnim = useCountUp(m.avg, ready);

  const barMax = Math.max(1, ...m.buckets.map((b) => b.value));
  const stageMax = Math.max(1, ...openView.byStage.map((b) => b.value));
  const up = m.delta >= 0;
  // Nothing closed yet this period → a red "−100% vs last" pill is just noise
  // (the big $0 and the "last {period}" reference already say it, and early in a
  // period it's an unfair partial-vs-full compare). Show a calm "—" instead; any
  // non-zero number still gets its real up/down delta.
  const noWon = m.wonValue === 0;
  const scoped = person !== ALL;

  // Deal-row display for the drill lists. In a person view a co-owned deal is
  // shown at the viewer's credited share — the SAME creditOf the stage/pipeline
  // totals sum — so the rows always add up to the header (they used to show the
  // full value and overshoot it). Shared deals list their co-owners so the
  // smaller number reads as "my share of a joint deal," with the full size noted.
  const rowValue = (d: OpenDeal) => (person === ALL ? d.value : creditOf(d.owners, d.value, person));
  const ownerLine = (d: OpenDeal) => (d.owners.length > 1 ? d.owners.join(" · ") : d.owner);
  const isShared = (d: OpenDeal) => person !== ALL && d.owners.length > 1 && d.owners.includes(person);

  let delay = 0;
  const nextDelay = () => (delay += 55);

  return (
    <div className="mx-auto max-w-xl">
      <style>{`
        @keyframes sdReveal { from { opacity: 0; transform: translateY(12px); } to { opacity: 1; transform: none; } }
        .sd-reveal { opacity: 0; animation: sdReveal .55s cubic-bezier(.22,.61,.36,1) forwards; }
        @media (prefers-reduced-motion: reduce) { .sd-reveal { animation: none; opacity: 1; } }
      `}</style>

      {/* Header */}
      <Link href="/my" className="mb-3 hidden items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground md:inline-flex">
        <ChevronLeft className="h-4 w-4" /> My Surroundings
      </Link>
      <div className="sd-reveal mb-4 flex items-end justify-between gap-3" style={{ animationDelay: `${nextDelay()}ms` }}>
        <div>
          <p className="text-[12.5px] font-medium uppercase tracking-[0.08em] text-muted-foreground">Sales</p>
          <h1 className="mt-0.5 text-[26px] font-bold leading-none tracking-tight text-foreground">
            {firstName ? `${firstName}'s dashboard` : "Sales dashboard"}
          </h1>
        </div>
      </div>

      <div className="sd-reveal mb-3" style={{ animationDelay: `${nextDelay()}ms` }}>
        <Segmented
          value={period}
          onChange={setPeriod}
          options={[
            { v: "week", label: "Week" },
            { v: "month", label: "Month" },
            { v: "quarter", label: "Quarter" },
            { v: "year", label: "Year" },
          ]}
        />
      </div>

      {/* Person filter — Total + each BD/AM */}
      <div className="sd-reveal mb-4" style={{ animationDelay: `${nextDelay()}ms` }}>
        <PersonFilter people={people} value={person} onChange={setPerson} />
      </div>

      {/* Ask Surroundings */}
      <div className="sd-reveal mb-3" style={{ animationDelay: `${nextDelay()}ms` }}>
        <AskBar data={data} period={period} />
      </div>

      {/* Hero — Won revenue */}
      <div
        className="sd-reveal mb-3 overflow-hidden rounded-2xl border border-border p-5"
        style={{
          animationDelay: `${nextDelay()}ms`,
          background: "linear-gradient(135deg, hsl(var(--accent) / 0.16), hsl(var(--panel)) 62%)",
        }}
      >
        <div className="flex items-center justify-between">
          <span className="text-[12.5px] font-medium text-muted-foreground">Won revenue · {PERIOD_LABEL[period]}</span>
          <span
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-semibold",
              noWon
                ? "bg-secondary text-muted-foreground"
                : up
                  ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                  : "bg-rose-500/15 text-rose-600 dark:text-rose-400"
            )}
            title={noWon ? "No revenue closed yet this period" : undefined}
          >
            {noWon ? (
              "—"
            ) : (
              <>
                {up ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                {m.delta > 0 ? "+" : ""}
                {m.delta.toFixed(0)}%
              </>
            )}
          </span>
        </div>
        <div className="mt-1.5 flex items-end justify-between gap-3">
          <div className="text-[40px] font-bold leading-none tracking-tight text-foreground tabular-nums">{money(wonAnim)}</div>
          <Sparkline values={m.buckets.map((b) => b.value)} />
        </div>
        <div className="mt-2 text-[12.5px] text-muted-foreground">
          {m.wonCount} {m.wonCount === 1 ? "deal" : "deals"} won · avg {money(m.avg)} · last {period} {money(m.prevValue)}
        </div>
      </div>

      {/* KPI grid */}
      <div className="mb-3 grid grid-cols-2 gap-3">
        <Kpi label="Deals won" value={`${m.wonCount}`} sub={scoped ? `${person.split(" ")[0]} · ${PERIOD_LABEL[period].toLowerCase()}` : PERIOD_LABEL[period]} delay={nextDelay()} />
        <Kpi label="Win rate" value={`${Math.round(rateAnim)}%`} sub="team · win vs loss" delay={nextDelay()} accent />
        <Kpi label="Open pipeline" value={money(openAnim)} sub={`${openView.count} active · ${openView.closingSoon} due ≤7d`} delay={nextDelay()} />
        <Kpi label="Avg deal" value={money(avgAnim)} sub={`weighted ${money(openView.weighted)}`} delay={nextDelay()} />
      </div>

      {/* Goal vs actual — monthly, team */}
      <div className="sd-reveal mb-3" style={{ animationDelay: `${nextDelay()}ms` }}>
        <MonthlyGoalChart rows={teamMonths} show={ready} year={now.getFullYear()} />
      </div>

      {/* Won trend */}
      <section className="sd-reveal mb-3 rounded-2xl border border-border bg-panel p-4 shadow-panel" style={{ animationDelay: `${nextDelay()}ms` }}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-foreground">Won revenue</h2>
          <span className="text-[12px] text-muted-foreground">{PERIOD_LABEL[period]}</span>
        </div>
        <div className="flex items-end justify-between gap-2">
          {m.buckets.map((b, i) => {
            const hpx = ready ? Math.max(3, Math.round((b.value / barMax) * 132)) : 0;
            return (
              <div key={`${period}-${b.label}-${i}`} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                <div className="h-3.5 text-[10px] font-semibold tabular-nums text-muted-foreground">{b.value >= 1000 ? money(b.value) : ""}</div>
                <div
                  className="w-full max-w-[34px] rounded-t-md"
                  style={{
                    height: `${hpx}px`,
                    background: b.current ? "hsl(var(--accent))" : "hsl(var(--accent) / 0.3)",
                    transition: "height .6s cubic-bezier(.22,.61,.36,1)",
                    transitionDelay: `${i * 45}ms`,
                  }}
                />
                <div className={cn("text-[11px] tabular-nums", b.current ? "font-semibold text-foreground" : "text-muted-foreground")}>{b.label}</div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Pipeline by stage */}
      <section className="sd-reveal mb-3 rounded-2xl border border-border bg-panel p-4 shadow-panel" style={{ animationDelay: `${nextDelay()}ms` }}>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-foreground">Open pipeline by stage</h2>
          <span className="text-[12px] font-semibold text-foreground">{money(openView.value)}</span>
        </div>
        <div className="space-y-2.5">
          {openView.byStage.map((b, i) => {
            const on = stageDrill === b.stage;
            const stageDeals = openView.list.filter((d) => d.stage === b.stage);
            return (
              <div key={b.stage}>
                <button
                  type="button"
                  onClick={() => b.count > 0 && setStageDrill((s) => (s === b.stage ? null : b.stage))}
                  aria-expanded={on}
                  className={cn("w-full text-left", b.count > 0 ? "cursor-pointer" : "cursor-default")}
                >
                  <div className="mb-1 flex items-center justify-between text-[12.5px]">
                    <span className="flex items-center gap-1 text-foreground">
                      {b.stage}
                      {b.count > 0 ? <ChevronDown className={cn("h-3 w-3 text-muted-foreground transition-transform", on && "rotate-180")} /> : null}
                    </span>
                    <span className="tabular-nums text-muted-foreground">
                      {b.count} · {money(b.value)}
                    </span>
                  </div>
                  <div className="h-2.5 w-full overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: ready ? `${Math.max(3, (b.value / stageMax) * 100)}%` : "0%",
                        background: on ? "hsl(var(--accent))" : "hsl(var(--accent) / 0.75)",
                        transition: "width .7s cubic-bezier(.22,.61,.36,1)",
                        transitionDelay: `${i * 70}ms`,
                      }}
                    />
                  </div>
                </button>
                {on ? (
                  <ul className="mt-2 space-y-0.5 rounded-xl border border-border bg-secondary/30 p-1.5">
                    {stageDeals.length === 0 ? (
                      <li className="px-2 py-1.5 text-[12px] text-muted-foreground">No open deals in this stage.</li>
                    ) : (
                      stageDeals.map((d) => (
                        <li key={d.id}>
                          <button
                            type="button"
                            onClick={() => setOpenDeal({ id: d.id, name: d.name })}
                            className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-panel"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-[13px] font-medium text-foreground">{d.company}</div>
                              <div className="truncate text-[11px] text-muted-foreground">{ownerLine(d)}</div>
                            </div>
                            <span className="flex-none text-right">
                              <span className="block text-[12.5px] font-semibold tabular-nums text-foreground">{money(rowValue(d))}</span>
                              {isShared(d) ? <span className="block text-[10px] tabular-nums text-muted-foreground">of {money(d.value)}</span> : null}
                            </span>
                          </button>
                        </li>
                      ))
                    )}
                  </ul>
                ) : null}
              </div>
            );
          })}
        </div>
        <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5 text-[12px] text-muted-foreground">
          <span>+ {data.nurture.count} in nurture</span>
          <span className="tabular-nums">{money(data.nurture.value)}</span>
        </div>
      </section>

      {/* Leaderboard */}
      <section className="sd-reveal mb-3 rounded-2xl border border-border bg-panel p-4 shadow-panel" style={{ animationDelay: `${nextDelay()}ms` }}>
        <div className="mb-3 flex items-center gap-1.5">
          <TabBtn active={tab === "reps"} onClick={() => setTab("reps")} icon={<Trophy className="h-3.5 w-3.5" />} label="Top reps" />
          <TabBtn active={tab === "verticals"} onClick={() => setTab("verticals")} icon={<Layers className="h-3.5 w-3.5" />} label="Verticals" />
          <TabBtn active={tab === "open"} onClick={() => setTab("open")} icon={<Flame className="h-3.5 w-3.5" />} label="Live deals" />
        </div>

        {tab === "open" ? (
          <ul className="space-y-1">
            {openView.list.slice(0, 6).map((d, i) => (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() => setOpenDeal({ id: d.id, name: d.name })}
                  className="flex w-full items-center gap-3 rounded-lg px-1.5 py-2 text-left transition-colors hover:bg-secondary/60"
                >
                  <span className="w-4 flex-none text-center text-[12px] font-semibold tabular-nums text-muted-foreground">{i + 1}</span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-medium text-foreground">{d.company}</div>
                    <div className="truncate text-[11.5px] text-muted-foreground">
                      {d.stage} · {ownerLine(d)}
                    </div>
                  </div>
                  <span className="flex-none text-[13px] font-semibold tabular-nums text-foreground">{money(rowValue(d))}</span>
                </button>
              </li>
            ))}
            {openView.list.length === 0 ? <li className="py-3 text-center text-[13px] text-muted-foreground">No active deals.</li> : null}
          </ul>
        ) : (
          <Ranked rows={tab === "reps" ? m.reps : m.verticals} highlight={tab === "reps" && scoped ? person : undefined} />
        )}
      </section>

      {/* Footer link to the board */}
      <Link
        href="/my/pipeline"
        className="sd-reveal mb-2 flex items-center justify-between rounded-2xl border border-border bg-foreground px-4 py-3.5 text-background shadow-panel transition-opacity hover:opacity-90"
        style={{ animationDelay: `${nextDelay()}ms` }}
      >
        <span className="flex items-center gap-2 text-[14px] font-semibold">
          <KanbanSquare className="h-5 w-5" /> Open the pipeline board
        </span>
        <ArrowUpRight className="h-5 w-5" />
      </Link>

      <p className="pb-2 text-center text-[11px] text-muted-foreground">
        Live from the Deals board · {data.totalWon.count.toLocaleString("en-US")} won all-time ({moneyFull(data.totalWon.value)})
      </p>

      {openDeal ? (
        <DealDrawer
          dealId={openDeal.id}
          initialName={openDeal.name}
          onClose={() => setOpenDeal(null)}
          onSaved={(patch) =>
            setOpenList((list) =>
              list.map((d) =>
                d.id === openDeal.id
                  ? { ...d, ...(patch.stage ? { stage: patch.stage } : {}), ...(patch.value !== undefined ? { value: patch.value } : {}) }
                  : d
              )
            )
          }
        />
      ) : null}
    </div>
  );
}

const SUGGESTIONS = ["Who's closest to closing?", "How's the month pacing?", "Who's leading this quarter?"];

export function AskBar({ data, period }: { data?: SalesData; period: Period }) {
  const [q, setQ] = useState("");
  const [loading, setLoading] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [asked, setAsked] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  // Grounding context. When the page preloads it (the dashboard does), use that;
  // when it doesn't (the Sales page now renders on the pipeline read alone to
  // stay fast), pull it once in the background so answers stay grounded + fast.
  const [ctx, setCtx] = useState<SalesData | undefined>(data);
  const ctxReq = useRef(false);
  useEffect(() => {
    if (data) {
      setCtx(data);
      return;
    }
    if (ctxReq.current) return;
    ctxReq.current = true;
    fetch("/api/my/sales/context")
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (b?.data) setCtx(b.data as SalesData);
      })
      .catch(() => {
        /* the ask route refetches server-side if context is missing */
      });
  }, [data]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || loading) return;
    setLoading(true);
    setErr(null);
    setAnswer(null);
    setAsked(text);
    try {
      const res = await fetch("/api/my/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Hand the server the context we have so it skips the board refetch; if
        // it isn't loaded yet, the route rebuilds it itself (just slower).
        body: JSON.stringify({ question: text, context: ctx, period }),
      });
      const body = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok) throw new Error(body.error || "Couldn't get an answer.");
      setAnswer(body.answer ?? "");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Something went wrong.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-panel p-3 shadow-panel">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(q);
        }}
        className="flex items-center gap-2"
      >
        <Sparkles className="ml-1 h-4 w-4 flex-none text-accent-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Ask about your pipeline…"
          className="min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-muted-foreground"
        />
        <button
          type="submit"
          disabled={loading || !q.trim()}
          className="flex h-8 w-8 flex-none items-center justify-center rounded-full bg-foreground text-background transition-opacity disabled:opacity-40"
          aria-label="Ask"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
        </button>
      </form>

      {!asked && !loading ? (
        <div className="mt-2 flex gap-1.5 overflow-x-auto pb-0.5 [&::-webkit-scrollbar]:hidden [scrollbar-width:none] [&>*]:flex-none md:flex-wrap md:overflow-visible md:pb-0">
          {SUGGESTIONS.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setQ(s);
                ask(s);
              }}
              className="rounded-full border border-border bg-secondary/50 px-2.5 py-1 text-[11.5px] text-muted-foreground transition-colors hover:text-foreground"
            >
              {s}
            </button>
          ))}
        </div>
      ) : null}

      {asked ? (
        <div className="mt-3 border-t border-border pt-3">
          <div className="mb-1.5 text-[12px] font-medium text-muted-foreground">{asked}</div>
          {loading ? (
            <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <Loader2 className="h-3.5 w-3.5 animate-spin" /> Thinking…
            </div>
          ) : err ? (
            <div className="text-[13px] text-rose-600 dark:text-rose-400">{err}</div>
          ) : (
            <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-foreground">{answer}</div>
          )}
          {!loading ? (
            <button
              type="button"
              onClick={() => {
                setAsked(null);
                setAnswer(null);
                setErr(null);
                setQ("");
              }}
              className="mt-2 text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
            >
              Ask something else
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Kpi({ label, value, sub, delay, accent }: { label: string; value: string; sub: string; delay: number; accent?: boolean }) {
  return (
    <div
      className={cn("sd-reveal rounded-2xl border p-4 shadow-panel", accent ? "border-accent/30" : "border-border bg-panel")}
      style={{ animationDelay: `${delay}ms`, background: accent ? "hsl(var(--accent) / 0.1)" : undefined }}
    >
      <div className="text-[12px] font-medium text-muted-foreground">{label}</div>
      <div className="mt-1 text-[26px] font-bold leading-none tracking-tight text-foreground tabular-nums">{value}</div>
      <div className="mt-1.5 truncate text-[11.5px] text-muted-foreground">{sub}</div>
    </div>
  );
}

function TabBtn({ active, onClick, icon, label }: { active: boolean; onClick: () => void; icon: ReactNode; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-semibold transition-colors",
        active ? "bg-accent-soft text-accent-foreground" : "text-muted-foreground hover:bg-secondary/60"
      )}
    >
      {icon}
      {label}
    </button>
  );
}

function Ranked({ rows, highlight }: { rows: { name: string; value: number; count: number }[]; highlight?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (rows.length === 0) return <div className="py-3 text-center text-[13px] text-muted-foreground">Nothing won in this period yet.</div>;
  return (
    <ul className="space-y-2.5">
      {rows.map((r, i) => {
        const hot = highlight && r.name === highlight;
        return (
          <li key={r.name} className={cn("flex items-center gap-3 rounded-lg", hot && "-mx-1.5 bg-accent-soft/60 px-1.5 py-1")}>
            <span className={cn("w-4 flex-none text-center text-[12px] font-semibold tabular-nums", hot ? "text-accent-foreground" : "text-muted-foreground")}>{i + 1}</span>
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center justify-between gap-2">
                <span className={cn("truncate text-[13px] font-medium", hot ? "text-accent-foreground" : "text-foreground")}>{r.name}</span>
                <span className="flex-none text-[12.5px] font-semibold tabular-nums text-foreground">{money(r.value)}</span>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                <div className="h-full rounded-full" style={{ width: `${(r.value / max) * 100}%`, background: "hsl(var(--accent))" }} />
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

// Horizontal chip row: Total + each BD/AM. Scrolls on narrow screens.
function PersonFilter({ people, value, onChange }: { people: string[]; value: string; onChange: (v: string) => void }) {
  const chips = [{ v: ALL, label: "Total" }, ...people.map((p) => ({ v: p, label: p }))];
  return (
    <div className="flex items-center gap-2">
      <Users className="h-3.5 w-3.5 flex-none text-muted-foreground" />
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {chips.map((c) => (
          <button
            key={c.v}
            type="button"
            onClick={() => onChange(c.v)}
            className={cn(
              "flex-none whitespace-nowrap rounded-full border px-3 py-1.5 text-[12.5px] font-semibold transition-colors",
              value === c.v
                ? "border-accent/40 bg-accent-soft text-accent-foreground"
                : "border-border bg-secondary/50 text-muted-foreground hover:text-foreground"
            )}
          >
            {c.label}
          </button>
        ))}
      </div>
    </div>
  );
}

