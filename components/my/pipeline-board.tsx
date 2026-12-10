"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Flame, ArrowUpRight, GripVertical, CalendarClock, Search, Bookmark, X, Plus, Footprints, Trophy, Inbox, Hand, Check, Loader2, Globe, Palette } from "lucide-react";
import { moveDeal, createDealRecord, claimDeal } from "@/app/(internal)/my/pipeline/actions";
import { PIPELINE_STAGES, CREATE_STAGES, DEAL_OPTIONS, type PipelineCard } from "@/lib/monday/pipeline-board";
import { stageHsl } from "@/lib/monday/stage-colors";
import type { CardIntake } from "@/lib/intake/deal";
import { cn, initials } from "@/lib/utils";
import { DealDrawer } from "@/components/my/deal-drawer";
import { ReplyRadar } from "@/components/my/reply-radar";
import { CreateRecordDialog, type CreateField } from "@/components/my/create-record-dialog";

const DEAL_CREATE_FIELDS: CreateField[] = [
  { key: "name", label: "Deal name", type: "text", required: true, placeholder: "e.g. Acme — Social retainer" },
  { key: "company", label: "Client", type: "client", half: true, placeholder: "Search your clients…" },
  { key: "value", label: "Deal value", type: "number", half: true, prefix: "$", placeholder: "0" },
  { key: "stage", label: "Stage", type: "select", options: CREATE_STAGES, half: true },
  { key: "dealType", label: "Deal type", type: "select", options: DEAL_OPTIONS.dealType, half: true, placeholder: "—" },
  { key: "leadSource", label: "Lead source", type: "select", options: DEAL_OPTIONS.leadSource, half: true, placeholder: "—" },
  { key: "brand", label: "Brand", type: "select", options: DEAL_OPTIONS.brand, half: true, placeholder: "—" },
  { key: "vertical", label: "Vertical", type: "select", options: DEAL_OPTIONS.vertical, half: true, placeholder: "—" },
  { key: "verticalType", label: "Vertical type", type: "select", options: DEAL_OPTIONS.verticalType, half: true, placeholder: "—" },
  { key: "rank", label: "Deal rank", type: "select", options: DEAL_OPTIONS.rank, half: true, placeholder: "—" },
  { key: "prob", label: "Close probability (%)", type: "number", half: true, placeholder: "0" },
  { key: "close", label: "Close date", type: "date", half: true },
  { key: "property", label: "Property / project", type: "text", placeholder: "If the client owns several" },
  { key: "nextStep", label: "Next step", type: "text", placeholder: "The opening move — e.g. Send capabilities deck" },
  { key: "owner", label: "Owner (BD / AM)", type: "people" },
];

function usd(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `$${Math.round(n / 1_000)}K`;
  return `$${Math.round(n)}`;
}
// Exact dollars for a single deal card ($2,500, not $3K); totals stay compact.
function usdFull(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}
function shortDate(iso: string | null): string {
  if (!iso) return "No date";
  return new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
function ago(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  const h = Math.max(0, Math.round(ms / 3_600_000));
  if (h < 1) return "just now";
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

function Chip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-full px-3 py-1.5 text-[12.5px] font-medium transition-colors",
        active ? "bg-foreground text-background" : "bg-secondary text-muted-foreground hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}

function QuickChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] font-medium transition-colors",
        active ? "border-accent/50 bg-accent-soft text-accent-foreground" : "border-border bg-panel text-muted-foreground hover:text-foreground"
      )}
    >
      {children}
    </button>
  );
}

const filterSelectCls = "rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12.5px] text-foreground outline-none transition-colors focus:border-foreground/35";

type SavedView = { name: string; rep: string | null; vertical: string | null; dealType: string | null; search: string; quick: string[] };
const VIEWS_KEY = "sg-pipeline-views";

