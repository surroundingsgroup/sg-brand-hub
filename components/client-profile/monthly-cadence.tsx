// The standing monthly cadence for a social-media retainer client: the three
// non-negotiables every SMM account runs on, shown as a live countdown so the
// team sees what's next without three repeated to-dos stacking up each month.
//   1. Content calendar → AM       by the 20th   (SMM builds next month's)
//   2. Content calendar → client   by the 24th   (AM reviews & sends)
//   3. Monthly report              by the 2nd    (presented on the sync)
// Dates can vary by client; these are the defaults.

import { CalendarCheck2, Check, FileBarChart2, Send } from "lucide-react";
import { Tile } from "@/components/client-profile/tile";
import type { CadenceKey, CadenceStatus } from "@/lib/todos/client-todos";

type Target = "next" | "prev" | "none";
type Step = { key: CadenceKey; title: string; owner: string; note: string; dom: number; target: Target };

const STEPS: Step[] = [
  { key: "cal_am", title: "Calendar to AM", owner: "SMM", note: "Build the calendar, send to the AM", dom: 20, target: "next" },
  { key: "cal_client", title: "Calendar to client", owner: "AM", note: "Review and send to the client", dom: 24, target: "next" },
  { key: "report", title: "Monthly report", owner: "Present at sync", note: "Due, then presented on the sync", dom: 2, target: "prev" },
];

const ICONS: Record<string, React.ReactNode> = {
  cal_am: <CalendarCheck2 className="h-3.5 w-3.5" />,
  cal_client: <Send className="h-3.5 w-3.5" />,
  report: <FileBarChart2 className="h-3.5 w-3.5" />,
};

const daysInMonth = (y: number, m0: number) => new Date(Date.UTC(y, m0 + 1, 0)).getUTCDate();
const isoDay = (y: number, m0: number, d: number) => new Date(Date.UTC(y, m0, Math.min(d, daysInMonth(y, m0)))).toISOString().slice(0, 10);
const diffDays = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const monthName = (y: number, m0: number) => new Date(Date.UTC(y, m0, 15)).toLocaleDateString("en-US", { month: "short", timeZone: "UTC" });

// The next time this day-of-month comes around (today counts).
function nextOccurrence(today: string, dom: number): { due: string; dueM0: number; dueY: number } {
  const [y, m] = today.split("-").map(Number);
  const m0 = m - 1;
  const here = isoDay(y, m0, dom);
  if (diffDays(today, here) >= 0) return { due: here, dueM0: m0, dueY: y };
  const ny = m0 === 11 ? y + 1 : y;
  const nm0 = m0 === 11 ? 0 : m0 + 1;
  return { due: isoDay(ny, nm0, dom), dueM0: nm0, dueY: ny };
}

function countdown(days: number): { text: string; tone: "soon" | "near" | "calm" } {
  if (days <= 0) return { text: "due today", tone: "soon" };
  if (days === 1) return { text: "tomorrow", tone: "soon" };
  if (days <= 3) return { text: `in ${days} days`, tone: "near" };
  return { text: `in ${days} days`, tone: "calm" };
}

export function MonthlyCadence({ today, status }: { today: string; status?: Partial<CadenceStatus> }) {
  const rows = STEPS.map((s) => {
    const { due, dueM0, dueY } = nextOccurrence(today, s.dom);
    const days = diffDays(today, due);
    // The calendar due the 20th/24th is for the following month; the report due
    // the 2nd is for the month just ended.
    const forM0 = s.target === "next" ? dueM0 + 1 : s.target === "prev" ? dueM0 - 1 : dueM0;
    const forY = forM0 > 11 ? dueY + 1 : forM0 < 0 ? dueY - 1 : dueY;
    const forLabel = s.target === "none" ? null : `${monthName(forY, (forM0 + 12) % 12)}`;
    const dueLabel = new Date(`${due}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    const done = status?.[s.key]?.done ?? false;
    return { ...s, due, days, forLabel, dueLabel, done, cd: countdown(days) };
  });

  return (
    <Tile label="Monthly cadence" icon={<CalendarCheck2 className="h-3.5 w-3.5" />} sublabel="Social retainer non-negotiables" spans={2}>
      <ul className="flex flex-col divide-y divide-border/60">
        {rows.map((r) => (
          <li key={r.key} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
            <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-secondary/70 text-foreground/70">{ICONS[r.key]}</span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-x-1.5 text-[13px] font-medium text-foreground">
                {r.forLabel ? <span className="text-muted-foreground">{r.forLabel}</span> : null}
                {r.title}
                <span className="rounded bg-secondary px-1 text-[10px] font-semibold uppercase tracking-wide text-foreground/70">{r.owner}</span>
              </span>
              <span className="block truncate text-[11px] text-muted-foreground">
                By the {ordinal(r.dom)} · {r.note}
              </span>
            </span>
            <span className="flex flex-shrink-0 flex-col items-end">
              {r.done ? (
                <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-emerald-700 dark:text-emerald-400">
                  <Check className="h-3.5 w-3.5" />
                  Done
                </span>
              ) : (
                <span
                  className={
                    r.cd.tone === "soon"
                      ? "text-[12px] font-semibold text-red-600 dark:text-red-400"
                      : r.cd.tone === "near"
                        ? "text-[12px] font-semibold text-amber-700 dark:text-amber-300"
                        : "text-[12px] font-medium text-foreground/70"
                  }
                >
                  {r.cd.text}
                </span>
              )}
              <span className="text-[10px] text-muted-foreground/70">{r.dueLabel}</span>
            </span>
          </li>
        ))}
      </ul>
    </Tile>
  );
}

function ordinal(n: number): string {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] ?? s[v] ?? s[0]);
}
