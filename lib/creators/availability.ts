// Creator availability: who is shooting, traveling, holding, off or open on
// each day, read from the same place the All Projects board's Workload view
// reads (its sub-items: Task Type, Deliverable Owner, Due Date) plus the time
// off requests. Used by the My Surroundings widget, the deal drawer's
// availability request and, through /api/creators/availability, the Brief
// tool's project request form.
//
// What counts (sub-item Task Type):
//   Content Shoot          → shooting that day
//   Travel                 → traveling (and the days between "Travel to" and
//                            "Travel back" on the same project count as away)
//   Holiday                → off (OOO Christmas, ...)
//   Schedule               → "X - PTO" is off; anything else ("St Pete Boat
//                            Show - Hold Dates") is a hold
//   On Call                → on call that week's Saturday and Sunday (Monday
//                            records a rotation as a Monday and a Sunday item)
//   anything else (edits, photos, reels, reviews) → not a shoot day, ignored
// A shoot or travel whose project sits in On Hold or "Availability and
// Holding (In Queue)" is a hold, not a booking. Approved time off from the
// Time Off Request boards is off; one waiting on approval shows as pending.
//
// Times come from the creative brief, never from Monday: the brief holds the
// real call time, and Monday's times are generic (its date picker adds 9:00 by
// default). Billy, 2026-12-10.
//
// Who shows: CREATOR_ROSTER in availability-shared.ts (in-house creators, then
// contractors, each tagged Tampa or South Florida). Anyone else is left off.

import { unstable_cache } from "next/cache";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { fetchPtoEntries, sameRequester } from "@/lib/pto/team";
import { etNowParts } from "@/lib/my/now";
import { CREATOR_ROSTER, type CreatorAvailability, type CreatorRow, type DayItem, type DayKind } from "@/lib/creators/availability-shared";

const API = "https://api.monday.com/v2";
const SUBITEMS_BOARD = "7006063086";
const MONDAY = "https://nauticalnetwork.monday.com";
const HOLD_GROUPS = /on hold|availability and holding/i;

type Sub = {
  id: string;
  name: string;
  board?: { id: string } | null;
  parent_item: { id: string; name: string; group: { title: string } | null } | null;
  column_values: { id: string; text: string | null }[];
};

async function monday<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const token = process.env.MONDAY_API_TOKEN;
  if (!token) throw new Error("MONDAY_API_TOKEN is not set");
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token, "API-Version": "2024-10" },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
  });
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length || !json.data) throw new Error(json.errors?.map((e) => e.message).join("; ") ?? `Monday HTTP ${res.status}`);
  return json.data;
}

const FIELDS = `id name parent_item { id name group { title } } column_values(ids:["dup__of_auto_schedule","person","date__1","dropdown8__1"]) { id text }`;

async function subitemsBetween(from: string, to: string): Promise<Sub[]> {
  const out: Sub[] = [];
  type Page = { cursor: string | null; items: Sub[] };
  let page = (
    await monday<{ boards: { items_page: Page }[] }>(
      `query($b:[ID!], $from:String!, $to:String!) { boards(ids:$b) { items_page(limit:500, query_params:{rules:[{column_id:"date__1", compare_value:[$from,$to], operator:between}]}) { cursor items { ${FIELDS} } } } }`,
      { b: [SUBITEMS_BOARD], from, to }
    )
  ).boards[0]?.items_page;
  for (let guard = 0; page && guard < 6; guard++) {
    out.push(...page.items);
    if (!page.cursor) break;
    page = (await monday<{ next_items_page: Page }>(`query($c:String!) { next_items_page(limit:500, cursor:$c) { cursor items { ${FIELDS} } } }`, { c: page.cursor })).next_items_page;
  }
  return out;
}

