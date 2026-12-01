// A hydration-safe "now" for client widgets that render time-derived text.
//
// The problem: our server runs on UTC and the team reads in Eastern time. A
// client component that calls `new Date()` during render produces text from the
// server's UTC clock at SSR and from the browser's ET clock at hydration — the
// two disagree (by up to five hours, and across day/month boundaries), which
// React reports as hydration error #425 (text content mismatch) and #422.
//
// The fix: the server page computes the Eastern calendar parts once and passes
// them down. The client rebuilds a Date from those exact parts, so every
// `.getFullYear()/.getMonth()/.getDate()/.getDay()` reads back the SAME numbers
// whether the code runs on the UTC server (during SSR) or the ET browser
// (during hydration). First render matches; the dashboard still shows real ET
// "now" with no placeholder flash.

const TZ = "America/New_York";

export type NowParts = { y: number; mo: number; d: number; h: number; min: number };

// Eastern calendar parts for an instant. `mo` is 0-based to match Date.getMonth().
// Safe to call on the server (page) and the client (fallback) — Intl is universal.
export function etNowParts(at: Date = new Date()): NowParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: TZ,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    hour12: false,
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  let h = get("hour");
  if (h === 24) h = 0; // some runtimes emit "24" for midnight under hour12:false
  return { y: get("year"), mo: get("month") - 1, d: get("day"), h, min: get("minute") };
}

// Rebuild a Date whose LOCAL components equal the given ET parts. Because the
// parts are the same object on both sides of hydration, the local-component
// reads (getMonth/getDate/getDay/…) are identical on the UTC server and the ET
// client — the comparisons and labels derived from it hydrate cleanly.
export function dateFromParts(n: NowParts): Date {
  return new Date(n.y, n.mo, n.d, n.h, n.min, 0, 0);
}
