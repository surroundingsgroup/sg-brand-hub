"use client";

// Sales command center — the lead card on My Surroundings for the BD/sales
// team and leadership. Team-wide pipeline off the Deals board, now with a
// full animated reveal: count-up KPIs, a sweeping north-star ring, bars and
// the 12-month trend that grow in, gradient accents and hover motion. Data is
// live from Monday (passed in from the server page).

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  Target,
  TrendingUp,
  TrendingDown,
  KanbanSquare,
  CalendarClock,
  AlertTriangle,
  ArrowRight,
  MoreHorizontal,
  Trophy,
  DollarSign,
  Percent,
  Gauge,
  Timer,
  Coins,
  Repeat,
  Users,
  Sparkles,
  Pencil,
  Check,
  X,
  Loader2,
  SlidersHorizontal,
  Layers,
  Flag,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  UserSearch,
  Contact,
  FileText,
} from "lucide-react";
import { SALES_TARGETS, DEFAULT_GOALS, type SalesPipeline, type OpenDeal, type SalesGoals } from "@/lib/monday/sales-pipeline";
import { stageHsl } from "@/lib/monday/stage-colors";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { InfoTip } from "@/components/my/info-tip";
import { MonthlyGoalChart } from "@/components/my/monthly-goal-chart";
import { DealDrawer } from "@/components/my/deal-drawer";
import { dateFromParts, type NowParts } from "@/lib/my/now";

// Person filter sentinel + people hidden from the picker (match the dashboard).
const ALL = "__all__";
const EXCLUDE_PEOPLE = new Set(["Noah Rahman"]);

function usd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `$${Math.round(n / 1_000)}K`;
  return `$${Math.round(n)}`;
}
function shortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

// ── Motion primitives ────────────────────────────────────────────────────────
function prefersReduced(): boolean {
  return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Animated count-up. Renders the final value on the server, then eases from 0. */
function Count({ value, format, dur = 1000 }: { value: number; format: (n: number) => string; dur?: number }) {
  const [n, setN] = useState(value);
  useEffect(() => {
    if (prefersReduced()) {
      setN(value);
      return;
    }
    let raf = 0;
    const start = performance.now();
    setN(0);
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / dur);
      const e = 1 - Math.pow(1 - p, 3);
      setN(value * e);
      if (p < 1) raf = requestAnimationFrame(tick);
      else setN(value);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, dur]);
  return <>{format(n)}</>;
}

/** True a frame after mount (immediately under reduced motion) — drives CSS reveals. */
function useMounted(): boolean {
  const [m, setM] = useState(false);
  useEffect(() => {
    if (prefersReduced()) {
      setM(true);
      return;
    }
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setM(true)));
    return () => cancelAnimationFrame(id);
  }, []);
  return m;
}

function Reveal({ show, delay = 0, className, children }: { show: boolean; delay?: number; className?: string; children: React.ReactNode }) {
  return (
    <div
      className={className}
      style={{
        opacity: show ? 1 : 0,
        transform: show ? "none" : "translateY(10px)",
        transition: "opacity .5s ease, transform .55s cubic-bezier(.2,.8,.2,1)",
        transitionDelay: `${delay}ms`,
      }}
    >
      {children}
    </div>
  );
}

// A deal row inside a drill-down. Opens the in-app deal drawer (edit inline,
// writes straight to Monday) instead of bouncing out to the board.
function DealLine({ d, onOpen, person = ALL }: { d: OpenDeal; onOpen: (d: OpenDeal) => void; person?: string }) {
  // In a person view, show the viewer's credited share of a co-owned deal — the
  // same split the funnel/KPI headers use — so a drill list adds up to the tile
  // it came from. The co-owners are listed, so the smaller number reads as a
  // share of a joint deal rather than a wrong figure.
  const shared = person !== ALL && d.owners.length > 1 && d.owners.includes(person);
  const val = person === ALL || !d.owners.includes(person) ? d.value : d.value / Math.max(1, d.owners.length);
  const owner = d.owners.length > 1 ? d.owners.join(" · ") : d.owner;
  return (
    <button
      type="button"
      onClick={() => onOpen(d)}
      className="group/dl -mx-2 flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-secondary/70"
    >
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13px] font-medium text-foreground">{d.company}</span>
        <span className="block truncate text-[11px] text-muted-foreground">{owner}</span>
      </span>
      <span className="flex-none text-right">
        <span className="block text-[12px] font-semibold tabular-nums text-foreground">{usd(val)}</span>
        <span className="block text-[10.5px] tabular-nums text-muted-foreground">{shared ? `of ${usd(d.value)}` : shortDate(d.closeDate)}</span>
      </span>
    </button>
  );
}

// Shared drill-down panel: a compact list of the deals behind a stat tile,
// funnel stage or KPI. Each row opens the deal drawer.
function DrillPanel({
  title,
  icon,
  deals,
  onOpen,
  onClose,
  person = ALL,
}: {
  title: string;
  icon: React.ReactNode;
  deals: OpenDeal[];
  onOpen: (d: OpenDeal) => void;
  onClose: () => void;
  person?: string;
}) {
  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-border/70 bg-panel">
      <div className="flex items-center justify-between border-b border-border/60 bg-secondary/40 px-3.5 py-2">
        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
          {icon}
          {title}
          <span className="text-foreground/70">· {deals.length}</span>
        </div>
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground">
          <X className="h-3 w-3" /> Close
        </button>
      </div>
      <div className="px-3.5 py-1.5">
        {deals.length === 0 ? (
          <p className="py-2 text-[12px] text-muted-foreground">No deals here right now.</p>
        ) : (
          <div className="divide-y divide-border/50">
            {deals.slice(0, 12).map((d) => (
              <DealLine key={d.id} d={d} onOpen={onOpen} person={person} />
            ))}
          </div>
        )}
        {deals.length > 12 ? (
          <Link href="/my/pipeline" className="mb-1 mt-1 inline-flex items-center gap-1 text-[11px] font-medium text-accent-foreground hover:underline">
            +{deals.length - 12} more on the pipeline board <ArrowRight className="h-3 w-3" />
          </Link>
        ) : null}
      </div>
    </div>
  );
}

function Bar({ pct, grown, delay = 0, className, style }: { pct: number; grown: boolean; delay?: number; className?: string; style?: React.CSSProperties }) {
  return (
    <span
      className={className}
      style={{ width: grown ? `${pct}%` : "0%", transition: "width .85s cubic-bezier(.2,.85,.25,1)", transitionDelay: `${delay}ms`, ...style }}
    />
  );
}

function Kpi({ icon, label, value, foot, glow, info, delay, show, onClick, active }: { icon: React.ReactNode; label: string; value: React.ReactNode; foot?: React.ReactNode; glow?: boolean; info?: string; delay: number; show: boolean; onClick?: () => void; active?: boolean }) {
  // A clickable tile stays a <div role="button"> (not a <button>) so the ⓘ info
  // tooltip's own button can nest inside it without invalid button-in-button markup.
  const interactive = onClick
    ? {
        role: "button" as const,
        tabIndex: 0,
        onClick,
        onKeyDown: (e: React.KeyboardEvent) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onClick();
          }
        },
        "aria-expanded": active,
      }
    : {};
  return (
    <Reveal show={show} delay={delay}>
      <div
        {...interactive}
        className={cn(
          "group rounded-xl border bg-secondary/40 p-3.5 transition-all duration-300 hover:-translate-y-0.5 hover:shadow-panel-hover",
          glow ? "border-accent/35" : "border-border/70",
          onClick && "cursor-pointer",
          active && "border-accent/60 shadow-panel-hover"
        )}
      >
        <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          <span className="text-muted-foreground/80">{icon}</span>
          {label}
          {info ? <InfoTip text={info} /> : null}
          {onClick ? <ChevronDown className={cn("ml-auto h-3.5 w-3.5 text-muted-foreground/70 transition-transform", active && "rotate-180")} /> : null}
        </div>
        <div className="mt-1.5 text-[27px] font-bold leading-none tracking-tight tabular-nums text-foreground">{value}</div>
        {foot ? <div className="mt-1 text-[11.5px] text-muted-foreground">{foot}</div> : null}
      </div>
    </Reveal>
  );
}

