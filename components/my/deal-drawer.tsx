"use client";

// Deal detail drawer — open a deal, edit any field inline; every change writes
// straight to the Monday Deals board. The core of working the CRM from the hub.

import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { X, ArrowUpRight, Loader2, Users, ChevronDown, Check, Phone, Mail, CalendarDays, MessageSquare, StickyNote, Footprints, CornerDownLeft, AlertTriangle, MailCheck, Clock, Trophy, Sprout, Plane, Inbox, Hand, CalendarSearch } from "lucide-react";
import { loadDealDetail, saveDealField, saveDealClientParent, loadTeamMembers, loadDealActivity, logActivity, loadDealEmails, requestTravelQuote, claimDeal, requestAvailability, loadAvailabilityPrefill, type TravelQuoteRequest } from "@/app/(internal)/my/pipeline/actions";
import { AVAIL_PROJECT_TYPES, AVAIL_DURATIONS, AVAIL_TIMES, AVAIL_CREATORS, type AvailabilityRequest } from "@/lib/deals/availability";
import { DealProposals } from "@/components/my/deal-proposals";
import { DealBrandIntake } from "@/components/my/deal-brand-intake";
import { ClientCombo } from "@/components/my/client-combo";
import { ContactCombo } from "@/components/my/contact-combo";
import { DEAL_OPTIONS, PIPELINE_STAGES, ACTIVITY_KINDS, type DealDetail, type DealField, type DealActivity, type ActivityKind } from "@/lib/monday/pipeline-board";
import type { DealReplyStatus } from "@/lib/deals/email-status";
import { stageHsl } from "@/lib/monday/stage-colors";
import { cn } from "@/lib/utils";
import { CreatorAvailabilityCheck } from "@/components/creators/availability-check";

const ACTIVITY_ICON: Record<ActivityKind, typeof Phone> = {
  Call: Phone,
  Email: Mail,
  Meeting: CalendarDays,
  Text: MessageSquare,
  Note: StickyNote,
};

