"use client";

// Retention tracker — the active retainer book as a renewal/upsell pipeline for
// AM managers. Sorted by renewal urgency; inline-edit the Renewal Stage (writes
// to the All Accounts board). Money shows only for rows the viewer may see.

import { useMemo, useState } from "react";
import { toast } from "sonner";
import Link from "next/link";
import { Search, ChevronDown, ArrowUpRight, RefreshCw, AlertTriangle, Loader2 } from "lucide-react";
import { saveRenewalStage } from "@/app/(internal)/my/retention/actions";
import { RENEWAL_STAGES, type Retainer, type HealthLevel } from "@/lib/monday/retention";
import { cn } from "@/lib/utils";

export type RetainerRowView = Retainer & { clientHref: string | null; moneyVisible: boolean };

const HEALTH_DOT: Record<HealthLevel, string> = {
  green: "bg-emerald-500",
  yellow: "bg-amber-400",
  red: "bg-red-500",
  none: "bg-muted-foreground/40",
};

const STAGE_TONE: Record<string, string> = {
  "On Track": "border-border bg-secondary/60 text-muted-foreground",
  "Renewal Due Soon": "border-accent/50 bg-accent-soft text-accent-foreground",
  "In Conversation": "border-accent/50 bg-accent-soft text-accent-foreground",
  "Upsell Opportunity": "border-emerald-500/40 bg-emerald-500/10 text-emerald-700",
  "At Risk": "border-red-500/40 bg-red-500/10 text-red-600",
  Renewed: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700",
  Churned: "border-border bg-secondary/60 text-muted-foreground",
};

