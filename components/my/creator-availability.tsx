"use client";

// Creator availability grid for My Surroundings: the production team's next
// two weeks, read from the All Projects board (the sub-items its Workload view
// reads) plus time off. Tap a day to see who's open, who's shooting where,
// and copy a note for a request ("Granger and Kyle look open on Thu, Dec 18.
// Can we assign one of them?"). Data: lib/creators/availability.ts.

import { useState } from "react";
import { toast } from "sonner";
import { Copy, ExternalLink, Plane } from "lucide-react";
import {
  availabilityNote,
  dayLabel,
  dayNum,
  dowShort,
  firstName,
  isWeekend,
  statusFor,
  summarizeDay,
  type CreatorAvailability,
  type DayStatus,
} from "@/lib/creators/availability-shared";
import { cn } from "@/lib/utils";

const WORKLOAD_URL = "https://nauticalnetwork.monday.com/boards/7006062832/views/151864893";

const CELL: Record<DayStatus, string> = {
  open: "bg-[#FFBD83]/45 border-[#FFBD83]/70",
  oncall: "bg-[#FFBD83]/20 border-[#E9A15F] border-[1.5px]",
  shoot: "bg-foreground border-foreground text-background",
  hold: "border-foreground/60 border-dashed bg-transparent text-foreground/70",
  travel: "bg-foreground/55 border-transparent text-background",
  off: "border-border bg-[repeating-linear-gradient(135deg,hsl(var(--muted))_0_3px,transparent_3px_6px)] text-muted-foreground",
  weekend: "border-transparent bg-transparent",
};

const LEGEND: { s: DayStatus; label: string }[] = [
  { s: "open", label: "Open" },
  { s: "shoot", label: "Shooting" },
  { s: "hold", label: "Hold" },
  { s: "travel", label: "Travel" },
  { s: "off", label: "Off" },
  { s: "oncall", label: "On call" },
];

