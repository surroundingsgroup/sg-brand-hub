"use client";

// Next step card + Activity feed for a CRM record's drawer. Same look as the
// deal drawer's; the record's Monday updates are the feed, and each logged
// touch is signed with the rep's name (see lib/monday/pipeline-board.ts).

import { useEffect, useState } from "react";
import { Phone, Mail, CalendarDays, MessageSquare, StickyNote, Clock, ChevronDown, CornerDownLeft, Footprints, Loader2 } from "lucide-react";
import { ACTIVITY_KINDS, type ActivityKind, type DealActivity } from "@/lib/monday/pipeline-board";
import { cn } from "@/lib/utils";

const inputCls = "w-full rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground outline-none transition-colors focus:border-foreground/45";

const ICON: Record<ActivityKind, typeof Phone> = { Call: Phone, Email: Mail, Meeting: CalendarDays, Text: MessageSquare, Note: StickyNote };

export function todayET(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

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
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });
}

/** What's the next move, and when. Amber when it's missing or overdue. */
export function NextStepCard({
  step,
  date,
  open,
  saving,
  onSaveStep,
  onSaveDate,
  placeholder = "What's the next move? (e.g. Follow up after the boat show)",
}: {
  step: string;
  date: string | null;
  open: boolean;
  saving: boolean;
  onSaveStep: (v: string) => void;
  onSaveDate: (v: string | null) => void;
  placeholder?: string;
}) {
  const [v, setV] = useState(step);
  useEffect(() => setV(step), [step]);
  const today = todayET();
  const overdue = !!date && date < today && open;
  const missing = open && !step.trim();
  return (
    <div className={cn("rounded-xl border p-3 transition-colors", overdue || missing ? "border-accent/55 bg-accent-soft/60" : "border-border bg-panel")}>
      <div className="mb-1.5 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
          <Footprints className="h-3.5 w-3.5 text-accent" /> Next step
          {saving ? <Loader2 className="h-3 w-3 animate-spin text-accent" /> : null}
        </div>
        {overdue ? <span className="text-[10px] font-semibold uppercase tracking-wide text-accent-foreground">Overdue</span> : null}
      </div>
      <textarea
        rows={2}
        className={cn(inputCls, "resize-none")}
        placeholder={missing ? placeholder : "Next move…"}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => v.trim() !== step && onSaveStep(v.trim())}
      />
      <div className="mt-2 flex items-center gap-2">
        <span className="text-[11px] text-muted-foreground">Due</span>
        <input
          type="date"
          className={cn(inputCls, "h-8 w-auto flex-1 py-1 text-[12px]", overdue && "border-accent/55 text-accent-foreground")}
          value={date ?? ""}
          onChange={(e) => onSaveDate(e.target.value || null)}
        />
        {!date ? (
          <button type="button" onClick={() => onSaveDate(today)} className="whitespace-nowrap rounded-md border border-border px-2 py-1 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground">
            Today
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** The record's touch history with a composer on top. onLog resolves true when saved. */
export function ActivityFeed({
  activity,
  onLog,
  defaultOpen = false,
  emptyText = "No activity yet. Log the first touch above.",
}: {
  activity: DealActivity[] | null;
  onLog: (kind: ActivityKind, note: string) => Promise<boolean>;
  defaultOpen?: boolean;
  emptyText?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [kind, setKind] = useState<ActivityKind>("Note");
  const [note, setNote] = useState("");
  const [logging, setLogging] = useState(false);

  async function submit() {
    const text = note.trim();
    if (!text || logging) return;
    setLogging(true);
    const ok = await onLog(kind, text);
    setLogging(false);
    if (ok) setNote("");
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-panel">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground transition-colors hover:text-foreground"
      >
        <span className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-accent" /> Activity
          {activity && activity.length ? <span className="rounded-full bg-secondary px-1.5 text-[10px] font-semibold text-muted-foreground">{activity.length}</span> : null}
        </span>
        <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
      </button>
      {open ? (
        <div className="border-t border-border p-3">
          <div className="rounded-xl border border-border bg-secondary/30 p-2.5">
            <div className="mb-2 flex flex-wrap gap-1">
              {ACTIVITY_KINDS.map((k) => {
                const Icon = ICON[k];
                return (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setKind(k)}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors",
                      kind === k ? "border-accent/50 bg-accent-soft text-accent-foreground" : "border-border bg-panel text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" /> {k}
                  </button>
                );
              })}
            </div>
            <div className="flex items-end gap-1.5">
              <textarea
                rows={3}
                className={cn(inputCls, "resize-none")}
                placeholder={kind === "Note" ? "Add an update… (⌘↵ to save)" : `Log a ${kind.toLowerCase()}… (⌘↵ to save)`}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                    e.preventDefault();
                    submit();
                  }
                }}
              />
              <button
                type="button"
                onClick={submit}
                disabled={!note.trim() || logging}
                aria-label="Save to activity"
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
              <p className="py-2 text-center text-[12px] text-muted-foreground">{emptyText}</p>
            ) : (
              activity.map((a) => {
                const Icon = ICON[a.kind] ?? StickyNote;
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