function usd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${Math.round(n / 1_000)}K`;
  return `$${Math.round(n)}`;
}
function fmtDate(iso: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso.length <= 10 ? `${iso}T12:00:00` : iso);
  if (isNaN(d.getTime())) return null;
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(sameYear ? {} : { year: "numeric" }) });
}
function dueText(days: number | null): string {
  if (days == null) return "No renewal date";
  if (days < 0) return `${Math.abs(days)}d overdue`;
  if (days === 0) return "Due today";
  if (days <= 60) return `in ${days}d`;
  if (days <= 400) return `in ${Math.round(days / 30)}mo`;
  return `in ${Math.round(days / 365)}y`;
}

function StageChip({ row, onChange }: { row: RetainerRowView; onChange: (stage: string) => void }) {
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const label = row.stage || "Set stage";
  const tone = STAGE_TONE[row.stage] ?? "border-dashed border-border bg-panel text-muted-foreground";
  async function pick(stage: string) {
    setOpen(false);
    if (stage === row.stage) return;
    setSaving(true);
    const prev = row.stage;
    onChange(stage); // optimistic
    const r = await saveRenewalStage(row.id, stage);
    setSaving(false);
    if (!r.ok) {
      onChange(prev);
      toast.error(r.error);
    } else {
      toast.success("Stage saved");
    }
  }
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn("inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold transition-colors", tone)}
      >
        {saving ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
        {label}
        <ChevronDown className="h-3 w-3 opacity-60" />
      </button>
      {open ? (
        <>
          <button type="button" aria-label="Close" className="fixed inset-0 z-10 cursor-default" onClick={() => setOpen(false)} />
          <div className="absolute right-0 z-20 mt-1 w-44 rounded-lg border border-border bg-panel p-1 shadow-xl">
            {RENEWAL_STAGES.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => pick(s)}
                className={cn("block w-full rounded-md px-2.5 py-1.5 text-left text-[12.5px] transition-colors hover:bg-secondary", s === row.stage ? "font-semibold text-foreground" : "text-muted-foreground")}
              >
                {s}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

const WINDOWS = [
  { key: "all", label: "All" },
  { key: "risk", label: "At risk" },
  { key: "soon", label: "Renewing ≤90d" },
  { key: "overdue", label: "Overdue" },
  { key: "auto", label: "Auto-renew" },
] as const;

export function RetentionTracker({ rows: initial, ams }: { rows: RetainerRowView[]; ams: string[] }) {
  const [rows, setRows] = useState(initial);
  const [q, setQ] = useState("");
  const [am, setAm] = useState<string | null>(null);
  const [stage, setStage] = useState<string | null>(null);
  const [win, setWin] = useState<string>("all");

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (am && !r.amAll.includes(am)) return false;
      if (stage && r.stage !== stage) return false;
      if (win === "risk" && !r.atRisk) return false;
      if (win === "soon" && r.window !== "soon") return false;
      if (win === "overdue" && r.window !== "overdue") return false;
      if (win === "auto" && r.autoRenew !== true) return false;
      if (needle && !`${r.name} ${r.am} ${r.vertical}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [rows, q, am, stage, win]);

  const mrr = visible.reduce((s, r) => s + (r.moneyVisible ? r.monthlySpend : 0), 0);
  const anyMoney = visible.some((r) => r.moneyVisible);
  const renewingSoon = visible.filter((r) => r.window === "soon" || r.window === "overdue").length;
  const atRisk = visible.filter((r) => r.atRisk).length;

  const setStageFor = (id: string, s: string) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, stage: s } : r)));

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <Stat label="Retainers" value={String(visible.length)} />
        <Stat label="Renewing soon" value={String(renewingSoon)} tone={renewingSoon ? "amber" : undefined} />
        <Stat label="At risk" value={String(atRisk)} tone={atRisk ? "red" : undefined} />
        {anyMoney ? <Stat label="MRR (visible)" value={usd(mrr)} /> : <Stat label="MRR" value="—" hint="hidden" />}
      </div>

      {/* Filters */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[170px] max-w-xs flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search retainers…" className="w-full rounded-lg border border-border bg-panel py-1.5 pl-8 pr-3 text-[13px] text-foreground outline-none transition-colors focus:border-foreground/35" />
          </div>
          <select value={am ?? ""} onChange={(e) => setAm(e.target.value || null)} className="rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12.5px] text-foreground outline-none" aria-label="Account manager">
            <option value="">All AMs</option>
            {ams.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
          <select value={stage ?? ""} onChange={(e) => setStage(e.target.value || null)} className="rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12.5px] text-foreground outline-none" aria-label="Renewal stage">
            <option value="">All stages</option>
            {RENEWAL_STAGES.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {WINDOWS.map((w) => (
            <button key={w.key} type="button" onClick={() => setWin(w.key)} className={cn("rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors", win === w.key ? "border-accent/50 bg-accent-soft text-accent-foreground" : "border-border bg-panel text-muted-foreground hover:text-foreground")}>
              {w.label}
            </button>
          ))}
        </div>
      </div>

      {/* Rows */}
      {visible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border py-10 text-center text-[13px] text-muted-foreground">No retainers match.</div>
      ) : (
        <div className="space-y-2">
          {visible.map((r) => (
            <div key={r.id} className={cn("rounded-xl border bg-panel p-3", r.atRisk ? "border-red-500/35" : "border-border")}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={cn("h-2 w-2 flex-none rounded-full", HEALTH_DOT[r.healthLevel])} title={r.health ? `Health: ${r.health}` : "Health unset"} />
                    {r.clientHref ? (
                      <Link href={r.clientHref} className="truncate text-[14px] font-semibold text-foreground transition-colors hover:text-accent-foreground">{r.name}</Link>
                    ) : (
                      <span className="truncate text-[14px] font-semibold text-foreground">{r.name}</span>
                    )}
                    <a href={r.url} target="_blank" rel="noopener noreferrer" aria-label="Open on Monday" className="flex-none text-muted-foreground transition-colors hover:text-foreground"><ArrowUpRight className="h-3.5 w-3.5" /></a>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-muted-foreground">
                    <span>{r.am}</span>
                    {r.vertical ? <span>· {r.vertical}</span> : null}
                    {r.internalCo ? <span>· {r.internalCo}</span> : null}
                    {r.moneyVisible && r.monthlySpend ? <span className="font-semibold text-foreground">· {usd(r.monthlySpend)}/mo</span> : null}
                  </div>
                </div>
                <div className="flex flex-none flex-col items-end gap-1.5">
                  <StageChip row={r} onChange={(s) => setStageFor(r.id, s)} />
                  <div className={cn("flex items-center gap-1 text-[11.5px]", r.window === "overdue" ? "font-semibold text-red-600" : r.window === "soon" ? "font-semibold text-accent-foreground" : "text-muted-foreground")}>
                    {r.window === "overdue" ? <AlertTriangle className="h-3 w-3" /> : null}
                    {r.autoRenew === true ? <RefreshCw className="h-3 w-3" aria-label="Auto-renews" /> : null}
                    <span>{fmtDate(r.contractDue) ? `${fmtDate(r.contractDue)} · ${dueText(r.daysToDue)}` : dueText(r.daysToDue)}</span>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Stat({ label, value, tone, hint }: { label: string; value: string; tone?: "amber" | "red"; hint?: string }) {
  return (
    <div className="rounded-xl border border-border bg-panel px-3 py-2.5">
      <div className="text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">{label}</div>
      <div className={cn("mt-0.5 text-[20px] font-bold tabular-nums", tone === "red" ? "text-red-600" : tone === "amber" ? "text-accent-foreground" : "text-foreground")}>{value}</div>
      {hint ? <div className="text-[10px] text-muted-foreground">{hint}</div> : null}
    </div>
  );
}