function addDays(date: string, n: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The Saturday and Sunday of the Monday-to-Sunday week `date` falls in. */
function weekendOf(date: string): [string, string] {
  const sinceMonday = (new Date(`${date}T12:00:00Z`).getUTCDay() + 6) % 7;
  return [addDays(date, 5 - sinceMonday), addDays(date, 6 - sinceMonday)];
}

export function todayEt(): string {
  const n = etNowParts();
  return `${n.y}-${String(n.mo + 1).padStart(2, "0")}-${String(n.d).padStart(2, "0")}`;
}

/** The brief's time as people read it: "09:30" → "9:30 AM", "Morning (9am–12pm)" → "Morning"; blank or "Flexible" → null. */
export function briefTimeLabel(raw: unknown): string | null {
  const t = typeof raw === "string" ? raw.trim() : "";
  if (!t || /^flex/i.test(t)) return null;
  const m = t.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (m) {
    let h = Number(m[1]);
    const min = m[2] ?? "00";
    const ap = m[3]?.toLowerCase();
    if (!ap && h > 23) return null;
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    return `${h % 12 || 12}:${min} ${h < 12 ? "AM" : "PM"}`;
  }
  return t.replace(/\s*\(.*\)\s*$/, "") || null;
}

type BriefTimes = { date: string | null; time: string | null; days: { date?: string; time?: string }[] };

/** The brief's time for a shoot on `date` (day 1 or one of its extra shoot days). */
function briefTimeOn(b: BriefTimes | undefined, date: string): string | null {
  if (!b) return null;
  const day = b.days.find((x) => x?.date === date);
  if (day) return briefTimeLabel(day.time) ?? briefTimeLabel(b.time);
  return briefTimeLabel(b.time);
}

const split = (s: string | null | undefined) =>
  (s ?? "")
    .split(",")
    .map((x) => x.trim())
    .filter(Boolean);

/** The client a shoot is for: the sub-item's Client, else the project name's first part. */
function clientOf(s: Sub, client: string): string {
  if (client) return client.split(",")[0].trim();
  const parent = s.parent_item?.name ?? s.name;
  const parts = parent.split("|").map((p) => p.trim());
  return (parts[0] === "Content Shoot" ? parts[1] : parts[0]) || parent;
}

function kindOf(type: string, name: string, parentName: string): DayKind | null {
  if (type === "Content Shoot") return "shoot";
  if (type === "Travel") return "travel";
  if (type === "Holiday") return "off";
  if (type === "On Call") return "oncall";
  if (type === "Schedule") return /\bpto\b|\booo\b|out of office|vacation|sick/i.test(`${name} ${parentName}`) ? "off" : "hold";
  return null;
}

async function build(from: string, days: number): Promise<CreatorAvailability> {
  const dates = Array.from({ length: days }, (_, i) => addDays(from, i));
  const to = dates[dates.length - 1];
  const generatedAt = new Date().toISOString();
  try {
    const admin = createSupabaseAdminClient();
    const [subs, pto] = await Promise.all([
      // A week back so a trip that started before the window still covers it.
      subitemsBetween(addDays(from, -10), addDays(to, 10)),
      fetchPtoEntries().catch(() => ({ ok: false, entries: [] })),
    ]);

    // The creative brief behind each project, for its real call time.
    const parentIds = Array.from(new Set(subs.map((x) => x.parent_item?.id).filter((x): x is string => !!x)));
    const briefs = new Map<string, BriefTimes>();
    for (let i = 0; i < parentIds.length; i += 150) {
      const { data } = await admin
        .from("briefs")
        .select("mid:data_json->>monday_item_id, date:data_json->>date, time:data_json->>time, days:data_json->shoot_days")
        .in("data_json->>monday_item_id", parentIds.slice(i, i + 150));
      for (const b of (data ?? []) as { mid: string | null; date: string | null; time: string | null; days: unknown }[]) {
        if (b.mid) briefs.set(String(b.mid), { date: b.date, time: b.time, days: Array.isArray(b.days) ? (b.days as BriefTimes["days"]) : [] });
      }
    }

    // The roster (CREATOR_ROSTER): in-house first, then contractors, in that order.
    const rows = new Map<string, CreatorRow>();
    for (const c of CREATOR_ROSTER) rows.set(c.name.toLowerCase(), { name: c.name, group: c.group, region: c.region, suggest: c.suggest !== false, days: {} });
    const inHouse = CREATOR_ROSTER.filter((c) => c.group === "in_house").map((c) => c.name);
    const inWindow = new Set(dates);
    // Anyone not on the roster (an occasional helper) is left off the grid.
    const put = (name: string, date: string, item: DayItem) => {
      if (!inWindow.has(date)) return;
      const r = rows.get(name.trim().toLowerCase());
      if (!r) return;
      (r.days[date] ??= []).push(item);
    };
    const unassigned: Record<string, DayItem[]> = {};

    // Trips: the dates of each project's Travel sub-items, to fill the days between.
    const trips = new Map<string, { label: string; people: Set<string>; dates: string[]; hold: boolean; url: string }>();

    for (const s of subs) {
      const cv = (id: string) => (s.column_values.find((c) => c.id === id)?.text ?? "").trim();
      const type = cv("dup__of_auto_schedule");
      const parentName = s.parent_item?.name ?? "";
      let kind = kindOf(type, s.name, parentName);
      if (!kind) continue;
      const [date] = cv("date__1").split(" ");
      if (!date) continue;
      const people = split(cv("person"));
      const onHold = HOLD_GROUPS.test(s.parent_item?.group?.title ?? "");
      if ((kind === "shoot" || kind === "travel") && onHold) kind = "hold";
      const url = s.parent_item ? `${MONDAY}/boards/7006062832/pulses/${s.parent_item.id}` : null;
      const label =
        kind === "shoot" || (kind === "hold" && type === "Content Shoot")
          ? clientOf(s, cv("dropdown8__1"))
          : kind === "off"
            ? type === "Holiday"
              ? s.name.replace(/^OOO\s*/i, "") || "Holiday"
              : "PTO"
            : kind === "oncall"
              ? "On call"
              : s.name.replace(/\s*-\s*hold dates$/i, "").trim() || s.name;
      const item: DayItem = { kind, label, time: (kind === "shoot" || kind === "hold") && s.parent_item ? briefTimeOn(briefs.get(s.parent_item.id), date) : null, url };

      if (type === "Travel" && s.parent_item) {
        const t = trips.get(s.parent_item.id) ?? { label: parentName.split("|")[0].trim() || s.name, people: new Set<string>(), dates: [], hold: onHold, url: url ?? "" };
        people.forEach((p) => t.people.add(p));
        t.dates.push(date);
        trips.set(s.parent_item.id, t);
      }

      if (!people.length) {
        if (kind === "shoot" && inWindow.has(date)) (unassigned[date] ??= []).push(item);
        continue;
      }
      // On call means the weekend (Billy, 2026-12-10): either item of a
      // rotation (its Monday, its Sunday, or a short holiday week's last day)
      // puts the creator on call that week's Saturday and Sunday. Their
      // weekdays stay as they are.
      if (kind === "oncall") {
        for (const p of people) {
          for (const d of weekendOf(date)) {
            if ((rows.get(p.trim().toLowerCase())?.days[d] ?? []).some((i) => i.kind === "oncall")) continue;
            put(p, d, item);
          }
        }
        continue;
      }
      for (const p of people) put(p, date, item);
    }

    // Days between the first and last travel day of a trip: away.
    trips.forEach((t) => {
      const sorted = [...t.dates].sort();
      const first = sorted[0];
      const last = sorted[sorted.length - 1];
      if (!first || first === last) return;
      for (let d = addDays(first, 1); d < last; d = addDays(d, 1)) {
        t.people.forEach((p) => {
          const existing = rows.get(p.toLowerCase())?.days[d] ?? [];
          if (existing.some((i) => i.kind === "shoot" || i.kind === "travel")) return;
          put(p, d, { kind: t.hold ? "hold" : "travel", label: `Away: ${t.label}`, time: null, url: t.url || null });
        });
      }
    });

    // Time off requests for the in-house creators.
    for (const e of pto.entries) {
      if (e.notTimeOff || /deni|reject|cancel/i.test(e.status)) continue;
      if (e.to < from || e.from > to) continue;
      const who = inHouse.find((c) => sameRequester(e.rawName, c));
      if (!who) continue;
      const pending = !/approv|complete/i.test(e.status);
      for (let d = e.from; d <= e.to; d = addDays(d, 1)) {
        const dow = new Date(`${d}T12:00:00Z`).getUTCDay();
        if (dow === 0 || dow === 6) continue;
        const existing = rows.get(who.toLowerCase())?.days[d] ?? [];
        if (existing.some((i) => i.kind === "off" && !i.pending)) continue;
        put(who, d, { kind: "off", label: pending ? "Time off requested" : "Time off", time: null, url: e.url, pending });
      }
    }

    const creators = Array.from(rows.values());
    // Earliest call first; words ("Morning", "Evening") after clock times.
    const minutes = (t: string | null) => {
      const m = (t ?? "").match(/^(\d{1,2}):(\d{2}) (AM|PM)$/);
      return m ? ((Number(m[1]) % 12) + (m[3] === "PM" ? 12 : 0)) * 60 + Number(m[2]) : 24 * 60;
    };
    for (const r of creators) for (const d of Object.keys(r.days)) r.days[d].sort((a, b) => minutes(a.time) - minutes(b.time));

    return { ok: true, dates, creators, unassigned, generatedAt };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Couldn't read the schedule.", dates, creators: [], unassigned: {}, generatedAt };
  }
}

const cached = unstable_cache(build, ["creator-availability-v5"], { revalidate: 300, tags: ["creator-availability"] });

/** `from` (YYYY-MM-DD, Eastern; default today) for `days` days (1–62). Cached five minutes. */
export async function loadCreatorAvailability(from?: string | null, days = 28): Promise<CreatorAvailability> {
  const start = from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : todayEt();
  const n = Math.min(62, Math.max(1, Math.floor(days) || 28));
  return cached(start, n);
}
