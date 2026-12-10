// Creator availability: the pieces the server loader and the browser both use
// (types, the status of a creator's day, the day summary, and the note an AM
// drops into a request). No server imports here.
//
// Billy, 2026-12-10: AMs need to see which creators are open on which dates,
// so a request can say "we noticed Granger and Kyle are open that day, can we
// assign them?" The source is the All Projects board (the same sub-items its
// Workload view reads) plus approved time off. See lib/creators/availability.ts.

export type DayKind = "shoot" | "hold" | "travel" | "off" | "oncall";

export type DayItem = {
  kind: DayKind;
  /** What it is, e.g. "Bayliner Boats", "Travel to St Barts", "PTO". */
  label: string;
  /** "9:00 AM" when the board has a start time. */
  time: string | null;
  url: string | null;
  /** Time off that is requested but not approved yet. */
  pending?: boolean;
};

export type CreatorGroup = "in_house" | "contractor";
export type Region = "tampa" | "south_florida";

/**
 * Who shows on the grid (Billy, 2026-12-10). In-house creators are the focus:
 * an empty day counts as open. Contractors are used less; they show in their
 * own section, and only their booked days say anything. Names match Monday's
 * Deliverable Owner names. Anyone else on a shoot is left off.
 */
export const CREATOR_ROSTER: { name: string; group: CreatorGroup; region: Region; suggest?: false }[] = [
  { name: "Austin Tompkins", group: "in_house", region: "tampa" },
  // Last resort only (Billy, 2026-12-10): his shoots show, his free days don't,
  // and he's never named as open or on call in a suggestion.
  { name: "Billy Pavlock", group: "in_house", region: "tampa", suggest: false },
  { name: "Granger Smith", group: "in_house", region: "tampa" },
  { name: "Kyle Daniels", group: "in_house", region: "tampa" },
  { name: "Nick Nunez", group: "in_house", region: "south_florida" },
  { name: "Andre Gonzalez", group: "contractor", region: "south_florida" },
  { name: "Evan Naquin", group: "contractor", region: "south_florida" },
  { name: "Justin Roseman", group: "contractor", region: "tampa" },
  { name: "Dmytro Baumann", group: "contractor", region: "tampa" },
];

export const REGION_LABEL: Record<Region, string> = { tampa: "Tampa", south_florida: "South Florida" };

export type CreatorRow = {
  name: string;
  group: CreatorGroup;
  region: Region;
  /** False: never suggested (blank free days, left out of "open" and the note). */
  suggest: boolean;
  days: Record<string, DayItem[]>;
};

export type CreatorAvailability = {
  ok: boolean;
  error?: string;
  /** YYYY-MM-DD, Eastern. */
  dates: string[];
  creators: CreatorRow[];
  /** Shoots on the board with no creator on them yet, by date. */
  unassigned: Record<string, DayItem[]>;
  generatedAt: string;
};

export type DayStatus = "open" | "oncall" | "hold" | "shoot" | "travel" | "off" | "weekend";

const PRECEDENCE: DayKind[] = ["off", "travel", "shoot", "hold", "oncall"];

export function isWeekend(date: string): boolean {
  const d = new Date(`${date}T12:00:00Z`).getUTCDay();
  return d === 0 || d === 6;
}

export function statusFor(items: DayItem[] | undefined, date: string): DayStatus {
  const list = items ?? [];
  for (const k of PRECEDENCE) {
    if (list.some((i) => i.kind === k && !i.pending)) return k;
  }
  if (list.some((i) => i.kind === "off" && i.pending)) return "off";
  return isWeekend(date) ? "weekend" : "open";
}

