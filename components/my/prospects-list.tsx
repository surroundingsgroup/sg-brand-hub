"use client";

// Prospects list — searchable / filterable directory of leads that haven't
// become deals yet. Tap a row to open the drawer (edit inline, convert to deal).

import { useEffect, useMemo, useState } from "react";
import { Search, Check, Plus, X } from "lucide-react";
import { ProspectDrawer } from "@/components/my/prospect-drawer";
import { NewDealWidget, type CreatedRecord } from "@/components/my/new-deal-widget";
import { PROSPECT_OPTIONS, type ProspectRow } from "@/lib/monday/prospects";
import { cn } from "@/lib/utils";

const STATUS_TONE: Record<string, string> = {
  "New Prospect": "bg-[hsl(210_40%_94%)] text-[hsl(210_45%_32%)] dark:bg-[hsl(210_40%_20%)] dark:text-[hsl(210_45%_78%)]",
  "Attempted to Engage": "bg-[hsl(42_60%_92%)] text-[hsl(38_55%_32%)] dark:bg-[hsl(40_45%_20%)] dark:text-[hsl(42_70%_75%)]",
  Engaged: "bg-accent-soft text-accent-foreground",
  "Meeting Set": "bg-[hsl(150_40%_92%)] text-[hsl(150_45%_28%)] dark:bg-[hsl(150_35%_18%)] dark:text-[hsl(150_45%_72%)]",
  "Proposal Sent": "bg-[hsl(265_40%_93%)] text-[hsl(265_40%_38%)] dark:bg-[hsl(265_35%_22%)] dark:text-[hsl(265_45%_80%)]",
  Unqualified: "bg-secondary text-muted-foreground",
  CLOSED: "bg-secondary text-muted-foreground line-through",
};

