// Expense & mileage policy, from the FIN-EXPENSE SOP (sop-library/finance/
// fin-expense-mileage.md). Client-safe: the form uses it for live hints and the
// server action uses the same rules to compute mileage and write the
// "Receipt check" column for Accounting.

/** IRS business standard mileage rates, by the first day each took effect.
 *  2026 changed mid-year (Notice 2026-10, then Announcement 2026-11): 72.5¢
 *  Jan 1–Jun 30, 76¢ from Jul 1. Add the 2027 rate when the IRS announces it
 *  (usually late December); until then 2027 trips use the latest rate here. */
export const MILEAGE_RATES: ReadonlyArray<{ from: string; rate: number }> = [
  { from: "2026-01-01", rate: 0.725 },
  { from: "2026-07-01", rate: 0.76 },
];

/** Rate for a trip on `date` (yyyy-mm-dd). Falls back to the latest rate. */
export function mileageRateFor(date: string | null | undefined): number {
  const d = (date ?? "").slice(0, 10);
  let rate = MILEAGE_RATES[MILEAGE_RATES.length - 1].rate;
  if (/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    for (const r of MILEAGE_RATES) if (d >= r.from) rate = r.rate;
    if (d < MILEAGE_RATES[0].from) rate = MILEAGE_RATES[0].rate;
  }
  return rate;
}

export function mileageAmount(miles: number, date: string | null | undefined): number {
  return Math.round(miles * mileageRateFor(date) * 100) / 100;
}

/** Mileage is paid only on trips over 20 miles one way (40 round trip). */
export const MILEAGE_MIN_ROUND_TRIP = 40;
/** Submit within 7 days of the expense or travel date. */
export const SUBMIT_WITHIN_DAYS = 7;

/** What Claude read off the uploaded receipt or route screenshot. Unknown
 *  values are "" / 0 (the scan never returns nulls). */
export type ReceiptScan = {
  kind: "receipt" | "map_route" | "other";
  readable: boolean;
  vendor: string;
  total: number;
  currency: string;
  date: string; // yyyy-mm-dd or ""
  category: string; // one of EXPENSE_TYPES, or "Unknown"
  summary: string;
  route_from: string;
  route_to: string;
  route_miles: number; // the route as shown (one way unless route_round_trip)
  route_round_trip: boolean;
  note: string;
};

/** Round-trip miles implied by a route screenshot. */
export function roundTripMiles(scan: ReceiptScan): number {
  if (scan.kind !== "map_route" || !(scan.route_miles > 0)) return 0;
  const m = scan.route_round_trip ? scan.route_miles : scan.route_miles * 2;
  return Math.round(m * 10) / 10;
}

/** Whole days from `date` (yyyy-mm-dd) to today in Eastern time. */
export function daysSince(date: string, today: string): number {
  const a = Date.parse(`${date}T12:00:00Z`);
  const b = Date.parse(`${today}T12:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function todayEastern(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

const usd = (n: number) => `$${n.toFixed(2)}`;

/** Labels of the board's "Receipt" status column (color_mm9wss5c). */
export type ReceiptStatus = "Matches" | "Doesn't match" | "Lost receipt" | "Check by eye";

type CheckOpts = {
  expenseType: string;
  amount: number;
  date: string;
  today: string;
  miles?: number | null;
  mapsLink?: string | null;
  scan?: ReceiptScan | null;
  hasFile: boolean;
  /** Why there's no receipt (only when submitted without one). */
  lostReason?: string | null;
};

/** One-glance verdict for the "Receipt" status column. */
export function receiptStatus(opts: CheckOpts): ReceiptStatus {
  const { scan } = opts;
  if (opts.expenseType === "Mileage") {
    const implied = scan ? roundTripMiles(scan) : 0;
    if (implied > 0) return Math.abs(implied - (opts.miles ?? 0)) <= 1 ? "Matches" : "Doesn't match";
    return "Check by eye";
  }
  if (!opts.hasFile && opts.lostReason) return "Lost receipt";
  if (scan && scan.kind === "receipt" && scan.readable && scan.total > 0) {
    return Math.abs(opts.amount - scan.total) < 0.01 ? "Matches" : "Doesn't match";
  }
  return "Check by eye";
}

/** The note Accounting sees in the board's "Receipt check" column: what the
 *  upload says vs. what was claimed, then any policy flags. Plain text. */
export function buildReceiptCheck(opts: CheckOpts): string {
  const lines: string[] = [];
  const { scan } = opts;
  const mileage = opts.expenseType === "Mileage";

  if (!mileage && !opts.hasFile && opts.lostReason) {
    lines.push(`LOST RECEIPT, claimed ${usd(opts.amount)}. What happened: ${opts.lostReason}`);
  } else if (mileage) {
    const miles = opts.miles ?? 0;
    lines.push(`Mileage: ${miles} mi round trip x ${usd(mileageRateFor(opts.date))}/mi (IRS rate on ${opts.date}) = ${usd(opts.amount)}.`);
    if (scan?.kind === "map_route" && scan.route_miles > 0) {
      const route = [scan.route_from, scan.route_to].filter(Boolean).join(" to ");
      const shown = `${scan.route_miles} mi ${scan.route_round_trip ? "round trip" : "one way"}`;
      const implied = roundTripMiles(scan);
      lines.push(`Route screenshot: ${route ? `${route}, ` : ""}${shown}.${implied && Math.abs(implied - miles) > 1 ? ` Claimed ${miles} mi vs. ${implied} mi from the route.` : ""}`);
    } else if (opts.hasFile) {
      lines.push("Route screenshot attached, but the distance couldn't be read from it.");
    }
    if (opts.mapsLink) lines.push(`Route link: ${opts.mapsLink}`);
    if (miles > 0 && miles <= MILEAGE_MIN_ROUND_TRIP) lines.push(`Under the minimum: ${miles} mi round trip (policy pays trips over ${MILEAGE_MIN_ROUND_TRIP}).`);
  } else if (scan && scan.kind === "receipt" && scan.readable && scan.total > 0) {
    const what = [scan.vendor, usd(scan.total), scan.date].filter(Boolean).join(", ");
    const diff = Math.round((opts.amount - scan.total) * 100) / 100;
    if (Math.abs(diff) < 0.01) lines.push(`Matches the receipt: ${what}.`);
    else lines.push(`DOESN'T MATCH: claimed ${usd(opts.amount)}, receipt total ${usd(scan.total)} (${diff > 0 ? "+" : "-"}${usd(Math.abs(diff))}). Receipt: ${what}.`);
    if (scan.currency && scan.currency.toUpperCase() !== "USD") lines.push(`Receipt is in ${scan.currency}.`);
    if (scan.date && opts.date && scan.date !== opts.date) lines.push(`Receipt date ${scan.date} differs from the expense date ${opts.date}.`);
  } else if (scan && scan.kind === "other") {
    lines.push("The upload doesn't look like a receipt. Check the attachment.");
  } else if (opts.hasFile) {
    lines.push("Receipt attached, but it couldn't be read automatically. Check it by eye.");
  }

  if (scan?.note) lines.push(`Note from the scan: ${scan.note}`);

  const age = opts.date ? daysSince(opts.date, opts.today) : 0;
  if (age > SUBMIT_WITHIN_DAYS) lines.push(`Late: submitted ${age} days after the expense (policy: within ${SUBMIT_WITHIN_DAYS}).`);
  if (age < 0) lines.push(`Expense date ${opts.date} is in the future.`);

  return lines.join("\n");
}
