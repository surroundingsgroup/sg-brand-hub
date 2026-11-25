// The "On your accounts" card on My Surroundings: one row per client of the
// signed-in account manager, built to get to a client fast and see what is
// happening there. For each client:
//   - coming up: shoots, due dates, client meetings and dated to-dos in the
//     next two weeks (also drawn as a two-week strip);
//   - in progress: projects being worked on (In Progress, shoot done and in
//     post, pending review);
//   - in queue: projects waiting to start (needs a brief, creator,
//     deliverables or travel, to do, assigned, stuck, on hold);
//   - one "next step" line, most urgent first;
//   - links to the client page, Monday board, SocialDesk calendar and a new
//     set of meeting notes.
// Monday shoot dates are wall-clock text and are compared and shown as
// written, never shifted between time zones.

import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { fetchProjectsForClient, isShootProject, type HubProject } from "@/lib/monday/projects";
import { resolveClientBoardId } from "@/lib/monday/client-board";
import { fetchClientMeetings } from "@/lib/meetings/calendar";
import { socialdeskIds } from "@/lib/todos/client-todos";
import { loadAccountHealth, type AccountRow } from "@/lib/scope/accounts";
import { scopeHasContent, type BrandScope } from "@/lib/scope/types";

const TZ = "America/New_York";
const WINDOW = 14;

export type StripKind = "shoot" | "meet" | "due" | "todo";
export type RunwayItem = {
  key: string;
  title: string;
  sub: string;
  href: string | null;
  external: boolean;
  tone?: "warn" | "bad" | null;
};
export type RunwayClient = {
  id: string;
  name: string;
  flag: "red" | "yellow" | null;
  next: { text: string; tone: "warn" | "bad" | "plain" | "quiet" };
  /** A few words for the client card: "Shoot Mon", "Brief needed", "Term ended". */
  short: { text: string; tone: "warn" | "bad" | "plain" | "quiet" };
  strip: { day: number; kind: StripKind; title: string }[];
  upcoming: RunwayItem[];
  working: RunwayItem[];
  queue: RunwayItem[];
  links: { page: string; board: string | null; social: string | null; notes: string };
};
export type RunwayDay = { iso: string; dow: string; dom: number; weekend: boolean };
export type RunwayData = {
  days: RunwayDay[];
  clients: RunwayClient[];
  everyone: { id: string; name: string }[]; // all active clients, for Jump to a client
  totals: { shoots: number; due: number; meetings: number; working: number; queue: number; ended: number };
};

type BrandRow = {
  id: string;
  business_name: string;
  account_manager: string | null;
  engagement_type: string | null;
  status: string | null;
  scope: BrandScope | null;
  monday_board_id: string | number | null;
};

const WORKING = /^(in progress|content shoot completed|pending review)$/i;
const QUEUE = /^(needs creative brief|needs assignements|needs assignments|needs deliverables|needs travel|to do|project assigned|stuck|on hold|🔒 not sold yet)$/i;
const FINISHED = /^(completed|validated|done|archived)$/i;
const QUEUE_GROUPS = /holding|in queue|intake|assigned/i;