function fmtDate(d: string | null): string {
  if (!d) return "—";
  const dt = new Date(d + "T00:00:00");
  if (Number.isNaN(dt.getTime())) return d;
  return dt.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function daysSince(d: string | null): number | null {
  if (!d) return null;
  const dt = new Date(d + "T00:00:00").getTime();
  if (Number.isNaN(dt)) return null;
  return Math.floor((Date.now() - dt) / 86400000);
}

export function ProspectsList({ initial }: { initial: ProspectRow[]; boardUrl?: string }) {
  const [rows, setRows] = useState<ProspectRow[]>(initial);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<string>("");
  const [open, setOpen] = useState<ProspectRow | null>(null);
  const [addOpen, setAddOpen] = useState(false);

  const ACTIVE = ["New Prospect", "Attempted to Engage", "Engaged", "Meeting Set", "Proposal Sent"];

  const counts = useMemo(() => {
    const live = rows.filter((r) => !r.converted);
    return {
      all: rows.length,
      active: live.filter((r) => ACTIVE.includes(r.status)).length,
      meetingSet: live.filter((r) => r.status === "Meeting Set").length,
      stale: live.filter((r) => ACTIVE.includes(r.status) && (daysSince(r.lastTouch) ?? 0) >= 14).length,
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (status === "__active" && (!ACTIVE.includes(r.status) || r.converted)) return false;
      if (status === "__stale" && !(ACTIVE.includes(r.status) && !r.converted && (daysSince(r.lastTouch) ?? 0) >= 14)) return false;
      if (status && !status.startsWith("__") && r.status !== status) return false;
      if (needle) {
        const hay = `${r.company} ${r.contactName} ${r.owner} ${r.vertical} ${r.type}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, q, status]);

  function patchRow(id: string, patch: Partial<ProspectRow>) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  return (
    <div>
      {/* Summary chips */}
      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { k: "", label: "All", n: counts.all },
          { k: "__active", label: "Active", n: counts.active },
          { k: "Meeting Set", label: "Meetings set", n: counts.meetingSet },
          { k: "__stale", label: "Stale 14d+", n: counts.stale },
        ].map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={() => setStatus(c.k)}
            className={cn(
              "rounded-xl border px-3 py-2.5 text-left transition-colors",
              status === c.k ? "border-foreground/40 bg-secondary" : "border-border bg-panel hover:bg-secondary/60"
            )}
          >
            <div className="text-[11px] font-medium uppercase tracking-[0.06em] text-muted-foreground">{c.label}</div>
            <div className="mt-0.5 text-[20px] font-semibold tabular-nums text-foreground">{c.n}</div>
          </button>
        ))}
      </div>

      {/* Controls */}
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative w-full min-w-0 sm:w-auto sm:flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search company, contact, owner…"
            className="w-full rounded-lg border border-border bg-panel py-2 pl-9 pr-3 text-[13px] text-foreground outline-none transition-colors focus:border-foreground/40"
          />
        </div>
        <select
          value={status.startsWith("__") ? "" : status}
          onChange={(e) => setStatus(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-border bg-panel px-3 py-2 text-[13px] text-foreground outline-none focus:border-foreground/40 sm:flex-none"
        >
          <option value="">All statuses</option>
          {PROSPECT_OPTIONS.status.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => setAddOpen(true)}
          className="inline-flex items-center gap-1 rounded-lg bg-foreground px-3 py-2 text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" /> New
        </button>
      </div>

      <div className="mb-2 text-[12px] text-muted-foreground">
        {visible.length} {visible.length === 1 ? "prospect" : "prospects"}
      </div>

      {/* List */}
      {visible.length === 0 ? (
        <div className="panel p-8 text-center text-[14px] text-muted-foreground">No prospects match.</div>
      ) : (
        <ul className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-panel">
          {visible.map((r) => {
            const d = daysSince(r.lastTouch);
            const stale = !r.converted && ACTIVE.includes(r.status) && (d ?? 0) >= 14;
            return (
              <li key={r.id}>
                <button
                  type="button"
                  onClick={() => setOpen(r)}
                  className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-secondary/60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-[14px] font-semibold text-foreground">{r.company || "Untitled"}</span>
                      {r.converted ? (
                        <span className="inline-flex flex-none items-center gap-0.5 rounded-full bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent-foreground">
                          <Check className="h-2.5 w-2.5" /> Deal
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1.5 text-[12px] text-muted-foreground">
                      <span className="truncate">{r.contactName || "No contact"}</span>
                      {r.vertical ? <span className="flex-none">· {r.vertical}</span> : null}
                    </div>
                  </div>
                  <div className="flex flex-none flex-col items-end gap-1">
                    <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", STATUS_TONE[r.status] ?? "bg-secondary text-muted-foreground")}>{r.status || "—"}</span>
                    <span className={cn("text-[11px] tabular-nums", stale ? "font-medium text-[hsl(8_70%_52%)] dark:text-[hsl(8_75%_66%)]" : "text-muted-foreground")}>
                      {r.lastTouch ? `${fmtDate(r.lastTouch)}${d != null ? ` · ${d}d` : ""}` : "No touch"}
                    </span>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {open ? (
        <ProspectDrawer
          prospectId={open.id}
          initialName={open.company}
          onClose={() => setOpen(null)}
          onConverted={(id) => patchRow(id, { converted: true })}
        />
      ) : null}

      {addOpen ? (
        <AddProspectDialog
          onClose={() => setAddOpen(false)}
          onCreated={(r) =>
            setRows((rs) => [
              {
                id: r.id ?? `new-${Date.now()}`,
                company: r.name,
                contactName: r.contactName,
                status: r.status,
                lastTouch: null,
                type: r.companyType,
                vertical: r.vertical,
                owner: r.ownerName ?? "",
                converted: false,
              },
              ...rs,
            ])
          }
        />
      ) : null}
    </div>
  );
}

// The same New prospect form as My Surroundings → New deal (scan a card or
// screenshot, paste an image, client lookup), in a dialog over the list.
function AddProspectDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (r: CreatedRecord) => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-[75] flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label="New prospect">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/50 animate-in fade-in duration-150" />
      <div className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-panel px-5 pb-6 pt-4 shadow-[0_-8px_48px_rgba(0,0,0,0.4)] animate-in fade-in slide-in-from-bottom-6 duration-200 sm:max-w-[640px] sm:rounded-2xl sm:border sm:border-border sm:slide-in-from-bottom-2">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[16px] font-semibold text-foreground">New prospect</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="flex h-8 w-8 items-center justify-center rounded-full bg-secondary text-muted-foreground active:opacity-70">
            <X className="h-4 w-4" />
          </button>
        </div>
        <NewDealWidget initialMode="prospect" lockMode onCreated={onCreated} onClose={onClose} />
      </div>
    </div>
  );
}
