"use client";

// "Who's open?" for an availability request: pick a date, see which creators
// are open, shooting or off that day, and add the note to the request
// ("Granger Smith and Kyle Daniels look open on Thu, Dec 18. Can we assign one
// of them?"). Reads /api/creators/availability?dates=… (lib/creators).

import { useEffect, useState } from "react";
import { CalendarSearch, Loader2, Plus } from "lucide-react";
import { firstName, type DaySummary } from "@/lib/creators/availability-shared";
import { cn } from "@/lib/utils";

type Checked = { date: string; label: string; summary: DaySummary };

export function CreatorAvailabilityCheck({
  onAdd,
  className,
}: {
  /** Add the note (and the day, e.g. "Thu, Dec 18") to the request. */
  onAdd: (note: string, dayLabel: string) => void;
  className?: string;
}) {
  const [date, setDate] = useState("");
  const [result, setResult] = useState<{ checked: Checked[]; note: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setResult(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    fetch(`/api/creators/availability?dates=${date}`, { cache: "no-store" })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string; checked?: Checked[]; note?: string };
        if (!alive) return;
        if (!r.ok || !j.ok) setError(j.error ?? "Couldn't read the schedule.");
        else setResult({ checked: j.checked ?? [], note: j.note ?? "" });
      })
      .catch(() => alive && setError("Couldn't reach the schedule."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [date]);

  const day = result?.checked[0];
  const s = day?.summary;
  const open = s ? [...s.open, ...s.onCall] : [];

  return (
    <div className={cn("rounded-lg border border-dashed border-border bg-panel/70 p-2.5", className)}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold text-foreground">
          <CalendarSearch className="h-3.5 w-3.5 text-muted-foreground" /> Who&rsquo;s open?
        </span>
        <input
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          aria-label="Check creator availability on a date"
          className="rounded-md border border-border bg-background px-2 py-1 text-[12px] text-foreground focus:outline-none focus:ring-1 focus:ring-ring"
        />
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground" /> : null}
      </div>

      {error ? <p className="mt-1.5 text-[11.5px] text-muted-foreground">{error}</p> : null}

      {s && day && !loading ? (
        <div className="mt-2 space-y-1 text-[12px] leading-snug">
          <p>
            <span className="font-semibold text-foreground">{day.label}: </span>
            {open.length ? (
              <span className="text-foreground">
                {open.join(", ")} {open.length === 1 ? "is" : "are"} open
                {s.onCall.length ? ` (${s.onCall.map(firstName).join(", ")} on call)` : ""}.
              </span>
            ) : (
              <span className="text-muted-foreground">nobody on the production team is open.</span>
            )}
          </p>
          {s.booked.length || s.off.length || s.travel.length || s.holds.length ? (
            <p className="text-muted-foreground">
              {[
                ...s.booked.map((b) => `${firstName(b.name)} shooting ${b.items.map((i) => i.label).join(", ")}`),
                ...s.holds.map((h) => `${firstName(h.name)} on hold (${h.items.map((i) => i.label).join(", ")})`),
                ...s.travel.map((t) => `${firstName(t.name)} traveling`),
                ...s.off.map((o) => `${firstName(o.name)} off${o.pending ? " (requested)" : ""}`),
              ].join(" · ")}
            </p>
          ) : null}
          {result?.note ? (
            <button
              type="button"
              onClick={() => onAdd(result.note, day.label)}
              className="mt-1 inline-flex items-center gap-1 rounded-md border border-border bg-background px-2 py-1 text-[11.5px] font-semibold text-foreground hover:bg-secondary"
            >
              <Plus className="h-3 w-3" /> Add to the request
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