// Radial progress "donut" for a goal — the circle graph. The arc sweeps to pct
// on reveal; the center holds the value, with the goal + status beside it.
function GoalRing({ label, value, goal, pct, status, show, delay = 0 }: { label: string; value: string; goal: string; pct: number; status: { text: string; good: boolean }; show: boolean; delay?: number }) {
  const p = Math.min(1, Math.max(0, pct));
  const R = 42;
  const C = 2 * Math.PI * R;
  const dash = show ? C * p : 0;
  return (
    <div className="flex items-center gap-4 rounded-lg border border-border/60 bg-panel p-3.5">
      <div className="relative h-[100px] w-[100px] flex-none">
        <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
          <circle cx="50" cy="50" r={R} fill="none" stroke="hsl(var(--secondary))" strokeWidth="6.5" />
          <circle
            cx="50"
            cy="50"
            r={R}
            fill="none"
            stroke="hsl(var(--accent))"
            strokeWidth="6.5"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${C}`}
            style={{ transition: "stroke-dasharray 1.1s cubic-bezier(.2,.8,.2,1)", transitionDelay: `${delay}ms` }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-[18px] font-bold leading-none tabular-nums text-foreground">{value}</span>
          <span className="mt-1 text-[10px] tabular-nums text-muted-foreground">{Math.round(Math.max(0, pct) * 100)}%</span>
        </div>
      </div>
      <div className="min-w-0 flex-1">
        <div className="text-[12px] font-medium text-foreground">{label}</div>
        <div className="mt-0.5 text-[11px] text-muted-foreground">{goal}</div>
        <span className={cn("mt-2 inline-block rounded-full px-1.5 py-0.5 text-[10px] font-semibold", status.good ? "bg-accent-soft text-accent-foreground" : "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300")}>{status.text}</span>
      </div>
    </div>
  );
}

// Series palette for multi-category graphs: the Warm Taupe accent + the olive →
// sage "Garden" tones. One earthy family so bars/slices read as colorful but
// cohesive (not a rainbow, not all-taupe).
const SERIES = [
  "34 27% 65%", // taupe (accent)
  "84 16% 52%", // muted sage
  "88 18% 40%", // deep olive
  "79 24% 72%", // sage mist
  "30 20% 48%", // deep taupe
  "100 22% 46%", // green-olive
  "82 10% 60%", // sage-gray
];
const series = (i: number, a = 1) => `hsl(${SERIES[i % SERIES.length]}${a === 1 ? "" : ` / ${a}`})`;

// Donut / ring composition chart — the "different visual" for the top row. Slices
// sweep in on reveal, colored from the series palette, with the total in the hub.
function Donut({ title, info, data, show }: { title: string; info?: string; data: { label: string; value: number; count?: number }[]; show: boolean }) {
  const items = data.filter((d) => d.value > 0).slice(0, 7);
  const total = items.reduce((s, d) => s + d.value, 0) || 1;
  const R = 38;
  const SW = 15;
  const C = 2 * Math.PI * R;
  let acc = 0;
  const segs = items.map((d, i) => {
    const frac = d.value / total;
    const seg = { color: series(i), before: acc, frac, label: d.label, value: d.value };
    acc += frac;
    return seg;
  });
  return (
    <div className="flex h-full min-h-[240px] flex-col rounded-xl border border-border/70 bg-secondary/40 p-4">
      <div className="mb-3 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        {title}
        {info ? <InfoTip text={info} /> : null}
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-4 sm:flex-row sm:gap-5">
        <div className="relative h-[168px] w-[168px] flex-none">
          <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
            {segs.map((s, i) => (
              <circle
                key={i}
                cx="50"
                cy="50"
                r={R}
                fill="none"
                stroke={s.color}
                strokeWidth={SW}
                strokeDasharray={`${show ? s.frac * C : 0} ${C}`}
                strokeDashoffset={-s.before * C}
                style={{ transition: "stroke-dasharray .9s cubic-bezier(.2,.8,.2,1)", transitionDelay: `${i * 90}ms` }}
              />
            ))}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-[21px] font-bold leading-none tabular-nums text-foreground">{usd(total)}</span>
            <span className="mt-0.5 text-[10px] text-muted-foreground">total</span>
          </div>
        </div>
        <div className="w-full min-w-0 flex-1 space-y-2">
          {segs.map((s, i) => (
            <div key={i} className="flex items-center gap-2 text-[12px]">
              <span className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: s.color }} />
              <span className="min-w-0 flex-1 truncate text-foreground">{s.label}</span>
              <span className="flex-none font-semibold tabular-nums text-foreground">{usd(s.value)}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

// Pipeline funnel — open deals by stage, Discovery → Negotiation. Centered bars
// (value per stage) narrow into a funnel silhouette; count sits on the right.
// The "is the pipeline healthy, and where does it sit" view.
function Funnel({ stages, show, onStage, activeStage }: { stages: { stage: string; count: number; value: number }[]; show: boolean; onStage?: (stage: string) => void; activeStage?: string }) {
  const maxV = Math.max(1, ...stages.map((s) => s.value));
  const totalV = stages.reduce((s, x) => s + x.value, 0);
  const totalC = stages.reduce((s, x) => s + x.count, 0);
  return (
    <div className="flex h-full min-h-[240px] flex-col rounded-xl border border-border/70 bg-secondary/40 p-4">
      <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
        Pipeline funnel
        <InfoTip text="Your open pipeline by stage, Discovery through Negotiation. Each centered bar is the value of deals sitting in that stage, and the number on the right is how many deals. Tap a stage to pull up the deals in it." />
      </div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className="text-[26px] font-bold leading-none tabular-nums text-foreground">{usd(totalV)}</span>
        <span className="text-[11px] text-muted-foreground">{totalC} open deal{totalC === 1 ? "" : "s"} in play</span>
      </div>
      <div className="mt-4 flex flex-1 flex-col justify-center gap-1.5">
        {stages.map((s, i) => {
          const w = (s.value / maxV) * 100;
          const clickable = !!onStage && s.count > 0;
          const on = activeStage === s.stage;
          const row = (
            <>
              <span className="flex w-[104px] flex-none items-center gap-1.5 text-[11px] text-foreground">
                <span className="h-2 w-2 flex-none rounded-full" style={{ background: stageHsl(s.stage) }} />
                <span className="truncate">{s.stage}</span>
              </span>
              <div className="flex flex-1 justify-center">
                <div
                  className="relative flex h-8 items-center justify-center overflow-hidden rounded-md"
                  style={{
                    width: show ? `${Math.max(s.value > 0 ? 10 : 3, w)}%` : "0%",
                    background: `linear-gradient(90deg, ${stageHsl(s.stage, 0.92)}, ${stageHsl(s.stage, 0.58)})`,
                    transition: "width .8s cubic-bezier(.2,.85,.25,1)",
                    transitionDelay: `${i * 80}ms`,
                  }}
                >
                  {s.value > 0 ? <span className="px-1 text-[11px] font-semibold tabular-nums text-[hsl(96_30%_14%)]">{usd(s.value)}</span> : null}
                </div>
              </div>
              <span className="flex w-10 flex-none items-center justify-end gap-0.5 text-right text-[11px] tabular-nums text-muted-foreground">
                {s.count}
                {clickable ? <ChevronDown className={cn("h-3 w-3 text-muted-foreground/60 transition-transform", on && "rotate-180")} /> : null}
              </span>
            </>
          );
          const title = `${s.stage}: ${usd(s.value)} · ${s.count} deal${s.count === 1 ? "" : "s"}`;
          return clickable ? (
            <button
              key={s.stage}
              type="button"
              onClick={() => onStage!(s.stage)}
              aria-expanded={on}
              title={title}
              className={cn("-mx-1.5 flex items-center gap-2.5 rounded-lg px-1.5 py-1 text-left transition-colors hover:bg-panel/70", on && "bg-panel/80")}
            >
              {row}
            </button>
          ) : (
            <div key={s.stage} className="flex items-center gap-2.5 px-1.5 py-1" title={title}>
              {row}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// Inline editor for the three year goals (leadership only). Saves to sales_goals.
function GoalEditor({ goals, onSaved, onCancel }: { goals: SalesGoals; onSaved: (g: SalesGoals) => void; onCancel: () => void }) {
  const [rev, setRev] = useState(String(goals.revenueTarget));
  const [nr, setNr] = useState(String(goals.newRetainerGoal));
  const ret = goals.retentionGoal; // preserved as-is (retention is an account-management goal, edited elsewhere later)
  const [busy, setBusy] = useState(false);
  const num = (s: string) => Number(s.replace(/[^0-9.]/g, ""));
  async function save() {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch("/api/my/sales-goals", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ revenueTarget: num(rev) || goals.revenueTarget, newRetainerGoal: num(nr), retentionGoal: ret }),
      });
      const json = (await res.json().catch(() => null)) as { ok?: boolean; error?: string; goals?: SalesGoals } | null;
      if (!res.ok || !json?.ok || !json.goals) {
        toast.error(json?.error ?? "Could not save the goals.");
        return;
      }
      toast.success("Goals updated.");
      onSaved(json.goals);
    } catch {
      toast.error("Could not reach the server.");
    } finally {
      setBusy(false);
    }
  }
  const fld = "w-full rounded-lg border border-border bg-panel px-3 py-2 text-[14px] font-semibold tabular-nums text-foreground outline-none transition-colors focus:border-foreground/50";
  const lbl = "mb-1 block text-[10.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="block">
        <span className={lbl}>New revenue goal · year</span>
        <div className="relative">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">$</span>
          <input className={`${fld} pl-6`} inputMode="numeric" value={rev} onChange={(e) => setRev(e.target.value)} />
        </div>
      </label>
      <label className="block">
        <span className={lbl}>New retainers · per yr</span>
        <input className={fld} inputMode="numeric" value={nr} onChange={(e) => setNr(e.target.value)} />
      </label>
      <div className="flex items-center gap-2 sm:col-span-2">
        <button type="button" onClick={save} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3.5 py-2 text-[12.5px] font-semibold text-background transition-opacity disabled:opacity-60">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Save goals
        </button>
        <button type="button" onClick={onCancel} className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[12.5px] font-medium text-foreground transition-colors hover:bg-secondary">
          <X className="h-3.5 w-3.5" /> Cancel
        </button>
        <span className="text-[11px] text-muted-foreground">Monthly targets auto-split from these.</span>
      </div>
    </div>
  );
}

// The toggleable sections (Goals & pace is always on). Order = display order.
const MODULES: { key: string; label: string }[] = [
  { key: "kpis", label: "Headline KPIs" },
  { key: "insights", label: "Next move & alerts" },
  { key: "charts", label: "Charts · cumulative won & value by stage" },
  { key: "revenue", label: "Revenue · recurring vs new" },
  { key: "forecast", label: "Forecast & momentum" },
  { key: "pipeline", label: "Pipeline by stage & leaderboard" },
  // "action" (closing/needs-attention lists) removed — those deals now drill
  // in from the insight tiles up top. Keep the key out of the module list.
  { key: "breakdowns", label: "Verticals · deal mix · leads" },
  { key: "services", label: "Service types" },
];

export function SalesPipelineCard({ data: bundle, goals, canEditGoals = false, viewerName = "", nowParts }: { data: SalesPipeline; goals?: SalesGoals; canEditGoals?: boolean; viewerName?: string; nowParts: NowParts }) {
  const show = useMounted();
  // Eastern "now" from the server (identical reads on server + client → no #425).
  const now = dateFromParts(nowParts);
  // Person filter — scope the whole card to one BD/AM (split credit on combined
  // deals), or "Everyone" for the full team. Defaults to the viewer.
  const people = (bundle.people ?? []).filter((p) => p && !EXCLUDE_PEOPLE.has(p) && p !== "Unassigned");
  const [person, setPerson] = useState<string>(() => (viewerName && people.includes(viewerName) ? viewerName : ALL));
  const data = person === ALL ? bundle : (bundle.byPerson?.[person] ?? bundle);
  const { open, won, monthly } = data;
  // Leaderboard + by-owner stay team-wide (a comparison), with the person lit up.
  const leaders = bundle.leaders;
  const teamByOwner = bundle.byOwner;
  const [G, setG] = useState<SalesGoals>(goals ?? DEFAULT_GOALS);
  const [goalView, setGoalView] = useState<"year" | "month">("year");
  // Month stepper offset for the Goals & pace "month" view (0 = current month,
  // −1 = last month, …) so you can look back at a past month's numbers.
  const [monthOffset, setMonthOffset] = useState(0);
  const [leadMode, setLeadMode] = useState<"week" | "month">("week");
  // Which stat tile / KPI / funnel stage is drilled open (pulls up the deals
  // behind it inline). Keys: "closing" | "overdue" | "open" | "weighted" |
  // "wonMonth" | `stage:<Stage>`.
  const [drill, setDrill] = useState<string | null>(null);
  // The deal opened in the in-app drawer (edit inline → writes to Monday).
  const [openDeal, setOpenDeal] = useState<{ id: string; name: string } | null>(null);
  // Full deal lists for the drill-downs, scoped to the selected person. These
  // carry real (unsplit) Monday values — a drill shows the actual deals.
  const allOpen = (bundle.allOpen ?? []).filter((d) => person === ALL || d.owners.includes(person));
  const wonMonth = (bundle.wonThisMonth ?? []).filter((d) => person === ALL || d.owners.includes(person));
  // Resolve the person-scoped closing/overdue rows (which carry split values)
  // back to their full-value deal objects for a consistent drill list.
  const openById = new Map(allOpen.map((d) => [d.id, d]));
  const resolve = (list: OpenDeal[]) => list.map((d) => openById.get(d.id) ?? d);
  const openDrawer = (d: OpenDeal) => setOpenDeal({ id: d.id, name: d.name });
  const toggleDrill = (k: string) => setDrill((cur) => (cur === k ? null : k));
  const [editing, setEditing] = useState(false);
  // Per-device "show what I want" — a set of hidden module keys, remembered in
  // localStorage. Applied after mount so SSR and the first paint are complete.
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [customizeOpen, setCustomizeOpen] = useState(false);
  // Mobile: the secondary actions (Customize + the cross-links) collapse behind
  // a single "More" button so the header isn't a wall of pills on a phone.
  const [moreOpen, setMoreOpen] = useState(false);
  useEffect(() => {
    try {
      const raw = localStorage.getItem("sg-sales-hidden");
      if (raw) setHidden(new Set(JSON.parse(raw) as string[]));
    } catch {
      /* no stored prefs */
    }
  }, []);
  const vis = (k: string) => !hidden.has(k);
  const toggleModule = (k: string) =>
    setHidden((cur) => {
      const next = new Set(cur);
      if (next.has(k)) next.delete(k);
      else next.add(k);
      try {
        localStorage.setItem("sg-sales-hidden", JSON.stringify([...next]));
      } catch {
        /* ignore */
      }
      return next;
    });

  // 2026 SALES goals (leader-editable, stored in sales_goals): new revenue and
  // new retainer clients. Retention is an account-management goal, not a sales
  // one, so it's not shown here (the retained count still feeds other tiles).
  const newGoal = G.newRetainerGoal;
  const nc = won.newClientsYtd;
  const retained = data.retainer.count;
  // The SALES goal is net-new business sold (new-client retainer value + one-off
  // projects) — NOT the all-in $2M revenue, which includes the existing retainer
  // base + renewals (that's a company KPI, shown in the all-in pace tile).
  const revGoal = G.newRetainerGoal * SALES_TARGETS.newRetainerAvgMonthly * 12 + SALES_TARGETS.oneTimeAnnual;
  // Pacing vs the calendar: how far through the year, and whether each goal is
  // keeping up. Revenue tracks NEW business won (not the all-in base).
  const yf = data.health.yearFraction;
  const newRev = won.newValue;
  const revPctRaw = revGoal > 0 ? newRev / revGoal : 0;
  const revStatus = { text: newRev >= revGoal ? (newRev >= revGoal * 1.1 ? "Ahead" : "On track") : newRev >= revGoal * yf ? "On track" : `${usd(Math.max(0, revGoal - newRev))} to go`, good: newRev >= revGoal * yf };
  const ncExpected = newGoal * yf;
  const ncStatus = { text: nc >= newGoal ? "Goal hit" : nc >= ncExpected ? "On track" : `${Math.max(1, Math.ceil(ncExpected - nc))} behind pace`, good: nc >= ncExpected };

  // Forward-looking "will we hit the number" math, against the new-revenue goal.
  const remaining = Math.max(0, revGoal - newRev); // left to close
  const coverageX = remaining > 0 ? open.value / remaining : open.value > 0 ? 99 : 0; // gross pipeline ÷ gap
  const coverageWtd = remaining > 0 ? open.weighted / remaining : open.weighted > 0 ? 99 : 0;
  const projected = newRev + open.weighted; // won + what the open pipeline is likely to add
  const projectedPct = revGoal > 0 ? projected / revGoal : 0;
  const gapAfter = Math.max(0, revGoal - projected); // still short after weighted pipeline lands
  const covTone = coverageX >= 3 ? "good" : coverageX >= 1.5 ? "mid" : "low";

  const maxStageVal = Math.max(1, ...open.byStage.map((s) => s.value));
  const leaderMax = Math.max(1, ...leaders.map((l) => l.value));
  const maxSvc = Math.max(1, ...data.serviceTypes.map((s) => s.value));
  const mixTotal = data.mix.oneOff + data.mix.recurring || 1;
  const recPct = (data.mix.recurring / mixTotal) * 100;
  const leadSeries = leadMode === "week" ? data.newLeads : data.newLeadsMonthly;
  const maxLeads = Math.max(1, ...leadSeries.map((w) => w.count));
  const leadsLatest = leadSeries[leadSeries.length - 1]?.count ?? 0;
  const closingVal = data.closingThisWeek.reduce((s, d) => s + d.value, 0);
  const mom = won.momPct;

  return (
    <section className="sales-type panel relative mb-6 p-5 md:mb-8 md:p-6">
      {/* top accent sheen */}
      <span className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/50 to-transparent" />

      {/* Header */}
      <Reveal show={show}>
        <div className="mb-4 flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-accent-2/20 to-accent/20 text-accent-foreground">
              <TrendingUp className="h-4 w-4" />
            </span>
            <div>
              <div className="text-[15px] font-semibold tracking-tight text-foreground">Sales pipeline</div>
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-70" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                </span>
                {person === ALL ? "Full team" : person} · live from the Deals board
              </div>
            </div>
          </div>
          <div className="flex w-full items-center gap-2 sm:w-auto sm:flex-wrap sm:justify-end">
            {people.length > 0 ? (
              <label className="relative inline-flex min-w-0 flex-1 items-center sm:flex-none">
                <Users className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted-foreground" />
                <select
                  value={person}
                  onChange={(e) => setPerson(e.target.value)}
                  aria-label="Filter the pipeline by person"
                  className="w-full appearance-none rounded-lg border border-border bg-panel py-2 pl-8 pr-7 text-[12.5px] font-medium text-foreground shadow-panel transition hover:bg-secondary focus:border-foreground/40 focus:outline-none sm:w-auto sm:py-1.5 sm:text-[12px]"
                >
                  <option value={ALL}>Everyone</option>
                  {people.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
                <svg className="pointer-events-none absolute right-2 h-3 w-3 text-muted-foreground" viewBox="0 0 12 12" fill="none" aria-hidden="true">
                  <path d="M3 4.5 6 7.5 9 4.5" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </label>
            ) : null}

            {/* Desktop: the actions laid out inline (there's room). */}
            <button
              type="button"
              onClick={() => setCustomizeOpen((o) => !o)}
              aria-expanded={customizeOpen}
              className={cn(
                "hidden items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[12px] font-medium shadow-panel transition sm:inline-flex",
                customizeOpen ? "border-foreground/40 bg-secondary text-foreground" : "border-border bg-panel text-foreground hover:bg-secondary"
              )}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" /> Customize
            </button>
            <Link href="/my/contacts" className="hidden items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-panel transition hover:bg-secondary sm:inline-flex">
              <Contact className="h-3.5 w-3.5" /> Contacts
            </Link>
            <Link href="/my/prospects" className="hidden items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-panel transition hover:bg-secondary sm:inline-flex">
              <UserSearch className="h-3.5 w-3.5" /> Prospects
            </Link>
            <Link href="/my/proposals" className="hidden items-center gap-1.5 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-panel transition hover:bg-secondary sm:inline-flex">
              <FileText className="h-3.5 w-3.5" /> Proposals
            </Link>
            <Link href="/my/pipeline" className="hidden items-center gap-1.5 rounded-lg bg-foreground px-2.5 py-1.5 text-[12px] font-medium text-background transition hover:opacity-90 sm:inline-flex">
              <KanbanSquare className="h-3.5 w-3.5" /> Pipeline board
            </Link>

            {/* Phone: one tidy "More" button opens the rest in a popover. */}
            <div className="relative flex-none sm:hidden">
              <button
                type="button"
                onClick={() => setMoreOpen((o) => !o)}
                aria-expanded={moreOpen}
                aria-label="More sales actions"
                className={cn(
                  "inline-flex h-9 w-9 items-center justify-center rounded-lg border shadow-panel transition",
                  moreOpen ? "border-foreground/40 bg-secondary text-foreground" : "border-border bg-panel text-foreground hover:bg-secondary"
                )}
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              {moreOpen ? (
                <>
                  <button type="button" aria-hidden tabIndex={-1} onClick={() => setMoreOpen(false)} className="fixed inset-0 z-40 cursor-default" />
                  <div className="absolute right-0 top-[calc(100%+6px)] z-50 w-56 origin-top-right overflow-hidden rounded-xl border border-border bg-panel shadow-panel-hover animate-in fade-in-0 zoom-in-95 slide-in-from-top-1 duration-150">
                    <Link href="/my/pipeline" onClick={() => setMoreOpen(false)} className="flex items-center gap-2.5 px-4 py-3 text-[13.5px] font-medium text-foreground transition-colors active:bg-secondary">
                      <KanbanSquare className="h-4 w-4 flex-none text-accent-foreground" /> Pipeline board
                    </Link>
                    <Link href="/my/contacts" onClick={() => setMoreOpen(false)} className="flex items-center gap-2.5 border-t border-border/60 px-4 py-3 text-[13.5px] font-medium text-foreground transition-colors active:bg-secondary">
                      <Contact className="h-4 w-4 flex-none text-muted-foreground" /> Contacts
                    </Link>
                    <Link href="/my/prospects" onClick={() => setMoreOpen(false)} className="flex items-center gap-2.5 border-t border-border/60 px-4 py-3 text-[13.5px] font-medium text-foreground transition-colors active:bg-secondary">
                      <UserSearch className="h-4 w-4 flex-none text-muted-foreground" /> Prospects
                    </Link>
                    <Link href="/my/proposals" onClick={() => setMoreOpen(false)} className="flex items-center gap-2.5 border-t border-border/60 px-4 py-3 text-[13.5px] font-medium text-foreground transition-colors active:bg-secondary">
                      <FileText className="h-4 w-4 flex-none text-muted-foreground" /> Proposals
                    </Link>
                    <button type="button" onClick={() => { setMoreOpen(false); setCustomizeOpen((o) => !o); }} className="flex w-full items-center gap-2.5 border-t border-border/60 px-4 py-3 text-left text-[13.5px] font-medium text-foreground transition-colors active:bg-secondary">
                      <SlidersHorizontal className="h-4 w-4 flex-none text-muted-foreground" /> Customize view
                    </button>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      </Reveal>

      {/* Customize — show only the sections you want (saved on this device). */}
      {customizeOpen ? (
        <div className="mb-4 rounded-xl border border-border/70 bg-secondary/40 p-4">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Show on this board</span>
            <button
              type="button"
              onClick={() => {
                setHidden(new Set());
                try {
                  localStorage.removeItem("sg-sales-hidden");
                } catch {
                  /* ignore */
                }
              }}
              className="text-[11px] text-muted-foreground transition-colors hover:text-foreground"
            >
              Reset to all
            </button>
          </div>
          <div className="grid gap-x-5 gap-y-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {MODULES.map((m) => (
              <label key={m.key} className="flex cursor-pointer items-center gap-2 text-[12.5px] text-foreground">
                <input type="checkbox" checked={vis(m.key)} onChange={() => toggleModule(m.key)} className="h-3.5 w-3.5 flex-none rounded border-border accent-accent" />
                {m.label}
              </label>
            ))}
          </div>
          <p className="mt-2.5 text-[11px] text-muted-foreground">Your view, saved on this device. Goals &amp; pace always stays.</p>
        </div>
      ) : null}

      {/* Goals & pace — the hero. Year ⇄ Month toggle; leader-editable targets. */}
      <Reveal show={show} delay={60}>
        <div className="mb-4 rounded-xl border border-border/70 bg-secondary/30 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              Goals &amp; pace
              <InfoTip text="Progress toward your targets, pegged to how far through the period you are. Green = at or ahead of the pace you'd need to hit the goal on time; amber = behind that pace. Switch between the full-year goals and this month's." />
            </div>
            <div className="flex items-center gap-2">
              <div role="tablist" aria-label="Goal period" className="inline-flex rounded-lg border border-border bg-panel p-0.5">
                {(["year", "month"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="tab"
                    aria-selected={goalView === m}
                    onClick={() => { setGoalView(m); if (m === "month") setMonthOffset(0); }}
                    className={cn("rounded-md px-2.5 py-1 text-[11px] font-semibold transition-colors", goalView === m ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}
                  >
                    {m === "year" ? "Year" : "This month"}
                  </button>
                ))}
              </div>
              {canEditGoals ? (
                <button
                  type="button"
                  onClick={() => setEditing((e) => !e)}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  <Pencil className="h-3 w-3" /> Edit
                </button>
              ) : null}
            </div>
          </div>

          {editing ? (
            <GoalEditor goals={G} onSaved={(g) => { setG(g); setEditing(false); }} onCancel={() => setEditing(false)} />
          ) : goalView === "year" ? (
            <>
              <div className="mb-2 text-right text-[11px] text-muted-foreground">{Math.round(yf * 100)}% through 2026</div>
              <div className="grid gap-3 sm:grid-cols-2">
                <GoalRing show={show} label="New business won" value={usd(newRev)} goal={`of ${usd(revGoal)}`} pct={revPctRaw} status={revStatus} />
                <GoalRing show={show} label="New retainers sold" value={String(nc)} goal={`of ${newGoal}`} pct={nc / newGoal} status={ncStatus} />
              </div>
            </>
          ) : (
            (() => {
              // The elapsed months of the year (Jan → current), newest = current.
              const mon = monthly;
              const baseIdx = (() => { const i = mon.findIndex((m) => m.current); return i < 0 ? mon.length - 1 : i; })();
              const idx = Math.max(0, Math.min(mon.length - 1, baseIdx + monthOffset));
              const sel = mon[idx];
              const isCur = idx === baseIdx;
              const selValue = sel?.value ?? 0;
              const selCount = sel?.count ?? 0;
              const y = sel ? Number(sel.key.slice(0, 4)) : now.getFullYear();
              const moNum = sel ? Number(sel.key.slice(5, 7)) - 1 : now.getMonth();
              const monthName = new Date(y, moNum, 1).toLocaleDateString("en-US", { month: "long" });
              const dim = new Date(y, moNum + 1, 0).getDate();
              const monthFrac = isCur ? Math.min(1, now.getDate() / dim) : 1;
              const revMonthTarget = revGoal / 12;
              const ncMonthTarget = newGoal / 12;
              const revMonthStatus = {
                text: selValue >= revMonthTarget ? "Goal hit" : selValue >= revMonthTarget * monthFrac ? "On track" : `${usd(Math.max(0, revMonthTarget - selValue))} to go`,
                good: selValue >= revMonthTarget * monthFrac,
              };
              // MoM vs the prior month in the series. Hidden when nothing closed
              // (a "−100% vs last" on an empty month is noise, not signal).
              const prev = mon[idx - 1];
              const momPct = prev && prev.value > 0 ? Math.round(((selValue - prev.value) / prev.value) * 100) : null;
              const momHidden = momPct === null || selCount === 0;
              const canPrev = idx > 0;
              const canNext = idx < baseIdx;
              return (
                <>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <div className="inline-flex items-center rounded-lg border border-border bg-panel p-0.5">
                      <button
                        type="button"
                        onClick={() => setMonthOffset((o) => o - 1)}
                        disabled={!canPrev}
                        aria-label="Previous month"
                        className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
                      >
                        <ChevronLeft className="h-3.5 w-3.5" />
                      </button>
                      <span className="min-w-[78px] px-1 text-center text-[11.5px] font-semibold text-foreground">{monthName}</span>
                      <button
                        type="button"
                        onClick={() => setMonthOffset((o) => o + 1)}
                        disabled={!canNext}
                        aria-label="Next month"
                        className="flex h-6 w-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:opacity-30 disabled:hover:bg-transparent"
                      >
                        <ChevronRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <span className="text-[11px] text-muted-foreground">{isCur ? `${Math.round(monthFrac * 100)}% through the month` : "full month"}</span>
                  </div>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <GoalRing show={show} label="Revenue won · month" value={usd(selValue)} goal={`of ${usd(revMonthTarget)}`} pct={selValue / revMonthTarget} status={revMonthStatus} />
                    <GoalRing show={show} label="Deals won · month" value={String(selCount)} goal={momHidden ? monthName : `${momPct! >= 0 ? "+" : ""}${momPct}% vs prior`} pct={momHidden ? 0.5 : Math.min(1, Math.max(0.05, 0.5 + momPct! / 100))} status={{ text: momHidden || momPct! >= 0 ? "Up" : "Down", good: momHidden || momPct! >= 0 }} />
                    <GoalRing show={show} label="New retainers · month" value={ncMonthTarget >= 1 ? `${ncMonthTarget.toFixed(0)}` : ncMonthTarget.toFixed(1)} goal="target / mo" pct={Math.min(1, ncMonthTarget)} status={{ text: `${newGoal}/yr`, good: true }} />
                  </div>
                  <div className="mt-2.5 text-[11px] text-muted-foreground">Monthly targets auto-split from the year goal. <span className="text-foreground/80">Edit</span> to change the year total.</div>
                </>
              );
            })()
          )}
        </div>
      </Reveal>

      {/* Goal vs actual — monthly closed revenue vs target (like the Monday widget). Always on. */}
      <Reveal show={show} delay={70}>
        <div className="mb-4">
          <MonthlyGoalChart
            rows={monthly.map((m) => ({ key: m.key, label: m.label, current: m.current, total: m.value, oneTime: m.oneTime, retainer: m.retainer, newBusiness: m.newBusiness }))}
            show={show}
            year={now.getFullYear()}
          />
        </div>
      </Reveal>

      {/* Pace to goal — the forward "will we hit the number" story. Always on. */}
      <Reveal show={show} delay={90}>
        <div className="mb-4 rounded-xl border border-border/70 bg-secondary/30 p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              <Flag className="h-3.5 w-3.5" /> Pace to the {usd(revGoal)} new-revenue goal
              <InfoTip text="The forward look: what you've won, what the open pipeline is likely to add at weighted value, and the gap still uncovered. Coverage = open pipeline ÷ that gap; a healthy book runs 3–4×." />
            </div>
            <div className="text-[11px] text-muted-foreground">{Math.round(projectedPct * 100)}% projected · {Math.round(yf * 100)}% through 2026</div>
          </div>

          <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-secondary">
            <div className="h-full bg-accent" style={{ width: show ? `${Math.min(100, (newRev / revGoal) * 100)}%` : "0%", transition: "width .9s cubic-bezier(.2,.8,.2,1)" }} title={`Won ${usd(newRev)}`} />
            <div className="h-full" style={{ width: show ? `${Math.max(0, Math.min(100 - (newRev / revGoal) * 100, (open.weighted / revGoal) * 100))}%` : "0%", background: "hsl(var(--accent) / 0.4)", transition: "width .9s cubic-bezier(.2,.8,.2,1) .1s" }} title={`Weighted pipeline ${usd(open.weighted)}`} />
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[10.5px] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-accent" /> Won {usd(newRev)}</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full" style={{ background: "hsl(var(--accent) / 0.4)" }} /> Weighted pipeline {usd(open.weighted)}</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-secondary ring-1 ring-border" /> Gap {usd(gapAfter)}</span>
          </div>

          <div className="mt-3 grid grid-cols-3 gap-3">
            <div>
              <div className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Projected finish</div>
              <div className="mt-0.5 text-[18px] font-bold tabular-nums text-foreground">{usd(projected)}</div>
              <div className="text-[10.5px] text-muted-foreground">of {usd(revGoal)}</div>
            </div>
            <div>
              <div className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Coverage</div>
              <div className={cn("mt-0.5 text-[18px] font-bold tabular-nums", covTone === "low" ? "text-rose-500" : covTone === "mid" ? "text-amber-500" : "text-emerald-500")}>{remaining > 0 ? `${coverageX.toFixed(1)}×` : "Hit"}</div>
              <div className="text-[10.5px] text-muted-foreground">aim 3–4×</div>
            </div>
            <div>
              <div className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Gap to close</div>
              <div className="mt-0.5 text-[18px] font-bold tabular-nums text-foreground">{usd(gapAfter)}</div>
              <div className="text-[10.5px] text-muted-foreground">after weighted pipeline</div>
            </div>
          </div>

          <p className="mt-3 border-t border-border/60 pt-2.5 text-[11.5px] leading-relaxed text-muted-foreground">
            {remaining === 0 ? (
              <>New-revenue goal reached — <span className="font-semibold text-foreground">{usd(newRev)}</span> of {usd(revGoal)}. Keep the pipeline full to finish strong.</>
            ) : (
              <>
                Even if every open deal lands at its weighted value, you&rsquo;d reach about <span className="font-semibold text-foreground">{usd(projected)}</span> — {gapAfter > 0 ? <>still <span className="font-semibold text-foreground">{usd(gapAfter)}</span> short.</> : <>enough to clear the goal.</>}{" "}
                {coverageX < 3 ? <>Coverage is <span className="font-semibold text-foreground">{coverageX.toFixed(1)}×</span> (healthy is 3–4×), so the team needs more new pipeline.</> : <>Coverage is healthy at <span className="font-semibold text-foreground">{coverageX.toFixed(1)}×</span>.</>}
              </>
            )}
          </p>
        </div>
      </Reveal>

      {vis("kpis") && (
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi
          show={show}
          delay={120}
          glow
          onClick={() => toggleDrill("wonMonth")}
          active={drill === "wonMonth"}
          icon={<DollarSign className="h-3.5 w-3.5" />}
          label="Won this month"
          value={<Count value={won.monthValue} format={usd} />}
          foot={
            // Nothing won yet this month → show the calm deal count, not a red
            // "−100% vs last month" (noise beside the $0; unfair early-month compare).
            mom === null || won.monthValue === 0 ? (
              <span>{won.monthCount} deals</span>
            ) : (
              <span className={mom >= 0 ? "inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400" : "inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400"}>
                {mom >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}
                {mom >= 0 ? "+" : ""}
                {mom}% vs last month
              </span>
            )
          }
        />
        <Kpi show={show} delay={160} onClick={() => toggleDrill("open")} active={drill === "open"} icon={<Gauge className="h-3.5 w-3.5" />} label="Open pipeline" value={<Count value={open.value} format={usd} />} foot={<span>{open.count} deals · weighted {usd(open.weighted)}</span>} info="The full face value of every open deal added up — what you'd land if all of them closed." />
        <Kpi show={show} delay={200} onClick={() => toggleDrill("weighted")} active={drill === "weighted"} icon={<Target className="h-3.5 w-3.5" />} label="Weighted forecast" value={<Count value={open.weighted} format={usd} />} foot={<span>by stage probability</span>} info="The pipeline discounted by how likely each deal is to close: every deal's value × its Close Probability. Deals with no probability set use a stage default (Discovery 20% · Capabilities 40% · Proposal 60% · Negotiation 80%) so they still count. A realistic 'what's really coming' number." />
        <Kpi
          show={show}
          delay={240}
          icon={<Layers className="h-3.5 w-3.5" />}
          label="Pipeline coverage"
          value={remaining > 0 ? <span>{coverageX.toFixed(1)}×</span> : <span>Hit</span>}
          foot={
            remaining > 0 ? (
              <span className={covTone === "low" ? "text-rose-600 dark:text-rose-400" : covTone === "mid" ? "text-amber-600 dark:text-amber-400" : "text-emerald-600 dark:text-emerald-400"}>
                {covTone === "good" ? "Healthy" : covTone === "mid" ? "Thin" : "Low"} · aim 3×+
              </span>
            ) : (
              <span>goal reached</span>
            )
          }
          info={`Open pipeline (${usd(open.value)}) ÷ what's left to hit the new-revenue goal (${usd(remaining)}). A healthy book carries 3–4× the remaining gap so enough deals close. Weighted coverage is ${coverageWtd.toFixed(1)}×.`}
        />
      </div>
      )}

      {vis("kpis") && (drill === "open" || drill === "weighted" || drill === "wonMonth") ? (
        <DrillPanel
          title={drill === "open" ? "Open pipeline" : drill === "weighted" ? "Weighted forecast · likeliest first" : "Won this month"}
          icon={
            drill === "open" ? <Gauge className="h-3.5 w-3.5" /> : drill === "weighted" ? <Target className="h-3.5 w-3.5" /> : <DollarSign className="h-3.5 w-3.5 text-accent-foreground" />
          }
          deals={
            drill === "open"
              ? [...allOpen].sort((a, b) => b.value - a.value)
              : drill === "weighted"
                ? [...allOpen].sort((a, b) => b.weighted - a.weighted)
                : wonMonth
          }
          onOpen={openDrawer}
          onClose={() => setDrill(null)}
          person={person}
        />
      ) : null}

      {vis("insights") && (
      <>
      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        {open.nextBest ? (
          <Reveal show={show} delay={280}>
            <button type="button" onClick={() => openDrawer(open.nextBest!)} className="group relative flex h-full w-full flex-col justify-between overflow-hidden rounded-xl border border-accent/30 bg-gradient-to-br from-accent-soft/60 to-accent-soft/15 p-3.5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:shadow-panel-hover">
              <span className="pointer-events-none absolute -right-6 -top-8 h-24 w-24 rounded-full bg-accent/15 blur-2xl transition-opacity group-hover:opacity-80" />
              <div className="relative">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.1em] text-accent-foreground/80">
                  <Target className="h-3 w-3" /> Next best move
                </div>
                <div className="mt-1.5 text-[14px] font-semibold text-foreground">{open.nextBest.company}</div>
                <div className="text-[11.5px] text-muted-foreground">{open.nextBest.stage} · closes {shortDate(open.nextBest.closeDate)}</div>
              </div>
              <div className="relative mt-2 flex items-center justify-between">
                <span className="text-[20px] font-bold tabular-nums text-foreground"><Count value={open.nextBest.value} format={usd} /></span>
                <span className="inline-flex items-center gap-1 text-[12px] font-medium text-accent-foreground group-hover:underline">Open deal <ArrowRight className="h-3.5 w-3.5" /></span>
              </div>
            </button>
          </Reveal>
        ) : null}

        <Reveal show={show} delay={320} className="lg:col-span-2">
          <div className="flex h-full flex-col gap-3 lg:grid lg:grid-cols-2">
            <button
              type="button"
              onClick={() => setDrill((d) => (d === "closing" ? null : "closing"))}
              aria-expanded={drill === "closing"}
              className={cn(
                "flex items-center gap-3 rounded-xl border bg-secondary/40 p-3.5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:bg-secondary",
                drill === "closing" ? "border-accent/50 shadow-panel-hover" : "border-border/70"
              )}
            >
              <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-accent-soft text-accent-foreground"><CalendarClock className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-foreground">{data.closingThisWeek.length} deals · {usd(closingVal)}</span>
                <span className="block text-[11.5px] text-muted-foreground">closing in the next 7 days</span>
              </span>
              <ChevronDown className={cn("h-4 w-4 flex-none text-muted-foreground transition-transform", drill === "closing" && "rotate-180")} />
            </button>
            <button
              type="button"
              onClick={() => setDrill((d) => (d === "overdue" ? null : "overdue"))}
              aria-expanded={drill === "overdue"}
              className={cn(
                "flex items-center gap-3 rounded-xl border bg-secondary/40 p-3.5 text-left transition-all duration-300 hover:-translate-y-0.5 hover:bg-secondary",
                drill === "overdue" ? "border-rose-400/60 shadow-panel-hover" : "border-border/70"
              )}
            >
              <span className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"><AlertTriangle className="h-4 w-4" /></span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13px] font-semibold text-foreground">{data.overdue.length} past close date</span>
                <span className="block text-[11.5px] text-muted-foreground">{data.stalled.count} stalled · {data.hot.count} hot (Tier 1)</span>
              </span>
              <ChevronDown className={cn("h-4 w-4 flex-none text-muted-foreground transition-transform", drill === "overdue" && "rotate-180")} />
            </button>
          </div>
        </Reveal>
      </div>

      {drill === "closing" || drill === "overdue" ? (
        <DrillPanel
          title={drill === "closing" ? "Closing in the next 7 days" : "Past close date"}
          icon={drill === "closing" ? <CalendarClock className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />}
          deals={resolve(drill === "closing" ? data.closingThisWeek : data.overdue)}
          onOpen={openDrawer}
          onClose={() => setDrill(null)}
          person={person}
        />
      ) : null}
      </>
      )}

      {vis("charts") && (
      <div className="mt-4 grid items-stretch gap-3 lg:grid-cols-5">
        <Reveal show={show} delay={300} className="h-full lg:col-span-2">
          <Donut
            title="Won by vertical ’26"
            info="Revenue won this year grouped by industry vertical, shown as each one's share of the total."
            data={data.wonByVertical.map((v) => ({ label: v.vertical, value: v.value }))}
            show={show}
          />
        </Reveal>
        <Reveal show={show} delay={340} className="h-full lg:col-span-3">
          <Funnel stages={open.byStage} show={show} onStage={(s) => toggleDrill(`stage:${s}`)} activeStage={drill?.startsWith("stage:") ? drill.slice(6) : undefined} />
        </Reveal>
      </div>
      )}

      {vis("charts") && drill?.startsWith("stage:") ? (
        <DrillPanel
          title={drill.slice(6)}
          icon={<span className="h-2.5 w-2.5 rounded-full" style={{ background: stageHsl(drill.slice(6)) }} />}
          deals={allOpen.filter((d) => d.stage === drill.slice(6)).sort((a, b) => b.value - a.value)}
          onOpen={openDrawer}
          onClose={() => setDrill(null)}
          person={person}
        />
      ) : null}

      {vis("revenue") && (
      <div className="mt-4">
        <Reveal show={show} delay={326}>
          <div className="mb-2 flex items-center gap-1.5 px-0.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            Revenue · recurring vs new
            <InfoTip text="Your revenue in two honest buckets: the consistent retainer base you run on (recurring), and what the team has newly sold or renewed this year (from the Deals board). Kept separate so new business never hides behind the base." />
          </div>
        </Reveal>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi
            show={show}
            delay={332}
            glow
            icon={<Repeat className="h-3.5 w-3.5" />}
            label="Retainer base · ARR"
            value={<Count value={data.retainer.arr} format={usd} />}
            foot={<span>{retained} active retainers · {usd(data.retainer.mrr)}/mo</span>}
            info="Your consistent retainer business: every active retainer client's monthly fee × 12, straight from the All Accounts board's 'Active Retainer Clients' group. This is the steady, recurring money the agency runs on — separate from any one-off project work."
          />
          <Kpi
            show={show}
            delay={360}
            icon={<Sparkles className="h-3.5 w-3.5" />}
            label="New business won ’26"
            value={<Count value={won.newValue} format={usd} />}
            foot={<span>newly sold this year</span>}
            info="Deals won in 2026 from NEW sources — network, referral, inbound, cold, in-person, social. Excludes renewals and current-retainer add-ons, so this is true new business the team brought in."
          />
          <Kpi
            show={show}
            delay={388}
            icon={<Users className="h-3.5 w-3.5" />}
            label="Existing clients won ’26"
            value={<Count value={won.returningValue} format={usd} />}
            foot={<span>renewals + add-ons</span>}
            info="Deals won in 2026 from returning clients and current-retainer add-ons — expansion of the base you already have. Real revenue, but not new logos. This is the slice that was quietly inflating the old 'won revenue' number."
          />
          <Kpi
            show={show}
            delay={416}
            icon={<Coins className="h-3.5 w-3.5" />}
            label="New retainer clients"
            value={<Count value={nc} format={(x) => String(Math.round(x))} />}
            foot={<span>of {newGoal} goal · ${(SALES_TARGETS.newRetainerAvgMonthly / 1000).toFixed(0)}k/mo avg</span>}
            info="New retainer clients closed this year (recurring-type deals from new sources). Your 2026 goal is 12 new retainers at an average of $4k/mo."
          />
        </div>
      </div>
      )}

      {vis("forecast") && (
      <div className="mt-4">
        <Reveal show={show} delay={330}>
          <div className="mb-2 px-0.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Forecast &amp; momentum</div>
        </Reveal>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Kpi
            show={show}
            delay={340}
            icon={<CalendarClock className="h-3.5 w-3.5" />}
            label="Forecast · this month"
            value={<Count value={data.health.forecastMonth} format={usd} />}
            foot={<span>{usd(data.health.forecastQuarter)} this quarter</span>}
            info="Weighted value of open deals with a close date this month — what you'd realistically land, each discounted by its probability."
          />
          <Kpi
            show={show}
            delay={370}
            icon={<TrendingUp className="h-3.5 w-3.5" />}
            label="2026 pace · all-in"
            value={<Count value={data.health.allInAnnual} format={usd} />}
            foot={<span>retainer base + projects</span>}
            info={`Your all-in annual revenue pace: the recurring retainer base (ARR) plus one-off project work annualized from 2026 bookings so far. This is the number to read against the $2M-by-2026 goal. Deals-only 2026 pace, pro-rated: ${usd(data.health.runRate2026)}.`}
          />
          <Kpi
            show={show}
            delay={400}
            icon={<Timer className="h-3.5 w-3.5" />}
            label="Sales cycle"
            value={data.health.cycleDays === null ? "—" : <Count value={data.health.cycleDays} format={(x) => `${Math.round(x)}d`} />}
            foot={<span>avg days to win ’26</span>}
            info="Average days from a deal being created to being won, this year. Lower means deals close faster."
          />
          <Kpi
            show={show}
            delay={430}
            icon={<Percent className="h-3.5 w-3.5" />}
            label="Win rate ’26"
            value={won.winRatePct === null ? "—" : <Count value={won.winRatePct} format={(x) => `${Math.round(x)}%`} />}
            foot={<span>{won.ytdCount} of {won.closedYtd} closed · losses under-logged</span>}
            info="Of the deals that closed this year (won + lost), the share that were won. It skews high because losses aren't reliably logged yet, so read it as directional — not exact."
          />
        </div>
      </div>
      )}

      {vis("pipeline") && (
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Reveal show={show} delay={420}>
          <div className="rounded-xl border border-border/70 bg-secondary/40 p-4">
            <div className="mb-3 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">Pipeline by stage</div>
            <div className="space-y-2">
              {open.byStage.map((s, i) => (
                <div key={s.stage} className="flex items-center gap-3">
                  <span className="flex w-[124px] flex-none items-center gap-1.5 text-[12px] text-foreground">
                    <span className="h-2 w-2 flex-none rounded-full" style={{ background: stageHsl(s.stage) }} />
                    <span className="truncate">{s.stage}</span>
                  </span>
                  <span className="relative h-5 flex-1 overflow-hidden rounded-md bg-secondary">
                    <Bar grown={show} pct={(s.value / maxStageVal) * 100} delay={i * 80} className="absolute inset-y-0 left-0 rounded-md" style={{ background: `linear-gradient(90deg, ${stageHsl(s.stage, 0.95)}, ${stageHsl(s.stage, 0.62)})` }} />
                    <span className="absolute inset-y-0 left-2 flex items-center text-[11px] font-semibold tabular-nums text-[hsl(96_30%_14%)]">{usd(s.value)}</span>
                  </span>
                  <span className="w-6 flex-none text-right text-[11px] tabular-nums text-muted-foreground">{s.count}</span>
                </div>
              ))}
            </div>
          </div>
        </Reveal>

        <Reveal show={show} delay={460}>
          <div className="rounded-xl border border-border/70 bg-secondary/40 p-4">
            <div className="mb-3 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              <Trophy className="h-3.5 w-3.5" /> {leaders.length > 0 ? "Won this month · leaderboard" : "Open pipeline · by owner"}
            </div>
            <div className="space-y-2">
              {(leaders.length > 0 ? leaders : teamByOwner).map((o, i) => {
                const max = leaders.length > 0 ? leaderMax : Math.max(1, ...teamByOwner.map((x) => x.value));
                const me = person !== ALL && o.owner === person;
                return (
                  <div key={o.owner} className={cn("flex items-center gap-3 rounded-md", me && "-mx-1.5 bg-accent-soft/60 px-1.5 py-0.5")}>
                    <span className="w-4 flex-none text-[11px] font-semibold tabular-nums text-muted-foreground">{i + 1}</span>
                    <span className={cn("w-[116px] flex-none truncate text-[12px]", me ? "font-semibold text-foreground" : "text-foreground")}>{o.owner}</span>
                    <span className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-secondary">
                      <Bar grown={show} pct={(o.value / max) * 100} delay={i * 80} className={i === 0 ? "absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-accent to-accent-2" : "absolute inset-y-0 left-0 rounded-full bg-foreground/30"} />
                    </span>
                    <span className="w-11 flex-none text-right text-[11px] font-semibold tabular-nums text-foreground">{usd(o.value)}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </Reveal>
      </div>
      )}

      {vis("breakdowns") && (
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Reveal show={show} delay={560}>
          <div className="rounded-xl border border-border/70 bg-secondary/40 p-4">
            <div className="mb-3 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
              Deal mix · open pipeline
              <InfoTip text="Your open pipeline split by deal type: recurring retainer opportunities vs one-off project work." />
            </div>
            <div className="flex h-3 w-full overflow-hidden rounded-full bg-secondary">
              <div className="h-full bg-gradient-to-r from-accent to-accent-2" style={{ width: show ? `${recPct}%` : "0%", transition: "width .85s cubic-bezier(.2,.85,.25,1)" }} />
              <div className="h-full" style={{ width: show ? `${100 - recPct}%` : "0%", background: series(1), transition: "width .85s cubic-bezier(.2,.85,.25,1)" }} />
            </div>
            <div className="mt-3 space-y-2">
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="inline-flex items-center gap-1.5 text-foreground"><span className="h-2 w-2 rounded-full bg-accent" />Retainer opps</span>
                <span className="tabular-nums font-semibold text-foreground">{usd(data.mix.recurring)} <span className="font-normal text-muted-foreground">· {data.mix.recurringCount}</span></span>
              </div>
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="inline-flex items-center gap-1.5 text-foreground"><span className="h-2 w-2 rounded-full" style={{ background: series(1) }} />One-off projects</span>
                <span className="tabular-nums font-semibold text-foreground">{usd(data.mix.oneOff)} <span className="font-normal text-muted-foreground">· {data.mix.oneOffCount}</span></span>
              </div>
              <div className="flex items-center justify-between border-t border-border/60 pt-2 text-[12.5px]">
                <span className="font-medium text-foreground">Total open</span>
                <span className="tabular-nums font-bold text-foreground">{usd(data.mix.total)} <span className="font-normal text-muted-foreground">· {open.count}</span></span>
              </div>
            </div>
          </div>
        </Reveal>

        <Reveal show={show} delay={600}>
          <div className="rounded-xl border border-border/70 bg-secondary/40 p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
                New leads
                <InfoTip text="New deals created over time (last 8 weeks, or last 6 months). Leads that start as Prospects aren't counted here." />
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[12px] text-muted-foreground"><span className="font-semibold tabular-nums text-foreground">{leadsLatest}</span> this {leadMode}</span>
                <div role="tablist" aria-label="Lead period" className="inline-flex rounded-lg border border-border bg-panel p-0.5">
                  {(["week", "month"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      role="tab"
                      aria-selected={leadMode === m}
                      onClick={() => setLeadMode(m)}
                      className={cn("rounded-md px-2 py-0.5 text-[10px] font-semibold capitalize transition-colors", leadMode === m ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground")}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex h-[72px] items-end gap-1.5">
              {leadSeries.map((w, i) => (
                <div key={i} className="flex h-full flex-1 flex-col items-center justify-end" title={`${leadMode === "week" ? "Week of " : ""}${w.label}: ${w.count}`}>
                  <div className="flex w-full flex-1 items-end">
                    <div
                      className={i === leadSeries.length - 1 ? "w-full rounded-t bg-gradient-to-t from-accent to-accent-2" : "w-full rounded-t bg-accent/30"}
                      style={{ height: show ? `${Math.max(4, (w.count / maxLeads) * 100)}%` : "0%", transition: "height .7s cubic-bezier(.2,.85,.25,1)", transitionDelay: `${i * 50}ms` }}
                    />
                  </div>
                  <div className="mt-1 text-[8.5px] text-muted-foreground">{leadMode === "month" ? w.label.charAt(0) : ""}</div>
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[9.5px] text-muted-foreground">
              <span>{leadSeries[0]?.label}</span>
              <span>now</span>
            </div>
          </div>
        </Reveal>
      </div>
      )}

      {vis("services") && (
      <Reveal show={show} delay={640}>
        <div className="mt-4 rounded-xl border border-border/70 bg-secondary/40 p-4">
          <div className="mb-3 flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground">
            What&rsquo;s being sold · service types
            <InfoTip text="Open pipeline by service line. Deals can include several, so a deal's value counts toward each service it carries — this shows demand, not an exact split." />
          </div>
          {data.serviceTypes.length === 0 ? (
            <p className="py-2 text-[12px] text-muted-foreground">No service types tagged on open deals yet.</p>
          ) : (
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
              {data.serviceTypes.map((s, i) => (
                <div key={s.service} className="flex items-center gap-3">
                  <span className="w-[116px] flex-none truncate text-[12px] text-foreground">{s.service}</span>
                  <span className="relative h-2.5 flex-1 overflow-hidden rounded-full bg-secondary">
                    <Bar grown={show} pct={(s.value / maxSvc) * 100} delay={i * 60} className="absolute inset-y-0 left-0 rounded-full" style={{ background: series(i) }} />
                  </span>
                  <span className="w-20 flex-none text-right text-[11px] font-semibold tabular-nums text-foreground">
                    {usd(s.value)} <span className="font-normal text-muted-foreground">· {s.count}</span>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </Reveal>
      )}

      {openDeal ? <DealDrawer dealId={openDeal.id} initialName={openDeal.name} onClose={() => setOpenDeal(null)} /> : null}
    </section>
  );
}