const DOW = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Thu, Dec 18" — from the date string alone, so server and browser agree. */
export function dayLabel(date: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  return `${DOW[d.getUTCDay()]}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
}
export function dowShort(date: string): string {
  return DOW[new Date(`${date}T12:00:00Z`).getUTCDay()];
}
export function dayNum(date: string): number {
  return new Date(`${date}T12:00:00Z`).getUTCDate();
}

export const firstName = (s: string) => s.trim().split(/\s+/)[0] ?? s;

/** "Granger, Kyle and Nick" */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export type DaySummary = {
  date: string;
  weekend: boolean;
  open: string[];
  onCall: string[];
  booked: { name: string; contractor: boolean; items: DayItem[] }[];
  holds: { name: string; items: DayItem[] }[];
  travel: { name: string; items: DayItem[] }[];
  off: { name: string; pending: boolean; label: string }[];
  unassigned: DayItem[];
};

/** `region` narrows it to Tampa or South Florida creators; leave it out for everyone. */
export function summarizeDay(av: CreatorAvailability, date: string, region?: Region | null): DaySummary {
  const s: DaySummary = { date, weekend: isWeekend(date), open: [], onCall: [], booked: [], holds: [], travel: [], off: [], unassigned: av.unassigned[date] ?? [] };
  for (const c of av.creators) {
    if (region && c.region !== region) continue;
    const items = c.days[date] ?? [];
    const st = statusFor(items, date);
    if (st === "off") {
      const o = items.find((i) => i.kind === "off")!;
      s.off.push({ name: c.name, pending: !!o.pending, label: o.label });
      continue;
    }
    if (st === "travel") {
      s.travel.push({ name: c.name, items: items.filter((i) => i.kind === "travel") });
      continue;
    }
    if (st === "shoot") {
      s.booked.push({ name: c.name, contractor: c.group === "contractor", items: items.filter((i) => i.kind === "shoot") });
      continue;
    }
    if (st === "hold") {
      s.holds.push({ name: c.name, items: items.filter((i) => i.kind === "hold") });
      continue;
    }
    // A contractor's empty day says nothing about them, and a last-resort
    // creator is never suggested.
    if (c.group === "contractor" || !c.suggest) continue;
    if (st === "oncall") s.onCall.push(c.name);
    else if (st === "open") s.open.push(c.name);
  }
  return s;
}

/** Who is free that day for a request: open on a weekday, plus whoever is on call. */
export function availableOn(av: CreatorAvailability, date: string, region?: Region | null): string[] {
  const s = summarizeDay(av, date, region);
  return [...s.open, ...s.onCall];
}

/** The next weekday after `date` (inside the loaded range) with someone open. */
export function nextOpenDay(av: CreatorAvailability, date: string, region?: Region | null): { date: string; names: string[] } | null {
  for (const d of av.dates) {
    if (d <= date || isWeekend(d)) continue;
    const names = availableOn(av, d, region);
    if (names.length) return { date: d, names };
  }
  return null;
}

/**
 * The line an AM drops into a request, e.g.
 *   "Creator availability (from Surroundings): Granger Smith and Kyle Daniels
 *    look open on Thu, Dec 18. Can we assign them?"
 */
export function availabilityNote(av: CreatorAvailability, dates: string[], region?: Region | null): string {
  const lines: string[] = [];
  for (const date of dates) {
    if (!av.dates.includes(date)) continue;
    const s = summarizeDay(av, date, region);
    const label = dayLabel(date);
    const where = region ? `${REGION_LABEL[region]} ` : "";
    const onCall = s.onCall.length ? `${joinNames(s.onCall)} ${s.onCall.length === 1 ? "is" : "are"} on call` : "";
    if (s.open.length) {
      const who = joinNames(s.open);
      lines.push(`${who} ${s.open.length === 1 ? "looks" : "look"} open on ${label}${onCall ? ` (${onCall})` : ""}. Can we assign ${s.open.length + s.onCall.length === 1 ? "them" : "one of them"}?`);
    } else if (onCall) {
      lines.push(`${onCall} on ${label}. Can we assign ${s.onCall.length === 1 ? "them" : "one of them"}?`);
    } else {
      const next = nextOpenDay(av, date, region);
      lines.push(
        next
          ? `Every ${where}creator looks booked or out on ${label}. Closest open day: ${dayLabel(next.date)} (${joinNames(next.names.map(firstName))}).`
          : `Every ${where}creator looks booked or out on ${label}.`
      );
    }
  }
  if (!lines.length) return "";
  return `Creator availability (from Surroundings): ${lines.join(" ")}`;
}