export function PipelineBoard({
  initialCards,
  reps,
  recentWon = [],
  viewerName = "",
  canApprove = false,
  intakeById: initialIntake = {},
}: {
  initialCards: PipelineCard[];
  reps: string[];
  recentWon?: PipelineCard[];
  /** Brand intake state for late-stage cards (Proposal Sent, Negotiation, Won). */
  intakeById?: Record<string, CardIntake>;
  viewerName?: string;
  /** Leadership: may approve an owned deal out of Deal Intake. */
  canApprove?: boolean;
}) {
  const [cards, setCards] = useState<PipelineCard[]>(initialCards);
  const [claiming, setClaiming] = useState<string | null>(null);
  // Default the board to the person viewing it (their own deals); they can clear
  // the rep chip to see everyone.
  const [rep, setRep] = useState<string | null>(() => (viewerName && reps.includes(viewerName) ? viewerName : null));
  const [search, setSearch] = useState("");
  const [vertical, setVertical] = useState<string | null>(null);
  const [dealType, setDealType] = useState<string | null>(null);
  const [quick, setQuick] = useState<Set<string>>(new Set());
  const [views, setViews] = useState<SavedView[]>([]);
  const [intakeById, setIntakeById] = useState<Record<string, CardIntake>>(initialIntake);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(VIEWS_KEY);
      if (raw) setViews(JSON.parse(raw) as SavedView[]);
    } catch {
      /* none saved */
    }
  }, []);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overStage, setOverStage] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const [isTouch, setIsTouch] = useState(false);
  useEffect(() => {
    // Touch devices can't do HTML5 drag, and a `draggable` element swallows
    // the tap on iOS — so on touch we disable drag and move via the tap sheet.
    setIsTouch(window.matchMedia?.("(pointer: coarse)").matches ?? "ontouchstart" in window);
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduced) return setShown(true);
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)));
    return () => cancelAnimationFrame(id);
  }, []);

  const [drawer, setDrawer] = useState<{ id: string; name: string } | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const verticals = Array.from(new Set(cards.map((c) => c.vertical).filter(Boolean))).sort();
  const dealTypes = Array.from(new Set(cards.map((c) => c.dealType).filter(Boolean))).sort();
  const todayStr = new Date().toISOString().slice(0, 10);
  const days = (d: string) => Math.round((new Date(`${d}T12:00:00`).getTime() - new Date(`${todayStr}T12:00:00`).getTime()) / 86400000);
  const q = search.trim().toLowerCase();

  // Deal Intake is the team's shared inbox: it ignores the person + quick
  // filters (an unclaimed lead has no owner to filter on), only search applies.
  const intake = cards
    .filter((c) => c.intake && (!q || `${c.company} ${c.property} ${c.name} ${c.owner}`.toLowerCase().includes(q)))
    .sort((a, b) => ((a.createdAt ?? "") > (b.createdAt ?? "") ? -1 : 1));

  const visible = cards.filter((c) => {
    if (c.intake) return false;
    if (rep && !c.owners.includes(rep)) return false;
    if (vertical && c.vertical !== vertical) return false;
    if (dealType && c.dealType !== dealType) return false;
    if (q && !`${c.company} ${c.property} ${c.owner}`.toLowerCase().includes(q)) return false;
    if (quick.has("hot") && !c.hot) return false;
    if (quick.has("stalled") && !c.stalled) return false;
    if (quick.has("soon") && !(c.closeDate && days(c.closeDate) >= 0 && days(c.closeDate) <= 7)) return false;
    if (quick.has("overdue") && !(c.closeDate && days(c.closeDate) < 0)) return false;
    if (quick.has("nostep") && c.nextStep.trim()) return false;
    if (quick.has("followup") && !(c.nextStepDate && days(c.nextStepDate) < 0)) return false;
    if (quick.has("nointake") && intakeById[c.id] !== "none") return false;
    return true;
  });

  // Recently-won lane respects the person / vertical / type / search filters
  // (but not the open-deal quick filters like hot / stalled / no-next-step).
  const visibleWon = recentWon.filter((c) => {
    if (rep && !c.owners.includes(rep)) return false;
    if (vertical && c.vertical !== vertical) return false;
    if (dealType && c.dealType !== dealType) return false;
    if (q && !`${c.company} ${c.property} ${c.owner}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const anyFilter = !!(rep || vertical || dealType || q || quick.size);
  const toggleQuick = (k: string) =>
    setQuick((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const clearFilters = () => {
    setRep(null);
    setVertical(null);
    setDealType(null);
    setSearch("");
    setQuick(new Set());
  };
  const persistViews = (next: SavedView[]) => {
    setViews(next);
    try {
      localStorage.setItem(VIEWS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };
  const saveCurrentView = () => {
    const name = window.prompt("Name this view")?.trim();
    if (!name) return;
    persistViews([...views.filter((v) => v.name !== name), { name, rep, vertical, dealType, search, quick: [...quick] }]);
  };
  const applyView = (v: SavedView) => {
    setRep(v.rep);
    setVertical(v.vertical);
    setDealType(v.dealType);
    setSearch(v.search);
    setQuick(new Set(v.quick));
  };

  async function move(card: PipelineCard, stage: string) {
    if (card.stage === stage) return;
    const prevStage = card.stage;
    setCards((cs) => cs.map((c) => (c.id === card.id ? { ...c, stage } : c)));
    const res = await moveDeal(card.id, stage);
    if (!res.ok) {
      setCards((cs) => cs.map((c) => (c.id === card.id ? { ...c, stage: prevStage } : c)));
      toast.error(res.error);
    } else {
      toast.success(`${card.company} moved to ${stage}`);
    }
  }

  function drop(stage: string) {
    const id = dragId;
    setDragId(null);
    setOverStage(null);
    if (!id) return;
    const card = cards.find((c) => c.id === id);
    if (card && !card.intake) void move(card, stage);
  }

  // Claim (unowned lead) or approve (rep-created deal) → out of Deal Intake and
  // into the active pipeline.
  async function claim(card: PipelineCard) {
    if (claiming) return;
    setClaiming(card.id);
    const r = await claimDeal(card.id);
    setClaiming(null);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setCards((cs) =>
      cs.map((c) => (c.id === card.id ? { ...c, intake: false, stage: r.stage, owners: r.ownerNames, owner: r.ownerNames[0] ?? "Unassigned" } : c))
    );
    const label = card.property || card.company;
    toast.success(r.claimed ? `${label} is yours — moved to ${r.stage}` : `${label} approved — moved to ${r.stage}`);
  }

  const total = visible.reduce((s, c) => s + c.value, 0);

  return (
    <div>
      {/* Reply radar — who's waiting on a reply from me right now */}
      <div className="mb-4">
        <ReplyRadar onOpenDeal={(id, label) => setDrawer({ id, name: label })} />
      </div>

      {/* Filters */}
      <div className="mb-4 space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[170px] max-w-xs flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search deals…"
              className="w-full rounded-lg border border-border bg-panel py-1.5 pl-8 pr-3 text-[13px] text-foreground outline-none transition-colors focus:border-foreground/35"
            />
          </div>
          {verticals.length ? (
            <select value={vertical ?? ""} onChange={(e) => setVertical(e.target.value || null)} className={filterSelectCls} aria-label="Vertical">
              <option value="">All verticals</option>
              {verticals.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          ) : null}
          {dealTypes.length ? (
            <select value={dealType ?? ""} onChange={(e) => setDealType(e.target.value || null)} className={filterSelectCls} aria-label="Deal type">
              <option value="">All types</option>
              {dealTypes.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          ) : null}
          <span className="ml-auto text-[12px] text-muted-foreground">
            {visible.length} deals · <span className="font-semibold tabular-nums text-foreground">{usd(total)}</span>
          </span>
          {anyFilter ? (
            <button type="button" onClick={saveCurrentView} className="inline-flex items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[12px] font-medium text-foreground transition-colors hover:bg-secondary">
              <Bookmark className="h-3.5 w-3.5" /> Save view
            </button>
          ) : null}
          <button type="button" onClick={() => setAddOpen(true)} className="inline-flex items-center gap-1 rounded-lg bg-foreground px-2.5 py-1.5 text-[12px] font-semibold text-background transition-opacity hover:opacity-90">
            <Plus className="h-3.5 w-3.5" /> New deal
          </button>
        </div>

        {/* One horizontal-scroll strip on phones (keeps the board reachable),
            wraps normally on desktop. */}
        <div className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-1 [&::-webkit-scrollbar]:hidden [scrollbar-width:none] [&>*]:flex-none md:mx-0 md:flex-wrap md:overflow-visible md:px-0 md:pb-0">
          <Chip active={!rep} onClick={() => setRep(null)}>
            Everyone
          </Chip>
          {reps.map((r) => (
            <Chip key={r} active={rep === r} onClick={() => setRep(r)}>
              {r}
            </Chip>
          ))}
          <span className="mx-1 h-4 w-px bg-border" />
          <QuickChip active={quick.has("hot")} onClick={() => toggleQuick("hot")}>
            <Flame className="h-3 w-3" /> Hot
          </QuickChip>
          <QuickChip active={quick.has("stalled")} onClick={() => toggleQuick("stalled")}>
            Stalled
          </QuickChip>
          <QuickChip active={quick.has("soon")} onClick={() => toggleQuick("soon")}>
            Closing ≤7d
          </QuickChip>
          <QuickChip active={quick.has("overdue")} onClick={() => toggleQuick("overdue")}>
            Overdue
          </QuickChip>
          <QuickChip active={quick.has("nostep")} onClick={() => toggleQuick("nostep")}>
            <Footprints className="h-3 w-3" /> No next step
          </QuickChip>
          <QuickChip active={quick.has("followup")} onClick={() => toggleQuick("followup")}>
            Follow-up due
          </QuickChip>
          <QuickChip active={quick.has("nointake")} onClick={() => toggleQuick("nointake")}>
            <Palette className="h-3 w-3" /> No brand intake
          </QuickChip>
          {anyFilter ? (
            <button type="button" onClick={clearFilters} className="text-[12px] text-muted-foreground transition-colors hover:text-foreground">
              Clear
            </button>
          ) : null}
        </div>

        {views.length ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Saved</span>
            {views.map((v) => (
              <span key={v.name} className="inline-flex items-center gap-1 rounded-full border border-border bg-secondary/50 py-1 pl-2.5 pr-1 text-[12px]">
                <button type="button" onClick={() => applyView(v)} className="font-medium text-foreground transition-colors hover:text-accent-foreground">
                  {v.name}
                </button>
                <button type="button" onClick={() => persistViews(views.filter((x) => x.name !== v.name))} aria-label={`Delete ${v.name}`} className="flex h-4 w-4 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {/* Columns */}
      <div className="flex gap-3 overflow-x-auto pb-3">
        {/* Deal Intake — new leads (website form, etc.) waiting for a BD to claim
            them, plus reps' new deals waiting on approval. */}
        <div className="flex w-[280px] flex-none flex-col rounded-xl border border-dashed border-accent/45 bg-accent-soft/25 p-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2 border-b-2 border-accent/40 px-1 pb-2">
            <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-foreground">
              <Inbox className="h-3.5 w-3.5 flex-none text-accent" /> Deal Intake
            </span>
            <span className="text-[11px] tabular-nums text-muted-foreground">{intake.length}</span>
          </div>
          <div className="mb-2 px-1 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70">New leads · claim to start working</div>
          <div className="min-h-[120px] flex-1 space-y-2">
            {intake.length === 0 ? (
              <div className="flex h-[88px] items-center justify-center rounded-lg border border-dashed border-border/70 px-3 text-center text-[11.5px] text-muted-foreground">
                No new leads. Website inquiries land here.
              </div>
            ) : (
              intake.map((c) => {
                const unclaimed = c.owners.length === 0;
                const busy = claiming === c.id;
                return (
                  <div
                    key={c.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => setDrawer({ id: c.id, name: c.property || c.company })}
                    onKeyDown={(e) => e.key === "Enter" && setDrawer({ id: c.id, name: c.property || c.company })}
                    title={c.name}
                    style={{ borderLeft: "3px solid hsl(var(--accent))" }}
                    className="group cursor-pointer rounded-lg border border-border/70 bg-panel p-2.5 shadow-panel transition hover:border-accent/40 hover:shadow-panel-hover"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate text-[13px] font-semibold text-foreground">{c.property || c.company}</span>
                      {c.value > 0 ? <span className="flex-none text-[12px] font-bold tabular-nums text-foreground">{usdFull(c.value)}</span> : null}
                    </div>
                    {c.name && c.name !== c.property && c.name !== c.company ? (
                      <div className="mt-0.5 truncate text-[10.5px] leading-snug text-muted-foreground/80">{c.name}</div>
                    ) : null}
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                      <span className="inline-flex min-w-0 items-center gap-1 truncate">
                        {c.leadSource === "Website Inbound" ? <Globe className="h-3 w-3 flex-none text-accent" /> : null}
                        <span className="truncate">{c.leadSource || "New deal"}</span>
                      </span>
                      <span className="flex-none">{ago(c.createdAt)}</span>
                    </div>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <span className="inline-flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
                        {unclaimed ? (
                          <span className="font-medium text-accent-foreground">Unclaimed</span>
                        ) : (
                          <>
                            <span className="flex h-4 w-4 flex-none items-center justify-center rounded-full bg-secondary text-[8px] font-semibold text-secondary-foreground">{initials(c.owner)}</span>
                            <span className="truncate">{c.owners.join(", ")}</span>
                          </>
                        )}
                      </span>
                      {unclaimed || canApprove ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            void claim(c);
                          }}
                          className="inline-flex flex-none items-center gap-1 rounded-md bg-foreground px-2 py-1 text-[11px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : unclaimed ? <Hand className="h-3 w-3" /> : <Check className="h-3 w-3" />}
                          {unclaimed ? "Claim" : "Approve"}
                        </button>
                      ) : (
                        <span className="flex-none text-[10.5px] text-muted-foreground/80">Awaiting approval</span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {PIPELINE_STAGES.map((stage) => {
          const col = visible.filter((c) => c.stage === stage);
          const colVal = col.reduce((s, c) => s + c.value, 0);
          return (
            <div
              key={stage}
              onDragOver={(e) => {
                e.preventDefault();
                setOverStage(stage);
              }}
              onDragLeave={() => setOverStage((s) => (s === stage ? null : s))}
              onDrop={() => drop(stage)}
              className="flex w-[280px] flex-none flex-col rounded-xl border border-border/70 bg-secondary/30 p-2.5 transition-[box-shadow,border-color]"
              style={overStage === stage ? { boxShadow: `0 0 0 2px ${stageHsl(stage, 0.5)}`, borderColor: stageHsl(stage, 0.6) } : undefined}
            >
              <div className="mb-2 flex items-center justify-between gap-2 border-b-2 px-1 pb-2" style={{ borderColor: stageHsl(stage, 0.45) }}>
                <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-foreground">
                  <span className="h-2.5 w-2.5 flex-none rounded-full" style={{ background: stageHsl(stage) }} />
                  {stage}
                </span>
                <span className="text-[11px] tabular-nums text-muted-foreground">
                  {col.length} · {usd(colVal)}
                </span>
              </div>
              <div className="min-h-[120px] flex-1 space-y-2">
                {col.length === 0 ? (
                  <div className="flex h-[88px] items-center justify-center rounded-lg border border-dashed border-border/70 text-[11.5px] text-muted-foreground">
                    Drop a deal here
                  </div>
                ) : (
                  col.map((c, ci) => (
                    <div
                      key={c.id}
                      draggable={!isTouch}
                      onDragStart={() => setDragId(c.id)}
                      onDragEnd={() => {
                        setDragId(null);
                        setOverStage(null);
                      }}
                      onClick={() => setDrawer({ id: c.id, name: c.property || c.company })}
                      title={c.name}
                      style={{
                        opacity: !shown ? 0 : dragId === c.id ? 0.4 : 1,
                        transform: shown ? "none" : "translateY(8px)",
                        transition: "opacity .4s ease, transform .4s cubic-bezier(.2,.8,.2,1), box-shadow .2s ease",
                        transitionDelay: shown ? "0ms" : `${Math.min(ci * 30, 300)}ms`,
                        borderLeft: `3px solid ${stageHsl(c.stage)}`,
                      }}
                      className="group cursor-grab rounded-lg border border-border/70 bg-panel p-2.5 shadow-panel hover:border-accent/40 hover:shadow-panel-hover active:cursor-grabbing"
                    >
                      <div className="flex items-start gap-1.5">
                        {!isTouch ? <GripVertical className="mt-0.5 h-3.5 w-3.5 flex-none text-muted-foreground/50" /> : null}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <span className="truncate text-[13px] font-semibold text-foreground">{c.property || c.company}</span>
                            <span className="flex-none text-[12px] font-bold tabular-nums text-foreground">{usdFull(c.value)}</span>
                          </div>
                          {c.property && c.company && c.company !== c.property ? (
                            <div className="truncate text-[11px] text-muted-foreground">{c.company}</div>
                          ) : null}
                          {c.name && c.name !== c.property && c.name !== c.company ? (
                            <div className="mt-0.5 truncate text-[10.5px] leading-snug text-muted-foreground/70" title={c.name}>{c.name}</div>
                          ) : null}
                          <div className="mt-1.5 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-secondary text-[8px] font-semibold text-secondary-foreground">
                                {initials(c.owner)}
                              </span>
                              {c.prob}%
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                              {c.hot ? <Flame className="h-3 w-3 text-accent" /> : null}
                              <CalendarClock className="h-3 w-3" />
                              {shortDate(c.closeDate)}
                            </span>
                          </div>
                          {c.nextStep.trim() ? (
                            <div className={cn("mt-1.5 flex items-center gap-1 text-[11px]", c.nextStepDate && days(c.nextStepDate) < 0 ? "text-accent-foreground" : "text-muted-foreground")}>
                              <Footprints className="h-3 w-3 flex-none text-accent" />
                              <span className="truncate">{c.nextStep}</span>
                              {c.nextStepDate ? <span className="flex-none whitespace-nowrap">· {shortDate(c.nextStepDate)}</span> : null}
                            </div>
                          ) : (
                            <div className="mt-1.5 inline-flex items-center gap-1 text-[11px] text-accent-foreground/75">
                              <Footprints className="h-3 w-3 flex-none" /> No next step
                            </div>
                          )}
                          <IntakeLine state={intakeById[c.id]} />
                        </div>
                        <a
                          href={c.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="flex-none text-muted-foreground opacity-0 transition hover:text-foreground group-hover:opacity-100"
                          aria-label="Open on Monday"
                        >
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </a>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}

        {recentWon.length > 0 ? (
          <div className="flex w-[280px] flex-none flex-col rounded-xl border border-emerald-500/30 bg-emerald-500/[0.04] p-2.5">
            <div className="mb-1.5 flex items-center justify-between gap-2 border-b-2 border-emerald-500/40 px-1 pb-2">
              <span className="flex items-center gap-1.5 text-[12.5px] font-semibold text-foreground">
                <Trophy className="h-3.5 w-3.5 flex-none text-emerald-500" /> Recently Won
              </span>
              <span className="text-[11px] tabular-nums text-muted-foreground">
                {visibleWon.length} · {usd(visibleWon.reduce((s, c) => s + c.value, 0))}
              </span>
            </div>
            <div className="mb-2 px-1 text-[9.5px] font-semibold uppercase tracking-[0.1em] text-muted-foreground/70">Closed · last 30 days</div>
            <div className="min-h-[120px] flex-1 space-y-2">
              {visibleWon.length === 0 ? (
                <div className="flex h-[88px] items-center justify-center rounded-lg border border-dashed border-border/60 px-2 text-center text-[11.5px] text-muted-foreground">Nothing closed here in the last 30 days.</div>
              ) : (
                visibleWon.map((c) => (
                  <div
                    key={c.id}
                    style={{ borderLeft: "3px solid hsl(142 60% 42%)" }}
                    className="group overflow-hidden rounded-lg border border-emerald-500/25 bg-panel shadow-panel transition hover:border-emerald-500/50 hover:shadow-panel-hover"
                  >
                    <button
                      type="button"
                      onClick={() => setDrawer({ id: c.id, name: c.property || c.company })}
                      title={c.name}
                      className="w-full p-2.5 text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <span className="truncate text-[13px] font-semibold text-foreground">{c.property || c.company}</span>
                        <span className="flex-none text-[12px] font-bold tabular-nums text-foreground">{usdFull(c.value)}</span>
                      </div>
                      {c.property && c.company && c.company !== c.property ? <div className="truncate text-[11px] text-muted-foreground">{c.company}</div> : null}
                      <div className="mt-1.5 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-secondary text-[8px] font-semibold text-secondary-foreground">{initials(c.owner)}</span>
                          {c.owner.split(" ")[0]}
                        </span>
                        <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                          <Trophy className="h-3 w-3" /> {shortDate(c.closeDate)}
                        </span>
                      </div>
                      <IntakeLine state={intakeById[c.id]} />
                    </button>
                    {c.handoffUrl ? (
                      <a
                        href={c.handoffUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        title="Open the client handoff form"
                        className="flex items-center justify-center gap-1.5 border-t border-emerald-500/20 bg-emerald-500/[0.06] px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
                      >
                        <ArrowUpRight className="h-3 w-3" /> Open handoff
                      </a>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </div>
        ) : null}
      </div>

      <p className="mt-3 text-[12px] text-muted-foreground">
        <span className="hidden sm:inline">Drag a deal to a new stage, or tap it to open the deal and edit any field</span>
        <span className="sm:hidden">Tap a deal to open it and edit any field</span> — every change saves to Monday instantly. Setting Won/Lost also fires the client-board + invoice steps.
        {" "}New leads wait in Deal Intake: claim one to make it yours and move it into Discovery.
      </p>

      {drawer ? (
        <DealDrawer
          dealId={drawer.id}
          initialName={drawer.name}
          onClose={() => setDrawer(null)}
          onBrandIntake={(st) => setIntakeById((m) => ({ ...m, [drawer.id]: st }))}
          onSaved={(patch) =>
            setCards((cs) =>
              cs.map((c) =>
                c.id === drawer.id
                  ? {
                      ...c,
                      ...(patch.stage ? { stage: patch.stage } : {}),
                      ...(patch.value !== undefined ? { value: patch.value } : {}),
                      ...(patch.intake !== undefined ? { intake: patch.intake } : {}),
                      ...(patch.owners ? { owners: patch.owners, owner: patch.owners[0] ?? "Unassigned" } : {}),
                    }
                  : c
              )
            )
          }
        />
      ) : null}

      {addOpen ? (
        <CreateRecordDialog
          title="New deal"
          submitLabel="Create deal"
          defaults={{ stage: "Discovery Set" }}
          note="New deals start in an open stage. Won/Lost can only be set later from the deal — that's what fires the client-board + invoice steps."
          fields={DEAL_CREATE_FIELDS}
          onCreate={({ name, ...rest }) => createDealRecord(String(name ?? ""), rest)}
          onClose={() => setAddOpen(false)}
          onCreated={(id, v) => {
            const value = Number(v.value) || 0;
            // New deals land in Monday's Deal Intake group (board automation), so
            // the card starts in the Intake lane. Names resolve on the next load.
            const hasOwner = Array.isArray(v.owner) && v.owner.length > 0;
            setCards((cs) => [
              {
                id,
                name: String(v.name ?? ""),
                url: `https://nauticalnetwork.monday.com/boards/9889817939/pulses/${id}`,
                company: String(v.company ?? v.name ?? ""),
                property: String(v.property ?? ""),
                owner: hasOwner ? "Assigned" : "Unassigned",
                owners: hasOwner ? ["Assigned"] : [],
                stage: String(v.stage ?? "Discovery Set"),
                value,
                prob: 0,
                weighted: 0,
                closeDate: (v.close as string) || null,
                tier: null,
                hot: false,
                stalled: false,
                vertical: String(v.vertical ?? ""),
                dealType: String(v.dealType ?? ""),
                nextStep: String(v.nextStep ?? ""),
                nextStepDate: null,
                intake: true,
                leadSource: String(v.leadSource ?? ""),
                createdAt: new Date().toISOString(),
              },
              ...cs,
            ]);
          }}
        />
      ) : null}
    </div>
  );
}

// The deal's brand intake, on late-stage cards: not sent (act on it), sent
// (waiting on the client), or in.
function IntakeLine({ state }: { state?: CardIntake }) {
  if (!state) return null;
  return (
    <div
      className={cn(
        "mt-1 flex items-center gap-1 text-[11px]",
        state === "none"
          ? "font-medium text-amber-700 dark:text-amber-400"
          : state === "in"
            ? "text-emerald-700 dark:text-emerald-400"
            : "text-muted-foreground"
      )}
    >
      <Palette className="h-3 w-3 flex-none" />
      {state === "none" ? "Brand intake not sent" : state === "sent" ? "Brand intake sent" : "Brand intake in"}
    </div>
  );
}