function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "";
  const s = Math.round((Date.now() - then) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 30) return `${d}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function ageText(iso: string | null): string | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return null;
  const d = Math.max(0, Math.round((Date.now() - then) / 86_400_000));
  if (d < 1) return "today";
  if (d < 60) return `${d}d old`;
  return `${Math.round(d / 30)}mo old`;
}

function waitText(hours: number | null): string {
  if (hours == null) return "";
  if (hours < 1) return "under an hour";
  if (hours < 36) return `${Math.round(hours)}h`;
  return `${Math.round(hours / 24)} days`;
}

// One deal → exact dollars ($2,500), matching the kanban card.
function usd(n: number): string {
  return `$${Math.round(n).toLocaleString("en-US")}`;
}

const inputCls =
  "w-full rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground outline-none transition-colors focus:border-foreground/45";

// Compact labels for the stage stepper pills.
const STAGE_SHORT: Record<string, string> = {
  "Discovery Set": "Discovery",
  "Capabilities Review": "Capabilities",
  "Proposal Sent": "Proposal",
  Negotiation: "Negotiation",
};

function Field({ label, saving, children }: { label: string; saving?: boolean; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {label}
        {saving ? <Loader2 className="h-3 w-3 animate-spin text-accent" /> : null}
      </div>
      {children}
    </div>
  );
}

function withCurrent(options: readonly string[], current: string): string[] {
  return current && !options.includes(current) ? [current, ...options] : [...options];
}

// The drawer's editable fields live out here, not inside DealDrawer: a
// component declared inside another one is a new component on every render,
// so React rebuilds it and the field loses focus and any half-typed text.
type SaveFn = (field: DealField, value: unknown, patch: Partial<DealDetail>) => void | Promise<void>;
type SaveProps = { saving: DealField | null; save: SaveFn };

function SelectField({ label, field, value, saving, save }: { label: string; field: DealField; value: string } & SaveProps) {
  return (
    <Field label={label} saving={saving === field}>
      <select className={inputCls} value={value} onChange={(e) => save(field, e.target.value, { [field === "dealType" ? "dealType" : field]: e.target.value } as Partial<DealDetail>)}>
        {value ? null : <option value="">—</option>}
        {withCurrent((DEAL_OPTIONS as Record<string, readonly string[]>)[field] ?? [], value).map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </Field>
  );
}

function NumberField({ label, field, value, prefix, suffix, saving, save }: { label: string; field: DealField; value: number; prefix?: string; suffix?: string } & SaveProps) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const commit = () => {
    const n = Number(v.replace(/[^0-9.]/g, ""));
    if (Number.isFinite(n) && n !== value) save(field, n, { [field]: n } as Partial<DealDetail>);
    else setV(String(value));
  };
  return (
    <Field label={label} saving={saving === field}>
      <div className="relative">
        {prefix ? <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">{prefix}</span> : null}
        <input
          className={cn(inputCls, prefix && "pl-6", suffix && "pr-7")}
          inputMode="decimal"
          value={v}
          onChange={(e) => setV(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        />
        {suffix ? <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-muted-foreground">{suffix}</span> : null}
      </div>
    </Field>
  );
}

function TextField({ label, field, value, saving, save }: { label: string; field: DealField; value: string } & SaveProps) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  const commit = () => {
    if (v.trim() !== value) save(field, v.trim(), { [field]: v.trim() } as Partial<DealDetail>);
  };
  return (
    <Field label={label} saving={saving === field}>
      <input className={inputCls} value={v} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
    </Field>
  );
}

function MgmtInput({ value, onCommit, saving }: { value: string; onCommit: (v: string) => void; saving: DealField | null }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <Field label="Management company" saving={saving === "company" || saving === "property"}>
      <input
        className={inputCls}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => onCommit(v)}
        onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
        placeholder="Parent / billing company, if any (e.g. Greystar)"
      />
    </Field>
  );
}

// The forward-looking commitment: what's the next move on this deal, and when.
// The card nudges — amber when the next step is empty or its date is overdue.
function NextStepCard({ step, date, open, saving, save }: { step: string; date: string | null; open: boolean } & SaveProps) {
  const [v, setV] = useState(step);
  useEffect(() => setV(step), [step]);
  const commit = () => {
    if (v.trim() !== step) save("nextStep", v.trim(), { nextStep: v.trim() });
  };
  const overdue = !!date && date < todayStr() && open;
  const missing = open && !step.trim();
  const nudge = overdue || missing;
  return (
    <div className={cn("rounded-xl border p-3 transition-colors", nudge ? "border-accent/55 bg-accent-soft/60" : "border-border bg-panel")}>
      <div className="mb-1.5 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          <Footprints className="h-3.5 w-3.5 text-accent" /> Next step
          {saving === "nextStep" || saving === "nextStepDate" ? <Loader2 className="h-3 w-3 animate-spin text-accent" /> : null}
        </div>
        {overdue ? <span className="text-[10px] font-semibold uppercase tracking-wide text-accent-foreground">Overdue</span> : null}
      </div>
      <textarea
        rows={2}
        className={cn(inputCls, "resize-none")}
        placeholder={missing ? "What's the next move? (e.g. Send revised proposal)" : "Next move…"}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
      />
      <div className="mt-2 flex items-center gap-2">
        <span className="text-[11px] text-muted-foreground">Due</span>
        <input
          type="date"
          className={cn(inputCls, "h-8 w-auto flex-1 py-1 text-[12px]", overdue && "border-accent/55 text-accent-foreground")}
          value={date ?? ""}
          onChange={(e) => save("nextStepDate", e.target.value, { nextStepDate: e.target.value || null })}
        />
        {!date ? (
          <button type="button" onClick={() => save("nextStepDate", todayStr(), { nextStepDate: todayStr() })} className="whitespace-nowrap rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground">
            Today
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function DealDrawer({
  dealId,
  initialName,
  onClose,
  onSaved,
  onBrandIntake,
}: {
  dealId: string;
  initialName?: string;
  onClose: () => void;
  onSaved?: (patch: { stage?: string; value?: number; intake?: boolean; owners?: string[] }) => void;
  /** The deal's brand intake changed (sent / link copied), for the board's card. */
  onBrandIntake?: (state: "none" | "sent" | "in") => void;
}) {
  const [deal, setDeal] = useState<DealDetail | null>(null);
  const [canApprove, setCanApprove] = useState(false);
  const [claimBusy, setClaimBusy] = useState(false);
  // Availability request form (collapsed by default).
  const emptyAvail: AvailabilityRequest = { projectType: "", projectName: "", when: "", preferredTime: "No preference", duration: "TBD", creators: "", location: "", pocName: "", pocEmail: "", pocPhone: "", notes: "" };
  const [availOpen, setAvailOpen] = useState(false);
  const [avail, setAvail] = useState<AvailabilityRequest>(emptyAvail);
  const [availBusy, setAvailBusy] = useState(false);
  const [availPrefilling, setAvailPrefilling] = useState(false);
  const [availFromForm, setAvailFromForm] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState<DealField | null>(null);
  // Won/Lost "arm" a confirm before firing (they trigger the client-board +
  // invoice cascade on Monday); pipeline stages set on a single tap.
  const [stageArm, setStageArm] = useState<string | null>(null);
  // Request-travel-quote form (collapsed by default).
  const emptyTravel: TravelQuoteRequest = { destination: "", dates: "", travelers: "", departFrom: "", nightsBefore: "", nightsAfter: "", onboard: "TBD", toPrice: "", notes: "" };
  const [travelOpen, setTravelOpen] = useState(false);
  const [travel, setTravel] = useState<TravelQuoteRequest>(emptyTravel);
  const [travelBusy, setTravelBusy] = useState(false);
  const [team, setTeam] = useState<Array<{ id: string; name: string }>>([]);
  const [ownerOpen, setOwnerOpen] = useState(false);
  const [activity, setActivity] = useState<DealActivity[] | null>(null);
  const [activityOpen, setActivityOpen] = useState(false);
  const [logKind, setLogKind] = useState<ActivityKind>("Call");
  const [logNote, setLogNote] = useState("");
  const [logging, setLogging] = useState(false);
  const [emails, setEmails] = useState<DealReplyStatus | null>(null);
  const [emailGated, setEmailGated] = useState(false);
  const [emailLoading, setEmailLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    loadDealDetail(dealId).then((r) => {
      if (!alive) return;
      if (r.ok) {
        setDeal(r.deal);
        setCanApprove(r.canApprove);
      } else setErr(r.error);
    });
    loadTeamMembers().then((r) => {
      if (alive && r.ok) setTeam(r.members);
    });
    loadDealActivity(dealId).then((r) => {
      if (alive && r.ok) setActivity(r.activity);
    });
    loadDealEmails(dealId).then((r) => {
      if (!alive) return;
      setEmailLoading(false);
      if (r.ok) setEmails(r.status);
      else if (r.gated) setEmailGated(true);
    });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [dealId, onClose]);

  async function submitLog() {
    const note = logNote.trim();
    if (!note || logging) return;
    setLogging(true);
    const r = await logActivity(dealId, logKind, note);
    setLogging(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setActivity((prev) => [r.entry, ...(prev ?? [])]);
    setLogNote("");
    toast.success(`${logKind} logged`);
  }

  async function save(field: DealField, value: unknown, patch: Partial<DealDetail>) {
    if (!deal) return;
    const prev = deal;
    setDeal({ ...deal, ...patch });
    setSaving(field);
    const r = await saveDealField(dealId, field, value);
    setSaving(null);
    if (!r.ok) {
      setDeal(prev);
      toast.error(r.error);
      return;
    }
    toast.success("Saved to Monday");
    onSaved?.({ stage: field === "stage" ? String(value) : undefined, value: field === "value" ? Number(value) : undefined });
  }

  // Write the Company + Property columns together (client vs management company).
  async function saveClientParent(company: string, property: string) {
    if (!deal) return;
    const prev = deal;
    setDeal({ ...deal, company, property });
    setSaving("company");
    const r = await saveDealClientParent(dealId, company, property);
    setSaving(null);
    if (!r.ok) {
      setDeal(prev);
      toast.error(r.error);
      return;
    }
    toast.success("Saved to Monday");
  }

  // Pipeline stages set on one tap; Won/Lost arm once, then fire on the next tap.
  function pickStage(s: string) {
    if (!deal || deal.stage === s) {
      setStageArm(null);
      return;
    }
    if (s === "Won" || s === "Lost") {
      if (stageArm === s) {
        setStageArm(null);
        void save("stage", s, { stage: s });
      } else {
        setStageArm(s);
      }
      return;
    }
    setStageArm(null);
    void save("stage", s, { stage: s });
  }

  // Drop the armed confirm if the user doesn't follow through quickly.
  useEffect(() => {
    if (!stageArm) return;
    const t = setTimeout(() => setStageArm(null), 4500);
    return () => clearTimeout(t);
  }, [stageArm]);

  function toggleTravel() {
    if (!travelOpen && !travel.destination && deal) {
      setTravel((t) => ({ ...t, destination: deal.property || deal.company || "" }));
    }
    setTravelOpen((o) => !o);
  }

  async function submitTravel(e: FormEvent) {
    e.preventDefault();
    if (!deal || travelBusy) return;
    setTravelBusy(true);
    const r = await requestTravelQuote(dealId, travel, deal.service);
    setTravelBusy(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    toast.success("Travel quote requested — logged on the deal");
    setTravelOpen(false);
    setTravel(emptyTravel);
    setDeal((cur) => (cur ? { ...cur, service: Array.from(new Set([...cur.service, "Travel Quote"])) } : cur));
    loadDealActivity(dealId)
      .then((res) => { if (res.ok) setActivity(res.activity); })
      .catch(() => {});
  }

  // Deal Intake → active pipeline: claim an unowned lead (it becomes yours), or
  // approve a rep's deal (leadership).
  async function claimFromIntake() {
    if (!deal || claimBusy) return;
    setClaimBusy(true);
    const r = await claimDeal(dealId);
    setClaimBusy(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    setDeal((cur) => (cur ? { ...cur, inIntake: false, approval: "Approved", stage: r.stage, ownerIds: r.ownerIds, ownerNames: r.ownerNames } : cur));
    toast.success(r.claimed ? `It's yours — moved to ${r.stage}` : `Approved — moved to ${r.stage}`);
    onSaved?.({ intake: false, stage: r.stage, owners: r.ownerNames });
    loadDealActivity(dealId)
      .then((res) => { if (res.ok) setActivity(res.activity); })
      .catch(() => {});
  }

  function toggleAvail() {
    if (!availOpen && deal && !avail.projectName) {
      // Pre-fill from what the deal already says. The deal name is usually
      // "Client | Project", so the part after the bar is the project.
      const parts = deal.name.split("|").map((s) => s.trim()).filter(Boolean);
      const project = parts.length > 1 ? parts.slice(1).join(" | ") : deal.name;
      const contentish = deal.service.some((s) => s === "Content" || s === "Events" || s === "Influencer");
      const guessType = /\blisting\b/i.test(deal.name) ? "Standard Listing" : contentish ? "Professional Content Shoot" : "";
      setAvail((a) => ({
        ...a,
        projectName: project,
        projectType: a.projectType || guessType,
        location: a.location || deal.projectLocation || deal.property || "",
        pocName: a.pocName || deal.primaryContactName || "",
      }));
      // Then the rest from the website form's note + the linked contact (timing,
      // shoot time, email/phone, boat, refs). Only blank fields are filled, so
      // anything the rep has typed meanwhile is kept.
      setAvailPrefilling(true);
      loadAvailabilityPrefill(dealId)
        .then((r) => {
          if (!r.ok) return;
          setAvailFromForm(r.fromForm);
          setAvail((a) => {
            const next = { ...a };
            (Object.keys(r.prefill) as Array<keyof AvailabilityRequest>).forEach((k) => {
              const v = r.prefill[k];
              if (!v) return;
              const untouched = !a[k] || (k === "preferredTime" && a[k] === "No preference");
              if (untouched) next[k] = v;
            });
            return next;
          });
        })
        .catch(() => {})
        .finally(() => setAvailPrefilling(false));
    }
    setAvailOpen((o) => !o);
  }

  async function submitAvail(e: FormEvent) {
    e.preventDefault();
    if (!deal || availBusy) return;
    setAvailBusy(true);
    const r = await requestAvailability(dealId, avail);
    setAvailBusy(false);
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    toast.success("Availability request sent — production will come back with dates");
    setAvailOpen(false);
    setAvail(emptyAvail);
    setDeal((cur) => (cur ? { ...cur, availabilityStatus: "Availability requested ✓", availabilityUrl: r.projectUrl ?? cur.availabilityUrl } : cur));
  }

  // Client = the serviced community (Monday Property when a management company
  // holds the Company column, else the Company value itself). Management company
  // = the billing parent. Adding or removing one moves both columns at once so
  // the invoice Bill To and the client brand stay correct.
  function ClientParentFields() {
    if (!deal) return null;
    const hasMgmt = !!deal.property?.trim();
    const clientVal = hasMgmt ? deal.property : deal.company;
    const mgmtVal = hasMgmt ? deal.company : "";
    return (
      <>
        <Field label="Client" saving={saving === "company" || saving === "property"}>
          <ClientCombo
            value={clientVal}
            onCommit={(name) => (hasMgmt ? save("property", name, { property: name }) : save("company", name, { company: name }))}
            saveOn="blur"
            className={inputCls}
            placeholder="The property / community you service…"
          />
        </Field>
        <MgmtInput
          saving={saving}
          value={mgmtVal}
          onCommit={(raw) => {
            const nv = raw.trim();
            if (nv === mgmtVal.trim()) return;
            if (hasMgmt) {
              if (nv) save("company", nv, { company: nv });
              else saveClientParent(deal.property, ""); // remove parent: client moves back to Company
            } else if (nv) {
              saveClientParent(nv, deal.company); // add parent: client moves to Property, parent to Company
            }
          }}
        />
      </>
    );
  }

  // Activity — the deal's touch history (logged to Monday updates). Collapsible,
  // so it can sit right under the next step without pushing the rest down.
  function ActivitySection() {
    return (
      <div className="overflow-hidden rounded-xl border border-border bg-panel">
        <button
          type="button"
          onClick={() => setActivityOpen((o) => !o)}
          aria-expanded={activityOpen}
          className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground transition-colors hover:text-foreground"
        >
          <span className="flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-accent" /> Activity
            {activity && activity.length ? (
              <span className="rounded-full bg-secondary px-1.5 text-[10px] font-semibold text-muted-foreground">{activity.length}</span>
            ) : null}
          </span>
          <ChevronDown className={cn("h-4 w-4 transition-transform", activityOpen && "rotate-180")} />
        </button>
        {activityOpen ? (
          <div className="border-t border-border p-3">
            <div className="rounded-xl border border-border bg-secondary/30 p-2.5">
              <div className="mb-2 flex flex-wrap gap-1">
                {ACTIVITY_KINDS.map((k) => {
                  const Icon = ACTIVITY_ICON[k];
                  const on = logKind === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setLogKind(k)}
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                        on ? "border-accent/50 bg-accent-soft text-accent-foreground" : "border-border bg-panel text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" /> {k}
                    </button>
                  );
                })}
              </div>
              <div className="flex items-end gap-1.5">
                <textarea
                  rows={2}
                  className={cn(inputCls, "resize-none")}
                  placeholder={`Log a ${logKind.toLowerCase()}… (⌘↵ to save)`}
                  value={logNote}
                  onChange={(e) => setLogNote(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      submitLog();
                    }
                  }}
                />
                <button
                  type="button"
                  onClick={submitLog}
                  disabled={!logNote.trim() || logging}
                  aria-label="Log activity"
                  className="flex h-9 w-9 flex-none items-center justify-center rounded-lg bg-accent text-[hsl(30_25%_12%)] transition-opacity disabled:opacity-40"
                >
                  {logging ? <Loader2 className="h-4 w-4 animate-spin" /> : <CornerDownLeft className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="mt-3 space-y-3">
              {activity === null ? (
                <p className="py-2 text-center text-[12px] text-muted-foreground">Loading activity…</p>
              ) : activity.length === 0 ? (
                <p className="py-2 text-center text-[12px] text-muted-foreground">No activity yet — log the first touch above.</p>
              ) : (
                activity.map((a) => {
                  const Icon = ACTIVITY_ICON[a.kind] ?? StickyNote;
                  return (
                    <div key={a.id} className="flex gap-2.5">
                      <span className="mt-0.5 flex h-6 w-6 flex-none items-center justify-center rounded-full bg-secondary text-muted-foreground">
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="text-[12px] font-semibold text-foreground">{a.kind}</span>
                          <span className="flex-none text-[11px] text-muted-foreground">{timeAgo(a.at)}</span>
                        </div>
                        <p className="whitespace-pre-wrap break-words text-[13px] text-foreground/90">{a.note}</p>
                        <span className="text-[11px] text-muted-foreground">{a.author}</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        ) : null}
      </div>
    );
  }

  const header = deal?.property || deal?.company || deal?.name || initialName || "Deal";
  const sub = deal && deal.company && deal.company !== header ? deal.company : null;

  return (
    <div className="fixed inset-0 z-[70]" role="dialog" aria-modal="true" aria-label="Deal detail">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/45 animate-in fade-in duration-150" />
      <div
        className="absolute inset-x-0 bottom-0 max-h-[92vh] overflow-y-auto rounded-t-3xl bg-panel shadow-[0_-8px_48px_rgba(0,0,0,0.35)] animate-in fade-in slide-in-from-bottom-6 duration-200 sm:inset-y-0 sm:left-auto sm:right-0 sm:max-h-none sm:w-[440px] sm:rounded-none sm:border-l sm:border-border sm:slide-in-from-right-6"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-border bg-panel/95 px-5 py-4 backdrop-blur">
          <div className="min-w-0">
            <div className="truncate text-[16px] font-semibold text-foreground">{header}</div>
            <div className="mt-0.5 flex items-center gap-2 text-[12px] text-muted-foreground">
              {sub ? <span className="truncate">{sub}</span> : null}
              {deal ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: stageHsl(deal.stage) }} />
                  {deal.stage} · {usd(deal.value)}
                  {ageText(deal.createdAt) ? <span className="text-muted-foreground/70"> · {ageText(deal.createdAt)}</span> : null}
                </span>
              ) : null}
            </div>
          </div>
          <div className="flex flex-none items-center gap-1.5">
            {deal ? (
              <a href={deal.url} target="_blank" rel="noopener noreferrer" aria-label="Open on Monday" title="Open on Monday" className="flex h-8 w-8 items-center justify-center rounded-full border border-border text-muted-foreground transition-colors hover:text-foreground">
                <ArrowUpRight className="h-4 w-4" />
              </a>
            ) : null}
            <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-muted-foreground active:opacity-70">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        {err ? (
          <p className="px-5 py-10 text-center text-[13px] text-muted-foreground">{err}</p>
        ) : !deal ? (
          <div className="space-y-3 p-5" aria-label="Loading">
            {Array.from({ length: 7 }).map((_, i) => (
              <div key={i} className="h-11 animate-pulse rounded-lg bg-secondary" />
            ))}
          </div>
        ) : (
          <div className="space-y-4 p-5">
            {emails?.awaitingReply ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-accent/60 bg-accent-soft px-3.5 py-3">
                <AlertTriangle className="mt-0.5 h-4 w-4 flex-none text-accent-foreground" />
                <div className="min-w-0 text-[12.5px]">
                  <span className="font-semibold text-accent-foreground">Client emailed {waitText(emails.waitingHours)} ago — no reply sent yet.</span>
                  <span className="text-accent-foreground/80"> Get back to them to keep this deal warm.</span>
                </div>
              </div>
            ) : null}

            {/* Deal Intake — a new lead nobody's working yet (or a rep's deal
                waiting on approval). Claiming makes it yours and starts it. */}
            {deal.inIntake ? (
              <div className="rounded-xl border border-dashed border-accent/60 bg-accent-soft/50 p-3.5">
                <div className="flex items-start gap-2.5">
                  <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-accent/20 text-accent-foreground">
                    <Inbox className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-foreground">In Deal Intake</div>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      {deal.ownerIds.length === 0
                        ? `${deal.leadSource ? `${deal.leadSource} lead` : "New lead"}, not claimed yet. Claim it to make it yours and start it in Discovery.`
                        : canApprove
                          ? `${deal.ownerNames.join(", ")} owns this deal. Approve it into the active pipeline.`
                          : `Waiting on approval to move into the active pipeline.`}
                    </p>
                    {deal.ownerIds.length === 0 || canApprove ? (
                      <button
                        type="button"
                        onClick={claimFromIntake}
                        disabled={claimBusy}
                        className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-2 text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                      >
                        {claimBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : deal.ownerIds.length === 0 ? <Hand className="h-3.5 w-3.5" /> : <Check className="h-3.5 w-3.5" />}
                        {deal.ownerIds.length === 0 ? "Claim this deal" : "Approve into pipeline"}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            <NextStepCard step={deal.nextStep} date={deal.nextStepDate} open={!["Won", "Lost"].includes(deal.stage)} saving={saving} save={save} />

            {ActivitySection()}

            <DealProposals dealId={dealId} />

            <DealBrandIntake dealId={dealId} stage={deal.stage} onChange={onBrandIntake} />

            {/* Stage — one-tap pipeline + Won/Lost/Nurture, so a deal moves (and
                closes) without leaving the CRM. Won/Lost confirm once first. */}
            <div>
              <div className="mb-1.5 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                Stage {saving === "stage" ? <Loader2 className="h-3 w-3 animate-spin text-accent" /> : null}
              </div>
              <div className="flex gap-1">
                {PIPELINE_STAGES.map((s, i) => {
                  const curIdx = (PIPELINE_STAGES as readonly string[]).indexOf(deal.stage);
                  const active = deal.stage === s;
                  const done = (curIdx > i && curIdx !== -1) || deal.stage === "Won";
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => pickStage(s)}
                      aria-pressed={active}
                      className={cn(
                        "min-w-0 flex-1 truncate rounded-lg border px-1 py-2 text-[11px] font-semibold transition",
                        active
                          ? "border-accent bg-accent text-background shadow-panel"
                          : done
                            ? "border-accent/40 bg-accent-soft text-accent-foreground"
                            : "border-border bg-panel text-muted-foreground hover:bg-secondary"
                      )}
                    >
                      {STAGE_SHORT[s] ?? s}
                    </button>
                  );
                })}
              </div>
              <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => pickStage("Won")}
                  className={cn(
                    "inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[12px] font-semibold transition",
                    deal.stage === "Won"
                      ? "border-emerald-500 bg-emerald-500 text-white"
                      : stageArm === "Won"
                        ? "border-emerald-500 bg-emerald-500/20 text-emerald-700 dark:text-emerald-300"
                        : "border-emerald-500/40 bg-emerald-500/5 text-emerald-700 hover:bg-emerald-500/10 dark:text-emerald-300"
                  )}
                >
                  <Trophy className="h-3.5 w-3.5 flex-none" /> {deal.stage === "Won" ? "Won" : stageArm === "Won" ? "Confirm?" : "Won"}
                </button>
                <button
                  type="button"
                  onClick={() => pickStage("Lost")}
                  className={cn(
                    "inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[12px] font-semibold transition",
                    deal.stage === "Lost"
                      ? "border-rose-500 bg-rose-500 text-white"
                      : stageArm === "Lost"
                        ? "border-rose-500 bg-rose-500/20 text-rose-700 dark:text-rose-300"
                        : "border-rose-500/40 bg-rose-500/5 text-rose-600 hover:bg-rose-500/10 dark:text-rose-300"
                  )}
                >
                  <X className="h-3.5 w-3.5 flex-none" /> {deal.stage === "Lost" ? "Lost" : stageArm === "Lost" ? "Confirm?" : "Lost"}
                </button>
                <button
                  type="button"
                  onClick={() => pickStage("Nurture")}
                  className={cn(
                    "inline-flex items-center justify-center gap-1 rounded-lg border px-2 py-2 text-[12px] font-semibold transition",
                    deal.stage === "Nurture"
                      ? "border-foreground bg-foreground text-background"
                      : "border-border bg-panel text-muted-foreground hover:bg-secondary"
                  )}
                >
                  <Sprout className="h-3.5 w-3.5 flex-none" /> Nurture
                </button>
              </div>
              {stageArm ? (
                <p className="mt-1.5 text-[11px] text-amber-700 dark:text-amber-300">
                  {stageArm === "Won"
                    ? "Marking Won fires the client handoff + invoice on Monday. Tap Won again to confirm."
                    : "Tap Lost again to confirm."}
                </p>
              ) : null}
            </div>

            {/* Client handoff — the onboarding/handoff entry point, right where the
                deal was just Won. Request invoice + upload contract + start the brief. */}
            {deal.stage === "Won" ? (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/[0.06] p-3.5">
                <div className="flex items-start gap-2.5">
                  <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <Trophy className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-foreground">Client handoff &amp; onboarding</div>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">Request the invoice, upload the signed contract, and start the project brief — all from the handoff screen.</p>
                    <a
                      href={deal.handoffUrl ?? `https://briefs.surroundingsgroup.com/won/${deal.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="mt-2.5 inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-[12.5px] font-semibold text-white transition-opacity hover:opacity-90"
                    >
                      Open handoff <ArrowUpRight className="h-3.5 w-3.5" />
                    </a>
                    {!deal.handoffUrl ? (
                      <p className="mt-2 text-[11px] text-muted-foreground">Just marked Won? Give it a few seconds to build the client board, then reopen this deal for the live link.</p>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 min-[460px]:grid-cols-2">
              <SelectField label="Deal rank" field="rank" value={deal.rank} saving={saving} save={save} />
              <NumberField label="Deal value" field="value" value={deal.value} prefix="$" saving={saving} save={save} />
              <NumberField label="Close probability" field="prob" value={deal.prob} suffix="%" saving={saving} save={save} />
              <Field label="Close date" saving={saving === "close"}>
                <input className={inputCls} type="date" value={deal.closeDate ?? ""} onChange={(e) => save("close", e.target.value, { closeDate: e.target.value || null })} />
              </Field>
              <SelectField label="Deal type" field="dealType" value={deal.dealType} saving={saving} save={save} />
              <SelectField label="Lead source" field="leadSource" value={deal.leadSource} saving={saving} save={save} />
              <SelectField label="Vertical" field="vertical" value={deal.vertical} saving={saving} save={save} />
              <SelectField label="Vertical type" field="verticalType" value={deal.verticalType} saving={saving} save={save} />
              <SelectField label="Brand" field="brand" value={deal.brand} saving={saving} save={save} />
            </div>

            {deal.stage === "Lost" ? (
              <div className="rounded-xl border border-border bg-secondary/40 p-3">
                <SelectField label="Why was it lost?" field="lostReason" value={deal.lostReason} saving={saving} save={save} />
                <p className="mt-1.5 text-[11px] text-muted-foreground">Logging why deals die is how the team sees the patterns worth fixing.</p>
              </div>
            ) : null}

            <TextField label="Deal name" field="name" value={deal.name} saving={saving} save={save} />

            {ClientParentFields()}

            <Field label="Point of contact" saving={saving === "primaryContact"}>
              <ContactCombo
                value={deal.primaryContactId ? { id: deal.primaryContactId, name: deal.primaryContactName ?? "" } : null}
                onCommit={(c) => save("primaryContact", c?.id ?? "", { primaryContactId: c?.id ?? null, primaryContactName: c?.name ?? null })}
                className={inputCls}
                placeholder="Search contacts…"
              />
            </Field>
            {/* Service types — multi-select chips */}
            <Field label="Service types" saving={saving === "service"}>
              <div className="flex flex-wrap gap-1.5">
                {DEAL_OPTIONS.service.map((s) => {
                  const on = deal.service.includes(s);
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => {
                        const next = on ? deal.service.filter((x) => x !== s) : [...deal.service, s];
                        save("service", next, { service: next });
                      }}
                      className={cn(
                        "rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                        on ? "border-accent/50 bg-accent-soft text-accent-foreground" : "border-border bg-panel text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </Field>

            {/* Request travel quote — flights + lodging for the shoot, captured on
                the deal and routed to the travel owner (no more ad-hoc @mentions). */}
            <div className="rounded-xl border border-border bg-secondary/30 p-3">
              <button type="button" onClick={toggleTravel} aria-expanded={travelOpen} className="flex w-full items-center gap-2.5 text-left">
                <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg bg-accent-soft text-accent-foreground">
                  <Plane className="h-3.5 w-3.5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12.5px] font-semibold text-foreground">Request travel quote</span>
                  <span className="block text-[11px] text-muted-foreground">Flights + lodging for the shoot — logged on the deal, sent to the travel owner</span>
                </span>
                <ChevronDown className={cn("h-4 w-4 flex-none text-muted-foreground transition-transform", travelOpen && "rotate-180")} />
              </button>
              {travelOpen ? (
                <form onSubmit={submitTravel} className="mt-3 space-y-2.5">
                  <div className="grid grid-cols-1 gap-2.5 min-[460px]:grid-cols-2">
                    <Field label="Destination / vessel">
                      <input className={inputCls} value={travel.destination} onChange={(e) => setTravel((t) => ({ ...t, destination: e.target.value }))} placeholder="EVEXIAS I — Saint Thomas" />
                    </Field>
                    <Field label="Shoot date(s)">
                      <input className={inputCls} value={travel.dates} onChange={(e) => setTravel((t) => ({ ...t, dates: e.target.value }))} placeholder="Dec 12–13, 2026" />
                    </Field>
                    <Field label="Who's traveling">
                      <input className={inputCls} value={travel.travelers} onChange={(e) => setTravel((t) => ({ ...t, travelers: e.target.value }))} placeholder="2 creators" />
                    </Field>
                    <Field label="Departing from">
                      <input className={inputCls} value={travel.departFrom} onChange={(e) => setTravel((t) => ({ ...t, departFrom: e.target.value }))} placeholder="MIA / home airports" />
                    </Field>
                    <Field label="Nights before">
                      <input className={inputCls} value={travel.nightsBefore} onChange={(e) => setTravel((t) => ({ ...t, nightsBefore: e.target.value }))} placeholder="1" inputMode="numeric" />
                    </Field>
                    <Field label="Nights after">
                      <input className={inputCls} value={travel.nightsAfter} onChange={(e) => setTravel((t) => ({ ...t, nightsAfter: e.target.value }))} placeholder="1" inputMode="numeric" />
                    </Field>
                    <Field label="Onboard stay possible?">
                      <select className={inputCls} value={travel.onboard} onChange={(e) => setTravel((t) => ({ ...t, onboard: e.target.value }))}>
                        <option value="TBD">TBD with broker</option>
                        <option value="Yes">Yes</option>
                        <option value="No">No</option>
                      </select>
                    </Field>
                    <Field label="Price specifically">
                      <input className={inputCls} value={travel.toPrice} onChange={(e) => setTravel((t) => ({ ...t, toPrice: e.target.value }))} placeholder="Accommodation" />
                    </Field>
                  </div>
                  <Field label="Notes">
                    <textarea className={cn(inputCls, "min-h-[52px] resize-y")} value={travel.notes} onChange={(e) => setTravel((t) => ({ ...t, notes: e.target.value }))} placeholder="Anything the broker/client said — e.g. asking if we can stay onboard; include hotel for now." />
                  </Field>
                  <button
                    type="submit"
                    disabled={travelBusy}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-foreground px-3 py-2.5 text-[13px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    {travelBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plane className="h-4 w-4" />} Send travel request
                  </button>
                </form>
              ) : null}
            </div>

            {/* Request availability — before it's signed, ask production when the
                team could shoot it. Creates a Not Sold Yet project + brief draft
                (same flow as the Brief tool's pre-close form) and links it here. */}
            {deal.stage !== "Won" ? (
              <div className="rounded-xl border border-border bg-secondary/30 p-3">
                {deal.availabilityStatus.toLowerCase().includes("requested") ? (
                  <div className="flex items-center gap-2.5">
                    <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <CalendarSearch className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[12.5px] font-semibold text-foreground">Availability requested</span>
                      <span className="block text-[11px] text-muted-foreground">Production has it as a Not Sold Yet project and will come back with dates.</span>
                    </span>
                    {deal.availabilityUrl ? (
                      <a
                        href={deal.availabilityUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex flex-none items-center gap-1 rounded-lg border border-border bg-panel px-2.5 py-1.5 text-[11.5px] font-medium text-foreground hover:bg-secondary"
                      >
                        Open project <ArrowUpRight className="h-3 w-3" />
                      </a>
                    ) : null}
                  </div>
                ) : (
                  <>
                    <button type="button" onClick={toggleAvail} aria-expanded={availOpen} className="flex w-full items-center gap-2.5 text-left">
                      <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg bg-accent-soft text-accent-foreground">
                        <CalendarSearch className="h-3.5 w-3.5" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12.5px] font-semibold text-foreground">Request availability</span>
                        <span className="block text-[11px] text-muted-foreground">Check the team&rsquo;s dates before it&rsquo;s signed. Production gets a Not Sold Yet project.</span>
                      </span>
                      <ChevronDown className={cn("h-4 w-4 flex-none text-muted-foreground transition-transform", availOpen && "rotate-180")} />
                    </button>
                    {availOpen ? (
                      <form onSubmit={submitAvail} className="mt-3 space-y-2.5">
                        {availPrefilling ? (
                          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <Loader2 className="h-3 w-3 animate-spin" /> Filling in what the deal already has…
                          </p>
                        ) : availFromForm ? (
                          <p className="text-[11px] text-muted-foreground">Filled in from the client&rsquo;s website request. Check it and adjust anything before sending.</p>
                        ) : null}
                        <div className="grid grid-cols-1 gap-2.5 min-[460px]:grid-cols-2">
                          <Field label="Project type">
                            <select className={inputCls} value={avail.projectType} onChange={(e) => setAvail((a) => ({ ...a, projectType: e.target.value }))} required>
                              <option value="">Choose…</option>
                              {AVAIL_PROJECT_TYPES.map((o) => (
                                <option key={o} value={o}>{o}</option>
                              ))}
                            </select>
                          </Field>
                          <Field label="Project name">
                            <input className={inputCls} value={avail.projectName} onChange={(e) => setAvail((a) => ({ ...a, projectName: e.target.value }))} placeholder="Viking 54 listing shoot" required />
                          </Field>
                        </div>
                        <Field label="When are they hoping to shoot?">
                          <textarea
                            className={cn(inputCls, "min-h-[52px] resize-y")}
                            value={avail.when}
                            onChange={(e) => setAvail((a) => ({ ...a, when: e.target.value }))}
                            placeholder="Week of Jan 12, or any weekday before the boat show"
                            required
                          />
                        </Field>
                        <CreatorAvailabilityCheck
                          onAdd={(note, label) => {
                            setAvail((a) => ({
                              ...a,
                              when: a.when.trim() ? a.when : label,
                              notes: a.notes.includes(note) ? a.notes : [a.notes.trim(), note].filter(Boolean).join("\n\n"),
                            }));
                            toast.success("Added to the request");
                          }}
                        />
                        <div className="grid grid-cols-1 gap-2.5 min-[460px]:grid-cols-3">
                          <Field label="Time of day">
                            <select className={inputCls} value={avail.preferredTime} onChange={(e) => setAvail((a) => ({ ...a, preferredTime: e.target.value }))}>
                              {AVAIL_TIMES.map((o) => (
                                <option key={o} value={o}>{o}</option>
                              ))}
                            </select>
                          </Field>
                          <Field label="Duration">
                            <select className={inputCls} value={avail.duration} onChange={(e) => setAvail((a) => ({ ...a, duration: e.target.value }))}>
                              {AVAIL_DURATIONS.map((o) => (
                                <option key={o} value={o}>{o}</option>
                              ))}
                            </select>
                          </Field>
                          <Field label="Creators">
                            <select className={inputCls} value={avail.creators} onChange={(e) => setAvail((a) => ({ ...a, creators: e.target.value }))}>
                              <option value="">Not sure</option>
                              {AVAIL_CREATORS.map((o) => (
                                <option key={o} value={o}>{o}</option>
                              ))}
                            </select>
                          </Field>
                        </div>
                        <Field label="Location">
                          <input
                            className={inputCls}
                            value={avail.location}
                            onChange={(e) => setAvail((a) => ({ ...a, location: e.target.value }))}
                            placeholder="Marina, address, or city"
                            required={avail.projectType !== "Edit Request"}
                          />
                        </Field>
                        <div className="grid grid-cols-1 gap-2.5 min-[460px]:grid-cols-3">
                          <Field label="On-site contact">
                            <input className={inputCls} value={avail.pocName} onChange={(e) => setAvail((a) => ({ ...a, pocName: e.target.value }))} placeholder="From the deal's contact" />
                          </Field>
                          <Field label="Contact email">
                            <input className={inputCls} type="email" value={avail.pocEmail} onChange={(e) => setAvail((a) => ({ ...a, pocEmail: e.target.value }))} placeholder="Optional" />
                          </Field>
                          <Field label="Contact phone">
                            <input className={inputCls} type="tel" value={avail.pocPhone} onChange={(e) => setAvail((a) => ({ ...a, pocPhone: e.target.value }))} placeholder="Optional" />
                          </Field>
                        </div>
                        <Field label="Notes for production">
                          <textarea
                            className={cn(inputCls, "min-h-[52px] resize-y")}
                            value={avail.notes}
                            onChange={(e) => setAvail((a) => ({ ...a, notes: e.target.value }))}
                            placeholder="What they want shot, deliverables, anything the client said about timing"
                          />
                        </Field>
                        <p className="text-[11px] text-muted-foreground">Blank contact details are filled from the deal&rsquo;s primary contact.</p>
                        <button
                          type="submit"
                          disabled={availBusy}
                          className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-foreground px-3 py-2.5 text-[13px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-50"
                        >
                          {availBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarSearch className="h-4 w-4" />} Send availability request
                        </button>
                      </form>
                    ) : null}
                  </>
                )}
              </div>
            ) : null}

            {/* Owner (BD / AM) — editable people picker */}
            <Field label="Owner (BD / AM)" saving={saving === "owner"}>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setOwnerOpen((o) => !o)}
                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground outline-none transition-colors hover:border-foreground/30"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Users className="h-3.5 w-3.5 flex-none text-muted-foreground" />
                    <span className="truncate">{deal.ownerNames.length ? deal.ownerNames.join(", ") : <span className="text-muted-foreground">Unassigned</span>}</span>
                  </span>
                  <ChevronDown className={cn("h-4 w-4 flex-none text-muted-foreground transition-transform", ownerOpen && "rotate-180")} />
                </button>
                {ownerOpen ? (
                  <>
                    <button type="button" aria-label="Close" className="fixed inset-0 z-10 cursor-default" onClick={() => setOwnerOpen(false)} />
                    <div className="absolute left-0 right-0 z-20 mt-1 max-h-60 overflow-y-auto rounded-lg border border-border bg-panel p-1 shadow-xl">
                      {team.length === 0 ? (
                        <p className="px-2 py-3 text-center text-[12px] text-muted-foreground">Loading team…</p>
                      ) : (
                        team.map((m) => {
                          const on = deal.ownerIds.includes(m.id);
                          return (
                            <button
                              key={m.id}
                              type="button"
                              onClick={() => {
                                const nextIds = on ? deal.ownerIds.filter((x) => x !== m.id) : [...deal.ownerIds, m.id];
                                const nextNames = team.filter((x) => nextIds.includes(x.id)).map((x) => x.name);
                                save("owner", nextIds, { ownerIds: nextIds, ownerNames: nextNames });
                              }}
                              className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] text-foreground transition-colors hover:bg-secondary"
                            >
                              <span className={cn("flex h-4 w-4 flex-none items-center justify-center rounded border", on ? "border-accent bg-accent" : "border-border")}>{on ? <Check className="h-3 w-3 text-background" /> : null}</span>
                              {m.name}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </>
                ) : null}
              </div>
            </Field>

            {/* Client emails — did we reply, and are we late? (via the Gmail bridge) */}
            <div className="border-t border-border pt-4">
              <div className="mb-2 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">Client emails</div>
                {emails && !emails.awaitingReply && emails.lastOutbound ? (
                  <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                    <MailCheck className="h-3.5 w-3.5 text-accent" /> Replied {timeAgo(emails.lastOutbound)}
                  </span>
                ) : null}
              </div>

              {emailLoading ? (
                <p className="py-2 text-center text-[12px] text-muted-foreground">Checking Gmail…</p>
              ) : emailGated ? (
                <p className="rounded-lg border border-border bg-secondary/40 px-3 py-2.5 text-[12px] text-muted-foreground">Email tracking shows to the deal&apos;s owner and leadership.</p>
              ) : emails && emails.threads.length ? (
                <div className="space-y-1.5">
                  {emails.threads.map((t, i) => (
                    <div key={i} className={cn("flex items-start gap-2.5 rounded-lg border px-3 py-2", t.awaiting ? "border-accent/45 bg-accent-soft/50" : "border-border bg-panel")}>
                      <span className={cn("mt-0.5 flex h-5 w-5 flex-none items-center justify-center rounded-full", t.awaiting ? "bg-accent/20 text-accent-foreground" : "bg-secondary text-muted-foreground")}>
                        {t.awaiting ? <AlertTriangle className="h-3 w-3" /> : <Mail className="h-3 w-3" />}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-[12.5px] font-medium text-foreground">{t.subject}</span>
                          <span className="flex-none text-[11px] text-muted-foreground">{timeAgo(t.lastDate)}</span>
                        </div>
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px]">
                          <span className={t.awaiting ? "font-semibold text-accent-foreground" : "text-muted-foreground"}>
                            {t.awaiting ? `Awaiting your reply · ${waitText(t.waitingHours)}` : t.lastFromClient ? "Client wrote last" : "You replied last"}
                          </span>
                        </div>
                        {t.snippet ? <p className="mt-0.5 line-clamp-2 text-[12px] text-foreground/75">{t.snippet}</p> : null}
                      </div>
                    </div>
                  ))}
                </div>
              ) : emails && emails.configured && (emails.error === "no_client_address" || emails.error === "no_such_client") ? (
                <p className="rounded-lg border border-border bg-secondary/40 px-3 py-2.5 text-[12px] text-muted-foreground">Couldn&apos;t match this deal to a client email. Set the <span className="text-foreground">Company</span> to the client&apos;s name (as it appears in the client list) to track replies.</p>
              ) : emails && !emails.configured ? (
                <p className="rounded-lg border border-border bg-secondary/40 px-3 py-2.5 text-[12px] text-muted-foreground">Email tracking isn&apos;t connected yet.</p>
              ) : (
                <p className="py-2 text-center text-[12px] text-muted-foreground">No recent client email found.</p>
              )}
            </div>

            <p className="pt-1 text-[11px] text-muted-foreground">
              Every change saves to the Monday Deals board instantly. Setting <span className="text-foreground">Won</span> or <span className="text-foreground">Lost</span> here also fires the client-board + invoice automations.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
