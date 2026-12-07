// Dates for Company updates (team_events), always in Eastern time, the
// team's clock. Safe to use on the server and in the browser.
//
// An all-day item is stored as 00:00 to 23:59 Eastern (on one day, or across
// several). An item drops off Company updates once it is over: at its end
// time, at the end of its last day when all-day, or an hour after it starts
// when it has no end.

export const TEAM_TZ = "America/New_York";

export type TeamEventTimes = { starts_at: string; ends_at: string | null };

/** Hours Eastern is behind UTC on a date (5 in winter, 4 in summer). */
function etOffsetHours(date: string): number {
  const noon = new Date(`${date}T12:00:00Z`);
  const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: TEAM_TZ, hour: "numeric", hourCycle: "h23" }).format(noon));
  return 12 - h;
}

/** "2026-12-18" + "17:30" (Eastern) -> ISO timestamp. */
export function etIso(date: string, time = "00:00"): string {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh + etOffsetHours(date), mm)).toISOString();
}

/** ISO -> "2026-12-18" in Eastern. */
export function etDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-CA", { timeZone: TEAM_TZ });
}

/** ISO -> "17:30" in Eastern. */
export function etTime(iso: string): string {
  return new Intl.DateTimeFormat("en-GB", { timeZone: TEAM_TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
}

export function isAllDay(e: TeamEventTimes): boolean {
  if (etTime(e.starts_at) !== "00:00") return false;
  return !e.ends_at || etTime(e.ends_at) === "23:59";
}

/** When the item is over. */
export function eventEnd(e: TeamEventTimes): string {
  if (e.ends_at) return e.ends_at;
  if (isAllDay(e)) return etIso(etDate(e.starts_at), "23:59");
  return new Date(Date.parse(e.starts_at) + 60 * 60 * 1000).toISOString();
}

export function isOver(e: TeamEventTimes, now = Date.now()): boolean {
  return Date.parse(eventEnd(e)) < now;
}

/** "Fri, Dec 18, 5:30 PM – 7:30 PM" / "Fri, Dec 18, all day" / "Dec 24 – Dec 26". */
export function eventWhenLabel(e: TeamEventTimes & { kind?: string | null }): string {
  const start = new Date(e.starts_at);
  const day = (d: Date) => d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: TEAM_TZ });
  const md = (d: Date) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: TEAM_TZ });
  const time = (d: Date) => d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TEAM_TZ });
  const end = e.ends_at ? new Date(e.ends_at) : null;
  const multiDay = !!end && etDate(end.toISOString()) !== etDate(e.starts_at);
  if (isAllDay(e)) {
    if (multiDay) return `${md(start)} – ${md(end as Date)}`;
    return e.kind === "other" ? `Due ${day(start)}` : `${day(start)}, all day`;
  }
  if (multiDay) return `${day(start)}, ${time(start)} – ${day(end as Date)}`;
  return `${day(start)}, ${time(start)}${end ? ` – ${time(end)}` : ""}`;
}