export function CreatorAvailabilityGrid({ av, today }: { av: CreatorAvailability; today: string }) {
  const firstWeekday = av.dates.find((d) => !isWeekend(d)) ?? av.dates[0];
  const [selected, setSelected] = useState<string>(av.dates.includes(today) && !isWeekend(today) ? today : firstWeekday);

  if (!av.ok) {
    return <p className="text-[13px] text-muted-foreground">Couldn&apos;t read the schedule from Monday right now. {av.error ? `(${av.error})` : ""}</p>;
  }

  const summary = summarizeDay(av, selected);
  const note = availabilityNote(av, [selected]);
  const core = av.creators.filter((c) => c.core);
  const others = av.creators.filter((c) => !c.core);

  async function copyNote() {
    try {
      await navigator.clipboard.writeText(note);
      toast.success("Note copied. Paste it into the request.");
    } catch {
      toast.error("Couldn't copy.");
    }
  }

  const rowFor = (c: (typeof av.creators)[number], muted = false) => (
    <tr key={c.name}>
      <th
        scope="row"
        className={cn(
          "sticky left-0 z-10 bg-panel py-1 pr-3 text-left text-[12.5px] font-semibold whitespace-nowrap",
          muted ? "text-muted-foreground" : "text-foreground"
        )}
      >
        {firstName(c.name)}
        {muted ? <span className="ml-1 text-[10.5px] font-normal">{c.name.split(" ").slice(1).join(" ").slice(0, 1)}.</span> : null}
      </th>
      {av.dates.map((d) => {
        const items = c.days[d] ?? [];
        let st = statusFor(items, d);
        // Freelancers and leadership: an empty day says nothing about them.
        if (!c.core && (st === "open" || st === "weekend")) st = "weekend";
        const shoots = items.filter((i) => i.kind === "shoot").length;
        const title = items.length ? items.map((i) => `${i.label}${i.time ? ` ${i.time}` : ""}${i.pending ? " (requested)" : ""}`).join(" · ") : st === "open" ? "Open" : "";
        return (
          <td key={d} className="p-[3px]">
            <button
              type="button"
              onClick={() => setSelected(d)}
              title={`${firstName(c.name)} · ${dayLabel(d)}${title ? `: ${title}` : ""}`}
              aria-label={`${c.name}, ${dayLabel(d)}: ${title || "nothing scheduled"}`}
              className={cn(
                "flex h-7 w-full min-w-[30px] items-center justify-center rounded-md border text-[10.5px] font-semibold transition-transform hover:scale-[1.06]",
                CELL[st],
                d === selected && (st === "weekend" ? "bg-foreground/[0.05]" : "ring-2 ring-foreground/70 ring-offset-1 ring-offset-panel")
              )}
            >
              {st === "shoot" && shoots > 1 ? shoots : st === "travel" ? <Plane className="h-3 w-3" /> : st === "off" && items.some((i) => i.pending) ? "?" : null}
            </button>
          </td>
        );
      })}
    </tr>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="-mx-1 overflow-x-auto px-1 pb-1">
        <table className="w-full border-separate border-spacing-0">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 bg-panel" />
              {av.dates.map((d) => (
                <th key={d} className="px-[3px] pb-1.5 text-center align-bottom">
                  <button
                    type="button"
                    onClick={() => setSelected(d)}
                    className={cn(
                      "flex w-full flex-col items-center rounded-md py-0.5 leading-tight",
                      d === selected ? "bg-foreground text-background" : isWeekend(d) ? "text-muted-foreground/60" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <span className="text-[9.5px] font-semibold uppercase tracking-[0.06em]">{dowShort(d).slice(0, 2)}</span>
                    <span className={cn("text-[12.5px] font-bold", d === today && d !== selected && "text-foreground underline decoration-[#E9A15F] decoration-2 underline-offset-2")}>
                      {dayNum(d)}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {core.map((c) => rowFor(c))}
            {others.length ? (
              <>
                <tr>
                  <td colSpan={av.dates.length + 1} className="pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                    Also on shoots
                  </td>
                </tr>
                {others.map((c) => rowFor(c, true))}
              </>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
        {LEGEND.map((l) => (
          <span key={l.s} className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <span className={cn("inline-block h-3 w-3.5 rounded-[3px] border", CELL[l.s])} />
            {l.label}
          </span>
        ))}
      </div>

      {/* The selected day */}
      <div className="rounded-xl border border-border bg-background/60 p-3.5 md:p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 className="text-[15px] font-bold tracking-tight text-foreground">{dayLabel(selected)}</h3>
          {summary.weekend ? <span className="text-[11px] text-muted-foreground">Weekend</span> : null}
        </div>

        <dl className="mt-2.5 space-y-2 text-[12.5px]">
          <Line label="Open">
            {summary.open.length || summary.onCall.length ? (
              <span className="flex flex-wrap gap-1.5">
                {summary.open.map((n) => (
                  <span key={n} className="rounded-full bg-[#FFBD83]/45 px-2 py-0.5 font-semibold text-foreground">
                    {n}
                  </span>
                ))}
                {summary.onCall.map((n) => (
                  <span key={n} className="rounded-full border border-[#E9A15F] px-2 py-0.5 font-semibold text-foreground">
                    {n} · on call
                  </span>
                ))}
              </span>
            ) : (
              <span className="text-muted-foreground">{summary.weekend ? "Nobody's on call." : "Nobody on the production team is open."}</span>
            )}
          </Line>
          {summary.booked.length ? (
            <Line label="Shooting">
              <ul className="space-y-0.5">
                {summary.booked.map((b) => (
                  <li key={b.name}>
                    <span className="font-semibold text-foreground">{b.name}</span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {b.items.map((i) => `${i.label}${i.time ? ` ${i.time}` : ""}`).join("; ")}
                    </span>
                  </li>
                ))}
              </ul>
            </Line>
          ) : null}
          {summary.holds.length ? (
            <Line label="On hold">
              {summary.holds.map((h) => `${h.name} (${h.items.map((i) => i.label).join(", ")})`).join("; ")}
            </Line>
          ) : null}
          {summary.travel.length ? (
            <Line label="Traveling">
              {summary.travel.map((t) => `${t.name} (${t.items.map((i) => i.label).join(", ")})`).join("; ")}
            </Line>
          ) : null}
          {summary.off.length ? (
            <Line label="Off">{summary.off.map((o) => `${o.name}${o.pending ? " (requested, not approved yet)" : ` (${o.label})`}`).join("; ")}</Line>
          ) : null}
          {summary.unassigned.length ? (
            <Line label="No creator yet">
              {summary.unassigned.map((u) => `${u.label}${u.time ? ` ${u.time}` : ""}`).join("; ")}
            </Line>
          ) : null}
        </dl>

        <div className="mt-3.5 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
          <button
            type="button"
            onClick={copyNote}
            disabled={!note}
            className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-2 text-[12.5px] font-semibold text-background hover:opacity-90 disabled:opacity-50"
          >
            <Copy className="h-3.5 w-3.5" /> Copy note for a request
          </button>
          <a
            href={WORKLOAD_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            Workload on Monday <ExternalLink className="h-3 w-3" />
          </a>
        </div>
        {note ? <p className="mt-2 text-[11.5px] leading-snug text-muted-foreground">{note}</p> : null}
      </div>
    </div>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[92px_minmax(0,1fr)] gap-2">
      <dt className="pt-0.5 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-foreground">{children}</dd>
    </div>
  );
}