const easternDay = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(d);
const plusDays = (day: string, n: number) => new Date(Date.parse(`${day}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" });
const monthDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

// "today", "Fri", or "Dec 9" past the coming week.
function whenLabel(day: string, today: string): string {
  if (day === today) return "today";
  if (day === plusDays(today, 1)) return "tomorrow";
  return day <= plusDays(today, 6) ? weekday(day) : `${weekday(day)} ${monthDay(day)}`;
}

// "9:00 AM" from a Monday wall-clock value; null when there is no time.
function clockOf(iso: string | null): string | null {
  const m = /T(\d{2}):(\d{2})/.exec(iso ?? "");
  if (!m || (m[1] === "00" && m[2] === "00")) return null;
  const h = Number(m[1]);
  return `${h % 12 || 12}:${m[2]} ${h < 12 ? "AM" : "PM"}`;
}

// "Client | Project" on Monday: drop the client, it is shown on the row.
export function projectTitle(name: string, client: string): string {
  const [head, ...rest] = name.split(/\s+\|\s+/);
  const sq = (t: string) => t.toLowerCase().replace(/[^a-z0-9]/g, "");
  const same = rest.length > 0 && (head.slice(0, 5).toLowerCase() === client.slice(0, 5).toLowerCase() || sq(head) === sq(client));
  return (same ? rest.join(" | ") : name).trim() || name;
}

const shortDate = (iso: string) => monthDay(iso.slice(0, 10));
const rank = (l: string | null) => (l === "red" ? 0 : l === "yellow" ? 1 : 2);

// One plain line on where the contract stands, worded like Account health.
function healthNote(row: AccountRow): string {
  if (row.renewalStage === "overdue") return `Term ended ${shortDate(row.endDate ?? row.renewalDate ?? "")}`;
  const light = [row.month, row.contract].filter((l): l is NonNullable<typeof l> => !!l).sort((a, b) => rank(a.level) - rank(b.level))[0];
  if (light && light.level !== "green") return light.label;
  if ((row.renewalStage === "this_week" || row.renewalStage === "this_month") && row.daysToRenewal != null) {
    return row.daysToRenewal === 0 ? "Renews today" : `Renews in ${row.daysToRenewal} ${row.daysToRenewal === 1 ? "day" : "days"}`;
  }
  return light?.label ?? "On track";
}

const STATUS_SAYS: Record<string, string> = {
  "needs creative brief": "needs a brief",
  "needs assignements": "needs a creator",
  "needs assignments": "needs a creator",
  "needs deliverables": "needs deliverables",
  "needs travel": "needs travel booked",
  stuck: "is stuck",
  "🔒 not sold yet": "isn't sold yet",
};

export async function loadAccountsRunway(supabase: SupabaseClient, amName: string | null): Promise<RunwayData> {
  const today = easternDay(new Date());
  const horizon = plusDays(today, WINDOW - 1);
  const days: RunwayDay[] = Array.from({ length: WINDOW }, (_, i) => {
    const iso = plusDays(today, i);
    const dow = weekday(iso);
    return { iso, dow, dom: Number(iso.slice(8, 10)), weekend: dow === "Sat" || dow === "Sun" };
  });

  const { data } = await supabase
    .from("brands")
    .select("id, business_name, account_manager, engagement_type, status, scope, monday_board_id")
    .order("business_name");
  const active = ((data ?? []) as BrandRow[]).filter((b) => b.status === "approved" && b.engagement_type !== "inactive");
  const everyone = active.map((b) => ({ id: b.id, name: b.business_name }));
  const mine = amName?.trim().toLowerCase() ?? null;
  const roster = mine ? active.filter((b) => (b.account_manager ?? "").trim().toLowerCase() === mine) : [];
  const empty: RunwayData = { days, clients: [], everyone, totals: { shoots: 0, due: 0, meetings: 0, working: 0, queue: 0, ended: 0 } };
  if (!roster.length) return empty;

  const ids = roster.map((b) => b.id);
  const admin = createSupabaseAdminClient();
  const [projects, boards, meetings, sdIds, todoRes, health] = await Promise.all([
    Promise.all(roster.map((b) => fetchProjectsForClient(b.business_name).catch(() => null))),
    Promise.all(roster.map((b) => resolveClientBoardId(b.business_name, b.monday_board_id).catch(() => null))),
    Promise.all(roster.map((b) => fetchClientMeetings(b.business_name).catch(() => null))),
    socialdeskIds().catch(() => ({}) as Record<string, string>),
    Promise.resolve(
      admin
        .from("my_todos")
        .select("id, brand_id, text, due_date, owner_email, done")
        .in("brand_id", ids)
        .eq("done", false)
        .gte("due_date", today)
        .lte("due_date", horizon)
        .order("due_date")
    ).catch(() => ({ data: null })),
    roster.some((b) => scopeHasContent(b.scope))
      ? loadAccountHealth(supabase, undefined, { am: amName }).catch(() => null)
      : Promise.resolve(null),
  ]);

  const flags = new Map<string, { level: "red" | "yellow"; note: string }>();
  for (const r of health?.rows ?? []) {
    if (r.level === "red" || r.level === "yellow") flags.set(r.id, { level: r.level, note: healthNote(r) });
  }
  const sdByName = new Map(Object.entries(sdIds).map(([n, id]) => [n.trim().toLowerCase(), id]));
  const sdBase = (process.env.SOCIALDESK_URL ?? "https://socialdesk-lac.vercel.app").replace(/\/$/, "");
  const todos = ((todoRes as { data: unknown }).data ?? []) as { id: string; brand_id: string; text: string; due_date: string }[];
  const recentCut = plusDays(today, -120);

  const totals = { shoots: 0, due: 0, meetings: 0, working: 0, queue: 0, ended: 0 };
  const clients = roster.map((b, i) => {
    const name = b.business_name;
    const all: HubProject[] = projects[i]?.projects ?? [];
    const open = all.filter((p) => !FINISHED.test(p.status ?? "") && p.group !== "Completed");
    const upcoming: (RunwayItem & { day: string; order: string; line: string; shootWhen?: string; brief: string })[] = [];
    const strip: RunwayClient["strip"] = [];
    const working: RunwayItem[] = [];
    const queue: RunwayItem[] = [];
    let briefFor: { title: string; day: string | null } | null = null;
    let blocked: { title: string; says: string } | null = null;

    for (const p of open) {
      const title = projectTitle(p.name, name);
      const day = p.shootDateIso ? p.shootDateIso.slice(0, 10) : null;
      const status = (p.status ?? "").trim();
      const shoot = isShootProject(p);
      if (day && day >= today && day <= horizon) {
        const kind: StripKind = shoot ? "shoot" : "due";
        const time = shoot ? clockOf(p.shootDateIso) : null;
        upcoming.push({
          key: `p-${p.id}`,
          title,
          sub: `${shoot ? "Shoot" : "Due"} ${whenLabel(day, today)}${time ? ` at ${time}` : ""}${status ? ` · ${status}` : ""}`,
          href: p.mondayUrl,
          external: true,
          day,
          order: `${day}${p.shootDateIso?.slice(10) ?? ""}`,
          line: shoot ? `${title}, shooting ${whenLabel(day, today)}${time ? ` at ${time}` : ""}` : `${title} due ${whenLabel(day, today)}`,
          shootWhen: shoot ? whenLabel(day, today) : undefined,
          brief: `${shoot ? "Shoot" : "Due"} ${whenLabel(day, today)}`,
        });
        strip.push({ day: days.findIndex((d) => d.iso === day), kind, title: `${title} (${shoot ? "shoot" : "due"})` });
        if (shoot) totals.shoots++;
        else totals.due++;
      }
      // Stale rows (untouched for months, undated or long past) stay off the lists.
      const fresh = (p.updatedAt ?? "").slice(0, 10) >= recentCut || (day != null && day >= plusDays(today, -30));
      if (!fresh) continue;
      const dated = day ? ` · ${day >= today ? whenLabel(day, today) : monthDay(day)}` : "";
      const says = STATUS_SAYS[status.toLowerCase()];
      if (WORKING.test(status) || (!status && /working on it/i.test(p.group))) {
        working.push({ key: `w-${p.id}`, title, sub: `${status || "Working on it"}${dated}`, href: p.mondayUrl, external: true });
      } else if (QUEUE.test(status) || (!status && QUEUE_GROUPS.test(p.group))) {
        queue.push({ key: `q-${p.id}`, title, sub: `${status || p.group}${dated}`, href: p.mondayUrl, external: true, tone: says ? "warn" : null });
      }
      if (/needs creative brief/i.test(status) && (!day || day >= today)) {
        if (!briefFor || (day && (!briefFor.day || day < briefFor.day))) briefFor = { title, day };
      } else if (says && !blocked && (!day || day >= plusDays(today, -14))) {
        blocked = { title, says };
      }
    }

    for (const m of meetings[i]?.upcoming ?? []) {
      const day = easternDay(new Date(m.start));
      if (day < today || day > horizon) continue;
      const time = new Date(m.start).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: TZ });
      upcoming.push({
        key: `m-${m.id}`,
        title: m.title,
        sub: `${m.with_client === false ? "Internal meeting" : "Meeting"} ${whenLabel(day, today)} at ${time}`,
        href: m.url,
        external: true,
        day,
        order: `${day}T${new Date(m.start).toISOString().slice(11, 16)}`,
        line: `${m.with_client === false ? "Internal meeting" : "Meeting"} ${whenLabel(day, today)} at ${time}: ${m.title}`,
        brief: `Meeting ${whenLabel(day, today)}`,
      });
      strip.push({ day: days.findIndex((d) => d.iso === day), kind: "meet", title: m.title });
      totals.meetings++;
    }

    const prefix = `${name}: `;
    for (const t of todos.filter((x) => x.brand_id === b.id)) {
      const text = t.text.startsWith(prefix) ? t.text.slice(prefix.length) : t.text;
      upcoming.push({ key: `t-${t.id}`, title: text, sub: `To-do · due ${whenLabel(t.due_date, today)}`, href: `/client/${b.id}`, external: false, day: t.due_date, order: `${t.due_date}T23`, line: `${text}, due ${whenLabel(t.due_date, today)}`, brief: `To-do ${whenLabel(t.due_date, today)}` });
      strip.push({ day: days.findIndex((d) => d.iso === t.due_date), kind: "todo", title: text });
    }

    upcoming.sort((a, z) => a.order.localeCompare(z.order));
    totals.working += working.length;
    totals.queue += queue.length;

    // The next step: what needs the account manager first.
    const flag = flags.get(b.id) ?? null;
    if (flag?.level === "red") totals.ended++;
    const firstShoot = upcoming.find((u) => u.shootWhen);
    let next: RunwayClient["next"];
    if (briefFor) {
      next = { text: `Write the brief for ${briefFor.title}${briefFor.day ? `, shooting ${whenLabel(briefFor.day, today)}` : ""}`, tone: "warn" };
    } else if (flag?.level === "red") {
      next = { text: firstShoot ? `${flag.note}, shooting ${firstShoot.shootWhen}` : flag.note, tone: "bad" };
    } else if (blocked) {
      next = { text: `${blocked.title} ${blocked.says}`, tone: "warn" };
    } else if (upcoming[0]) {
      next = { text: upcoming[0].line, tone: "plain" };
    } else if (flag) {
      next = { text: flag.note, tone: "warn" };
    } else if (working.length) {
      next = { text: `${working.length} in progress, nothing dated in the next two weeks`, tone: "quiet" };
    } else {
      next = { text: "Quiet for the next two weeks", tone: "quiet" };
    }

    const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
    const short: RunwayClient["short"] = briefFor
      ? { text: "Brief needed", tone: "warn" }
      : flag?.level === "red"
        ? { text: flag.note, tone: "bad" }
        : blocked
          ? { text: blocked.says === "isn't sold yet" ? "Not sold yet" : cap(blocked.says.replace(/^is /, "")), tone: "warn" }
          : upcoming[0]
            ? { text: upcoming[0].brief, tone: "plain" }
            : flag
              ? { text: flag.note, tone: "warn" }
              : working.length
                ? { text: `${working.length} in progress`, tone: "quiet" }
                : { text: "Quiet", tone: "quiet" };

    const sdId = sdByName.get(((b.scope as { socialdesk_client?: string } | null)?.socialdesk_client || name).trim().toLowerCase()) ?? null;
    const client: RunwayClient = {
      id: b.id,
      name,
      flag: flag?.level ?? null,
      next,
      short,
      strip: strip.filter((s) => s.day >= 0),
      upcoming: upcoming.map((u) => ({ key: u.key, title: u.title, sub: u.sub, href: u.href, external: u.external })),
      working,
      queue,
      links: {
        page: `/client/${b.id}`,
        board: boards[i] ? `https://nauticalnetwork.monday.com/boards/${boards[i]}` : null,
        social: sdId ? `${sdBase}/#/client/${sdId}` : null,
        notes: `/client/${b.id}/meeting/new?type=other`,
      },
    };
    const lastTouch = all.reduce((top, p) => (p.updatedAt > top ? p.updatedAt : top), "");
    return { client, sort: upcoming[0]?.order ?? "", needs: briefFor || flag?.level === "red" || blocked ? 0 : 1, lastTouch };
  });

  // What's happening soonest first; then clients with something needing them;
  // then the quiet ones, most recently active first.
  clients.sort((a, z) => {
    if (a.sort && z.sort) return a.sort.localeCompare(z.sort);
    if (a.sort || z.sort) return a.sort ? -1 : 1;
    return a.needs - z.needs || z.lastTouch.localeCompare(a.lastTouch);
  });

  return { days, clients: clients.map((c) => c.client), everyone, totals };
}
