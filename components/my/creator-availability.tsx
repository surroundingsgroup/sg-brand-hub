"use client";

// Creator availability grid for My Surroundings: the production team's next
// four weeks, read from the All Projects board (the sub-items its Workload view
// reads) plus time off. Tap a day to see who's open, who's shooting where,
// copy a note for a request ("Granger and Kyle look open on Thu, Dec 18. Can
// we assign one of them?") or file the project request right here.
// All four weeks show on wide screens, two at a time on laptops and tablets,
// one on phones. Data: lib/creators/availability.ts.

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Copy, ExternalLink, FilePlus2, Plane } from "lucide-react";
import { CreatorProjectRequest } from "@/components/my/creator-project-request";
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
  type Region,
  REGION_LABEL,
} from "@/lib/creators/availability-shared";
import { cn } from "@/lib/utils";

const WORKLOAD_URL = "https://nauticalnetwork.monday.com/boards/7006062832/views/151864893";

const CELL: Record<DayStatus, string> = {
  open: "bg-[#FFBD83]/45 border-[#FFBD83]/70",
  // Brand taupe: reads as "available, on standby" next to amber open without clashing.
  oncall: "bg-[#BCA988]/35 border-[#BCA988]/70",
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

const REGION_KEY = "sg.creatorAvailability.region";
const FILTERS: { value: Region | "all"; label: string }[] = [
  { value: "all", label: "All" },
  { value: "tampa", label: "Tampa" },
  { value: "south_florida", label: "South Florida" },
];

export function CreatorAvailabilityGrid({ av, today }: { av: CreatorAvailability; today: string }) {
  const firstWeekday = av.dates.find((d) => !isWeekend(d)) ?? av.dates[0];
  const [selected, setSelected] = useState<string>(av.dates.includes(today) && !isWeekend(today) ? today : firstWeekday);
  const [filter, setFilter] = useState<Region | "all">("all");
  // The week in view: phones show that week, mid-size screens the two-week
  // half it's in, wide screens all four (nothing scrolls sideways).
  const [week, setWeek] = useState<number>(Math.max(0, Math.floor(av.dates.indexOf(selected) / 7)));
  const [requesting, setRequesting] = useState(false);

  // Remember the region each person last picked (after hydration, so the
  // server render and the first browser render match).
  useEffect(() => {
    const saved = window.localStorage.getItem(REGION_KEY);
    if (saved === "tampa" || saved === "south_florida") setFilter(saved);
  }, []);
  function pick(next: Region | "all") {
    setFilter(next);
    try {
      if (next === "all") window.localStorage.removeItem(REGION_KEY);
      else window.localStorage.setItem(REGION_KEY, next);
    } catch {
      /* private mode: fine, it just won't be remembered */
    }
  }

  if (!av.ok) {
    return <p className="text-[13px] text-muted-foreground">Couldn&apos;t read the schedule from Monday right now. {av.error ? `(${av.error})` : ""}</p>;
  }

  const region = filter === "all" ? null : filter;
  const summary = summarizeDay(av, selected, region);
  const note = availabilityNote(av, [selected], region);
  const shown = av.creators.filter((c) => !region || c.region === region);
  const inHouse = shown.filter((c) => c.group === "in_house");
  const contractors = shown.filter((c) => c.group === "contractor");

  async function copyNote() {
    try {
      await navigator.clipboard.writeText(note);
      toast.success("Note copied. Paste it into the request.");
    } catch {
      toast.error("Couldn't copy.");
    }
  }

  // Columns outside what this screen size is showing.
  const weeks: string[][] = [];
  for (let i = 0; i < av.dates.length; i += 7) weeks.push(av.dates.slice(i, i + 7));
  const halves: string[][] = [];
  for (let i = 0; i < weeks.length; i += 2) halves.push(weeks.slice(i, i + 2).flat());
  const offWeek = (i: number) => {
    const k = Math.floor(i / 7);
    return cn(k !== week && "max-md:hidden", Math.floor(k / 2) !== Math.floor(week / 2) && "md:max-xl:hidden");
  };
  const short = (d: string) => dayLabel(d).split(", ")[1]; // "Dec 17"
  const rangeLabel = (w: string[]) => {
    const a = short(w[0]);
    const b = short(w[w.length - 1]);
    return a.split(" ")[0] === b.split(" ")[0] ? `${a} – ${b.split(" ")[1]}` : `${a} – ${b}`;
  };
  // Tapping a day also moves the week toggles to it.
  function selectDay(d: string) {
    setSelected(d);
    const i = av.dates.indexOf(d);
    if (i >= 0) setWeek(Math.floor(i / 7));
  }
  function showWeek(i: number) {
    setWeek(i);
    const w = weeks[i] ?? [];
    if (!w.includes(selected)) setSelected(w.find((d) => !isWeekend(d)) ?? w[0] ?? selected);
  }
  function showHalf(h: number) {
    const w = halves[h] ?? [];
    setWeek(h * 2 + (w.indexOf(selected) >= 7 ? 1 : 0));
    if (!w.includes(selected)) setSelected(w.find((d) => !isWeekend(d)) ?? w[0] ?? selected);
  }
  const pillCls = (on: boolean) =>
    cn("rounded-md px-2.5 py-1 text-[12px] font-semibold transition-colors", on ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground");

  const rowFor = (c: (typeof av.creators)[number]) => {
    const contractor = c.group === "contractor";
    const [first, ...rest] = c.name.split(" ");
    return (
      <tr key={c.name}>
        <th
          scope="row"
          className={cn(
            "py-[3px] pr-2 text-left font-semibold whitespace-nowrap md:pr-3",
            contractor ? "text-[12px] text-muted-foreground" : c.suggest ? "text-[13px] text-foreground" : "text-[13px] text-muted-foreground"
          )}
          title={c.suggest ? undefined : "Last resort: only booked days show"}
        >
          {first}
          {contractor ? <span className="ml-1 text-[10.5px] font-normal">{rest.join(" ").slice(0, 1)}.</span> : null}
          {!region && c.region === "south_florida" ? (
            <span className="ml-1.5 align-[1px] text-[9px] font-semibold uppercase tracking-[0.06em] text-muted-foreground/80" title="South Florida">
              S. FL
            </span>
          ) : null}
        </th>
        {av.dates.map((d, i) => {
          const items = c.days[d] ?? [];
          let st = statusFor(items, d);
          // A contractor's empty day says nothing about them, and a last-resort
          // creator's free days aren't offered: leave them blank.
          if ((contractor || !c.suggest) && st === "open") st = "weekend";
          const blank = st === "weekend";
          const shoots = items.filter((i) => i.kind === "shoot").length;
          const title = items.length ? items.map((i) => `${i.label}${i.time ? ` ${i.time}` : ""}${i.pending ? " (requested)" : ""}`).join(" · ") : st === "open" ? "Open" : "";
          return (
            <td key={d} className={cn("p-[3px]", offWeek(i))}>
              <button
                type="button"
                onClick={() => selectDay(d)}
                title={`${first} · ${dayLabel(d)}${title ? `: ${title}` : ""}`}
                aria-label={`${c.name}, ${dayLabel(d)}: ${title || "nothing scheduled"}`}
                className={cn(
                  "flex w-full min-w-[26px] items-center justify-center rounded-md border text-[10.5px] font-semibold transition-transform",
                  contractor ? "h-6" : "h-7",
                  !blank && "hover:scale-[1.06]",
                  CELL[st],
                  d === selected && !blank && "ring-2 ring-foreground/70 ring-offset-1 ring-offset-panel"
                )}
              >
                {st === "shoot" && shoots > 1 ? shoots : st === "travel" ? <Plane className="h-3 w-3" /> : st === "off" && items.some((i) => i.pending) ? "?" : null}
              </button>
            </td>
          );
        })}
      </tr>
    );
  };

  const sectionRow = (label: string, first = false) => (
    <tr>
      <td
        colSpan={av.dates.length + 1}
        className={cn("pb-1 text-[10px] font-semibold uppercase tracking-[0.08em] text-muted-foreground", first ? "pt-0.5" : "pt-3.5")}
      >
        {label}
      </td>
    </tr>
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Filter creators by region" className="inline-flex rounded-lg border border-border bg-background/60 p-0.5">
          {FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => pick(f.value)}
              aria-pressed={filter === f.value}
              className={cn(
                "rounded-md px-2.5 py-1 text-[12px] font-semibold transition-colors",
                filter === f.value ? "bg-foreground text-background" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
        {weeks.length > 1 ? (
          <div role="group" aria-label="Week" className="inline-flex rounded-lg border border-border bg-background/60 p-0.5 md:hidden">
            {weeks.map((w, i) => (
              <button key={w[0]} type="button" onClick={() => showWeek(i)} aria-pressed={week === i} className={pillCls(week === i)}>
                {short(w[0])}
              </button>
            ))}
          </div>
        ) : null}
        {halves.length > 1 ? (
          <div role="group" aria-label="Weeks" className="hidden rounded-lg border border-border bg-background/60 p-0.5 md:inline-flex xl:hidden">
            {halves.map((w, h) => (
              <button key={w[0]} type="button" onClick={() => showHalf(h)} aria-pressed={Math.floor(week / 2) === h} className={pillCls(Math.floor(week / 2) === h)}>
                {rangeLabel(w)}
              </button>
            ))}
          </div>
        ) : null}
        <span className="hidden text-[11px] text-muted-foreground xl:inline">Times from the creative brief</span>
      </div>

      <div className="-mx-1 overflow-x-auto px-1 pb-1 max-md:overflow-x-visible">
        <table className="w-full border-separate border-spacing-0">
          <thead>
            <tr>
              <th />
              {av.dates.map((d, i) => (
                <th key={d} className={cn("px-[3px] pb-1.5 text-center align-bottom", offWeek(i))}>
                  <button
                    type="button"
                    onClick={() => selectDay(d)}
                    className={cn(
                      "flex w-full flex-col items-center rounded-md py-0.5 leading-tight",
                      d === selected ? "bg-foreground text-background" : isWeekend(d) ? "text-muted-foreground/60" : "text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <span className="text-[9.5px] font-semibold uppercase tracking-[0.06em]">{dayNum(d) === 1 ? short(d).split(" ")[0] : dowShort(d).slice(0, 2)}</span>
                    <span className={cn("text-[12.5px] font-bold", d === today && d !== selected && "text-foreground underline decoration-[#E9A15F] decoration-2 underline-offset-2")}>
                      {dayNum(d)}
                    </span>
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {inHouse.length ? (
              <>
                {sectionRow("In-house", true)}
                {inHouse.map((c) => rowFor(c))}
              </>
            ) : null}
            {contractors.length ? (
              <>
                {sectionRow("Contractors", !inHouse.length)}
                {contractors.map((c) => rowFor(c))}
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
                  <span key={n} className="rounded-full bg-[#BCA988]/35 px-2 py-0.5 font-semibold text-foreground">
                    {n} · on call
                  </span>
                ))}
              </span>
            ) : (
              <span className="text-muted-foreground">
                {summary.weekend ? "Nobody's on call." : `No in-house creator${region ? ` in ${REGION_LABEL[region]}` : ""} is open.`}
              </span>
            )}
          </Line>
          {summary.booked.length ? (
            <Line label="Shooting">
              <ul className="space-y-0.5">
                {summary.booked.map((b) => (
                  <li key={b.name}>
                    <span className="font-semibold text-foreground">{b.name}</span>
                    {b.contractor ? <span className="ml-1 text-[10.5px] uppercase tracking-[0.06em] text-muted-foreground">contractor</span> : null}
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
          {!requesting ? (
            <button
              type="button"
              onClick={() => setRequesting(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-foreground px-3 py-2 text-[12.5px] font-semibold text-background hover:opacity-90"
            >
              <FilePlus2 className="h-3.5 w-3.5" /> Request a project
            </button>
          ) : null}
          <button
            type="button"
            onClick={copyNote}
            disabled={!note}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-panel px-3 py-2 text-[12.5px] font-semibold text-foreground hover:bg-secondary disabled:opacity-50"
          >
            <Copy className="h-3.5 w-3.5" /> Copy note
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
        {requesting ? (
          <CreatorProjectRequest av={av} date={selected} region={region} onClose={() => setRequesting(false)} />
        ) : note ? (
          <p className="mt-2 text-[11.5px] leading-snug text-muted-foreground">{note}</p>
        ) : null}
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
