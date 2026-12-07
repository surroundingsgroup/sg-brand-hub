// Live sales pipeline for the "My Surroundings" sales dashboard.
//
// Reads the Deals board (9889817939) and rolls it up into a sales command
// center: KPI row (won this month vs last, win rate, weighted forecast), a
// 12-month revenue trend, the stage funnel, a won-this-month leaderboard,
// what's closing this week, what's slipping, and progress against the growth
// targets Billy set (new clients + $3.5M by 2028).
//
// Team-wide by design (Billy, 2026-11-25: "full team, always"). Deal values
// show only on this sales/leadership surface.

const MONDAY_API_URL = "https://api.monday.com/v2";
const BASE = "https://nauticalnetwork.monday.com";
const BOARD = process.env.MONDAY_BOARD_ID_DEALS || "9889817939";

// Stage status indices on the Deals board.
const STAGE = { proposal: 3, capabilities: 4, won: 6, nurture: 7, lost: 8, discovery: 9, negotiation: 10 } as const;
const OPEN_STAGES = [STAGE.proposal, STAGE.capabilities, STAGE.discovery, STAGE.negotiation];

const FUNNEL_ORDER = ["Discovery Set", "Capabilities Review", "Proposal Sent", "Negotiation"];

// Fallback close probability by stage, used when a deal has no probability set
// so a blank value doesn't silently zero the deal out of the weighted forecast.
const STAGE_PROB: Record<string, number> = {
  "Discovery Set": 20,
  "Capabilities Review": 40,
  "Proposal Sent": 60,
  "Negotiation": 80,
};
const RETURNING_SOURCES = new Set(["Returning Client", "Current Retainer / Add-On"]);
const RECURRING_TYPES = new Set(["Retainer", "Mix (One time + Recurring)", "Retainer Upsell"]);

const COLS = {
  status: "status",
  value: "numeric_mkv5d5ew",
  prob: "numeric_mkv5gspy",
  close: "date4",
  company: "text_mm969c83",
  property: "text_mm97cf0x",
  person: "person",
  rank: "color_mm3a5n1x",
  dealType: "color_mkv5rf69",
  leadSource: "color_mkv53nze",
  vertical: "color_mm96y6a6",
  creation: "date_mkv5ztgm",
  service: "dropdown_mm3y4f8n",
};
const COL_IDS = Object.values(COLS);

const ONE_OFF_TYPES = new Set(["One-Time", "One Time"]);

export const SALES_TARGETS = {
  // 1-year focus: $2M all-in revenue (retainer base + new business) by end of 2026.
  revenueTarget: 2_000_000,
  revenueByLabel: "Dec 2026",
  // Longer horizon, kept as a secondary line.
  revenueTarget2028: 3_500_000,
  // New retainer clients to sell this year, at ~$4k/mo average.
  newRetainerGoal: 12,
  newRetainerAvgMonthly: 4_000,
  // One-time / project work goal.
  oneTimeMonthly: 40_000,
  oneTimeAnnual: 480_000,
  // Retention: keep at least this many active retainer clients (24 at end of 2025).
  retentionGoal: 30,
  retentionBaseline: 24,
  retentionPct: 90,
  upsellPct: 25,
} as const;

// The three targets a leader can edit (stored in the sales_goals table). Falls
// back to the SALES_TARGETS defaults until a row is set.
export type SalesGoals = { revenueTarget: number; newRetainerGoal: number; retentionGoal: number };
export const DEFAULT_GOALS: SalesGoals = {
  revenueTarget: SALES_TARGETS.revenueTarget,
  newRetainerGoal: SALES_TARGETS.newRetainerGoal,
  retentionGoal: SALES_TARGETS.retentionGoal,
};

// All Accounts board (nauticalnetwork) — the source of truth for the active
// retainer base. The "Active Retainer Clients" group holds the real roster; the
// MONTHLY SPEND column is each client's recurring fee.
const ACCOUNTS_BOARD = process.env.MONDAY_BOARD_ID_ACCOUNTS || "7006568275";
const ACCT = { type: "color_mm9c6095", spend: "numbers__1" } as const;
const RETAINER_GROUP = "topics"; // "Active Retainer Clients"

export type OpenDeal = {
  id: string;
  name: string;
  url: string;
  company: string;
  owners: string[];
  owner: string;
  stage: string;
  dealType: string;
  created: string | null;
  serviceType: string;
  value: number;
  prob: number;
  weighted: number;
  closeDate: string | null;
  tier: string | null;
  hot: boolean;
  stalled: boolean;
};

export type StageBar = { stage: string; count: number; value: number };
export type OwnerStat = { owner: string; count: number; value: number };
export type MonthPoint = { key: string; label: string; value: number; oneTime: number; retainer: number; newBusiness: number; count: number; current: boolean };
export type VerticalStat = { vertical: string; value: number; count: number };
export type WeekPoint = { label: string; count: number };
export type ServiceStat = { service: string; value: number; count: number };

// Lightweight won / lost / lead rows used by the per-person aggregator. The
// owners array carries every BD/AM on the deal so a combined deal can be split.
type WonRow = { value: number; close: string; type: string; source: string; vertical: string; service: string; created: string; owners: string[]; company: string };
type LostRow = { owners: string[]; close: string };
type LeadRow = { created: string; owners: string[] };

export type SalesPipeline = {
  open: { count: number; value: number; weighted: number; byStage: StageBar[]; top: OpenDeal[]; nextBest: OpenDeal | null };
  closingThisWeek: OpenDeal[];
  overdue: OpenDeal[];
  hot: { count: number; value: number };
  stalled: { count: number; value: number };
  byOwner: OwnerStat[];
  leaders: OwnerStat[]; // won this month, by rep
  mix: { oneOff: number; recurring: number; total: number; oneOffCount: number; recurringCount: number };
  serviceTypes: ServiceStat[];
  wonByVertical: VerticalStat[];
  newLeads: WeekPoint[];
  newLeadsMonthly: WeekPoint[];
  monthly: MonthPoint[];
  monthlyAvg: number;
  // Forward look: weighted open pipeline by expected close month (next 6).
  forecastByMonth: { key: string; label: string; weighted: number; count: number }[];
  won: {
    ytdValue: number;
    ytdCount: number;
    monthValue: number;
    monthCount: number;
    lastMonthValue: number;
    momPct: number | null;
    newClientsYtd: number;
    newClientsMonth: number;
    winRatePct: number | null;
    closedYtd: number; // won + lost, dated this year
    newValue: number; // won YTD from NEW sources (excludes returning / retainer renewals)
    returningValue: number; // won YTD from returning clients + current-retainer add-ons
    oneOffWon: number; // one-time project value won YTD
  };
  // Consistent retainer business — the recurring base, from the All Accounts board.
  retainer: { count: number; mrr: number; arr: number };
  health: {
    forecastMonth: number; // weighted value of open deals closing this month
    forecastQuarter: number; // weighted value of open deals closing this quarter
    runRateTtm: number; // won over the trailing 12 months
    runRate2026: number; // 2026 bookings annualized (pro-rated pace)
    projectRunRate: number; // one-off project revenue annualized from 2026 YTD
    allInAnnual: number; // retainer ARR + project run-rate (all-in annual revenue pace)
    avgOpen: number; // average open deal value
    avgWon: number; // average won deal value (YTD)
    cycleDays: number | null; // avg days created → won (YTD)
    agingCount: number; // open deals older than 45 days
    agingAvg: number; // average age of open deals, days
    yearFraction: number; // share of the calendar year elapsed (for goal pacing)
  };
  generatedAt: string;
  // Per-person filtering (set only on the top-level team object). `people` lists
  // every BD/AM seen on open or won deals; `byPerson` holds a split-credit
  // pipeline scoped to each one (a combined deal counts a fraction per owner).
  people?: string[];
  byPerson?: Record<string, SalesPipeline>;
  // Full deal lists for the drill-downs (set only on the team object; unsplit
  // Monday values). The UI filters these by owner for a person view. `allOpen`
  // is every open deal; `wonThisMonth` is deals closed Won this calendar month.
  allOpen?: OpenDeal[];
  wonThisMonth?: OpenDeal[];
};

function token() {
  const t = process.env.MONDAY_API_TOKEN;
  if (!t) throw new Error("MONDAY_API_TOKEN is not set");
  return t;
}

type RawItem = { id: string; name: string; column_values: Array<{ id: string; text: string | null }> };

async function mf<T>(query: string): Promise<T> {
  const res = await fetch(MONDAY_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token(), "API-Version": "2024-10" },
    body: JSON.stringify({ query }),
    next: { revalidate: 120 },
  });
  if (!res.ok) throw new Error(`Monday API HTTP ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
  const body = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (body.errors?.length) throw new Error(`Monday API: ${body.errors.map((e) => e.message).join("; ")}`);
  if (!body.data) throw new Error("Monday API returned no data");
  return body.data;
}

const colsFragment = `id name column_values(ids: ${JSON.stringify(COL_IDS)}) { id text }`;

async function fetchAll(rules: string, cap = 12): Promise<RawItem[]> {
  const out: RawItem[] = [];
  const first = await mf<{ boards: Array<{ items_page: { cursor: string | null; items: RawItem[] } }> }>(
    `query { boards(ids: ${BOARD}) { items_page(limit: 250, query_params: { operator: and, rules: [${rules}] }) { cursor items { ${colsFragment} } } } }`
  );
  const page = first.boards?.[0]?.items_page;
  if (!page) return out;
  out.push(...page.items);
  let cursor = page.cursor;
  let i = 1;
  while (cursor && i < cap) {
    const next = await mf<{ next_items_page: { cursor: string | null; items: RawItem[] } }>(
      `query { next_items_page(limit: 250, cursor: ${JSON.stringify(cursor)}) { cursor items { ${colsFragment} } } }`
    );
    out.push(...next.next_items_page.items);
    cursor = next.next_items_page.cursor;
    i++;
  }
  return out;
}

// The active retainer base, from the All Accounts board's "Active Retainer
// Clients" group: how many clients, and their combined monthly spend (MRR).
async function fetchRetainerBase(): Promise<{ count: number; mrr: number; arr: number }> {
  try {
    const acctIds = JSON.stringify(Object.values(ACCT));
    const data = await mf<{ boards: Array<{ groups: Array<{ items_page: { cursor: string | null; items: RawItem[] } }> }> }>(
      `query { boards(ids: ${ACCOUNTS_BOARD}) { groups(ids: ["${RETAINER_GROUP}"]) { items_page(limit: 250) { cursor items { id name column_values(ids: ${acctIds}) { id text } } } } } }`
    );
    const items = data.boards?.[0]?.groups?.[0]?.items_page?.items ?? [];
    let count = 0;
    let mrr = 0;
    for (const it of items) {
      const cv = rowMap(it);
      if ((cv.get(ACCT.type) || "") !== "Retainer") continue;
      count += 1;
      mrr += Number((cv.get(ACCT.spend) || "").replace(/[^0-9.\-]/g, "")) || 0;
    }
    return { count, mrr: Math.round(mrr), arr: Math.round(mrr * 12) };
  } catch {
    return { count: 0, mrr: 0, arr: 0 };
  }
}

function rowMap(it: RawItem): Map<string, string | null> {
  return new Map(it.column_values.map((c) => [c.id, c.text]));
}
function num(v: string | null | undefined): number {
  if (!v) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function easternToday(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function dayDiff(a: string, b: string): number {
  return Math.round((new Date(`${a}T12:00:00`).getTime() - new Date(`${b}T12:00:00`).getTime()) / 86400000);
}
function lastMonths(n: number, todayIso: string): { key: string; label: string }[] {
  const [y, m] = todayIso.split("-").map(Number);
  const out: { key: string; label: string }[] = [];
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(Date.UTC(y, m - 1 - i, 1));
    const key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    out.push({ key, label: d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) });
  }
  return out;
}

function ownersOf(v: string | null | undefined): string[] {
  return (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);
}

export async function loadSalesPipeline(): Promise<SalesPipeline | null> {
  if (!process.env.MONDAY_API_TOKEN) return null;

  const today = easternToday();
  const year = today.slice(0, 4);
  const month = today.slice(0, 7);
  const months = lastMonths(12, today);
  const windowStart = `${months[0].key}-01`; // first day, 12 months back
  const yearEnd = `${year}-12-31`;
  const weekOut = (() => {
    const d = new Date(`${today}T12:00:00`);
    d.setDate(d.getDate() + 7);
    return d.toISOString().slice(0, 10);
  })();
  const prevMonthKey = months[months.length - 2]?.key ?? "";
  const todayMs = new Date(`${today}T12:00:00`).getTime();
  const LEAD_WEEKS = 8;
  const LEAD_MONTHS = 6;
  const leadsSince = (() => {
    // Far enough back to cover both the 8-week and the 6-month lead views: the
    // 1st of the earliest month in range.
    const d = new Date(`${today}T12:00:00`);
    d.setMonth(d.getMonth() - (LEAD_MONTHS - 1), 1);
    return d.toISOString().slice(0, 10);
  })();
  const dayOfYear = dayDiff(today, `${year}-01-01`) + 1;
  const yearFraction = Math.min(1, Math.max(dayOfYear, 1) / 365);

  const [openRaw, wonRaw, lostRaw, leadsRaw, retainer] = await Promise.all([
    fetchAll(`{column_id: "${COLS.status}", compare_value: [${OPEN_STAGES.join(",")}], operator: any_of}`),
    fetchAll(`{column_id: "${COLS.status}", compare_value: [${STAGE.won}], operator: any_of}, {column_id: "${COLS.close}", compare_value: ["${windowStart}", "${yearEnd}"], operator: between}`),
    fetchAll(`{column_id: "${COLS.status}", compare_value: [${STAGE.lost}], operator: any_of}, {column_id: "${COLS.close}", compare_value: ["${year}-01-01", "${yearEnd}"], operator: between}`),
    fetchAll(`{column_id: "${COLS.creation}", compare_value: ["${leadsSince}", "${today}"], operator: between}`, 8),
    fetchRetainerBase(),
  ]);

  // ---- Typed raw lists (owners carried so a combined deal can be split) ----
  const openDeals: OpenDeal[] = openRaw.map((it) => {
    const cv = rowMap(it);
    const owners = ownersOf(cv.get(COLS.person));
    const value = num(cv.get(COLS.value));
    const stage = cv.get(COLS.status) ?? "";
    const rawProb = num(cv.get(COLS.prob));
    // Use the deal's own probability; fall back to a stage default when blank so
    // the weighted forecast reflects it instead of treating it as $0.
    const prob = rawProb > 0 ? rawProb : (STAGE_PROB[stage] ?? 0);
    const tier = cv.get(COLS.rank) ?? null;
    return {
      id: it.id,
      name: it.name,
      url: `${BASE}/boards/${BOARD}/pulses/${it.id}`,
      company: cv.get(COLS.company) || cv.get(COLS.property) || it.name,
      owners,
      owner: owners[0] ?? "Unassigned",
      stage,
      dealType: cv.get(COLS.dealType) ?? "",
      created: cv.get(COLS.creation) || null,
      serviceType: cv.get(COLS.service) ?? "",
      value,
      prob,
      weighted: Math.round(value * (prob / 100)),
      closeDate: cv.get(COLS.close) || null,
      tier,
      hot: !!tier && tier.includes("Tier 1"),
      stalled: !!tier && tier.includes("Tier 4"),
    };
  });
  const wonRows: WonRow[] = wonRaw.map((it) => {
    const cv = rowMap(it);
    return {
      value: num(cv.get(COLS.value)),
      close: cv.get(COLS.close) || "",
      type: cv.get(COLS.dealType) || "",
      source: cv.get(COLS.leadSource) || "",
      vertical: cv.get(COLS.vertical) || "Other",
      service: cv.get(COLS.service) || "",
      created: cv.get(COLS.creation) || "",
      owners: ownersOf(cv.get(COLS.person)),
      company: (cv.get(COLS.company) || it.name).trim(),
    };
  });
  const lostRows: LostRow[] = lostRaw.map((it) => {
    const cv = rowMap(it);
    return { owners: ownersOf(cv.get(COLS.person)), close: cv.get(COLS.close) || "" };
  });
  const leadRows: LeadRow[] = leadsRaw.map((it) => {
    const cv = rowMap(it);
    return { created: cv.get(COLS.creation) || "", owners: ownersOf(cv.get(COLS.person)) };
  });

  // Build a full pipeline rollup. With `person` set, every money figure is scoped
  // to that BD/AM and a combined deal counts a split share (value ÷ #owners), so
  // two people on one deal each see half. Team-level context the data can't
  // attribute to a person (the retainer base / all-in company pace) stays whole.
  function aggregate(person?: string): SalesPipeline {
    const share = (owners: string[]) => (person ? 1 / Math.max(1, owners.length) : 1);

    // ---- Open pipeline ----
    const open: OpenDeal[] = (person ? openDeals.filter((d) => d.owners.includes(person)) : openDeals).map((d) => {
      const f = share(d.owners);
      return f === 1 ? d : { ...d, value: d.value * f, weighted: d.weighted * f };
    });

    const openValue = open.reduce((s, d) => s + d.value, 0);
    const openWeighted = open.reduce((s, d) => s + d.weighted, 0);

    const byStageMap = new Map<string, StageBar>();
    for (const d of open) {
      const b = byStageMap.get(d.stage) ?? { stage: d.stage, count: 0, value: 0 };
      b.count += 1;
      b.value += d.value;
      byStageMap.set(d.stage, b);
    }
    const byStage = FUNNEL_ORDER.map((s) => byStageMap.get(s) ?? { stage: s, count: 0, value: 0 });
    const top = [...open].sort((a, b) => b.value - a.value).slice(0, 6);

    const closingThisWeek = open
      .filter((d) => d.closeDate && d.closeDate >= today && d.closeDate <= weekOut)
      .sort((a, b) => (a.closeDate! < b.closeDate! ? -1 : 1));
    const overdue = open
      .filter((d) => d.closeDate && d.closeDate < today)
      .sort((a, b) => (a.closeDate! < b.closeDate! ? -1 : 1));
    const hot = open.filter((d) => d.hot);
    const stalled = open.filter((d) => d.stalled);

    // Next best move: the hottest deal with the soonest (future) close date.
    const nextBest =
      [...open]
        .filter((d) => d.closeDate && d.closeDate >= today)
        .sort((a, b) => {
          if (a.hot !== b.hot) return a.hot ? -1 : 1;
          if (a.closeDate !== b.closeDate) return a.closeDate! < b.closeDate! ? -1 : 1;
          return b.value - a.value;
        })[0] ?? null;

    // By owner (open pipeline) — each owner credited a split share of the deal.
    const ownerMap = new Map<string, OwnerStat>();
    for (const d of open) {
      const names = d.owners.length ? d.owners : ["Unassigned"];
      const each = d.value / names.length;
      for (const o of names) {
        const os = ownerMap.get(o) ?? { owner: o, count: 0, value: 0 };
        os.count += 1;
        os.value += each;
        ownerMap.set(o, os);
      }
    }
    const byOwner = [...ownerMap.values()].sort((a, b) => b.value - a.value).slice(0, 6);

    // Deal mix — one-off projects vs retainer opportunities (open pipeline).
    let oneOff = 0;
    let recurring = 0;
    let oneOffCount = 0;
    let recurringCount = 0;
    for (const d of open) {
      if (ONE_OFF_TYPES.has(d.dealType)) {
        oneOff += d.value;
        oneOffCount += 1;
      } else if (d.dealType) {
        recurring += d.value;
        recurringCount += 1;
      }
    }

    // Service types being sold (open pipeline). Deals can carry several; each
    // service gets the deal's value, so this shows demand, not a clean split.
    const svcMap = new Map<string, ServiceStat>();
    for (const d of open) {
      const svcs = d.serviceType.split(",").map((s) => s.trim()).filter(Boolean);
      for (const s of svcs.length ? svcs : ["Unspecified"]) {
        const st = svcMap.get(s) ?? { service: s, value: 0, count: 0 };
        st.value += d.value;
        st.count += 1;
        svcMap.set(s, st);
      }
    }
    const serviceTypes = [...svcMap.values()].sort((a, b) => b.value - a.value).slice(0, 8);

    // ---- Won: monthly trend + YTD + this/last month + new clients + leaders ----
    const wonList = person ? wonRows.filter((w) => w.owners.includes(person)) : wonRows;
    const vertMap = new Map<string, VerticalStat>();
    let cycleSum = 0;
    let cycleCount = 0;
    const bucket = new Map<string, number>(months.map((m) => [m.key, 0]));
    const bucketOne = new Map<string, number>(months.map((m) => [m.key, 0])); // one-time projects won / month
    const bucketRet = new Map<string, number>(months.map((m) => [m.key, 0])); // NEW retainer value won / month
    const bucketNew = new Map<string, number>(months.map((m) => [m.key, 0])); // all NEW business won / month
    const bucketCount = new Map<string, number>(months.map((m) => [m.key, 0])); // won deal count / month (for the month stepper)
    let ytdValue = 0;
    let ytdCount = 0;
    let monthValue = 0;
    let monthCount = 0;
    let lastMonthValue = 0;
    let newValue = 0; // won YTD from new sources
    let returningValue = 0; // won YTD from returning clients / retainer add-ons
    let oneOffWon = 0; // one-time project value won YTD
    const newYtd = new Set<string>();
    const newMonth = new Set<string>();
    const leaderMap = new Map<string, OwnerStat>();

    for (const w of wonList) {
      const f = share(w.owners);
      const value = w.value * f;
      const close = w.close;
      const mk = close.slice(0, 7);
      const t = w.type;
      const src = w.source;
      // New business = not from a returning / existing client. A Renewal is
      // existing-client money whatever its Lead Source says.
      const notReturning = !RETURNING_SOURCES.has(src) && t !== "Renewal";
      if (bucket.has(mk)) {
        bucket.set(mk, (bucket.get(mk) ?? 0) + value); // all closed revenue
        bucketCount.set(mk, (bucketCount.get(mk) ?? 0) + 1); // deals won that month
        if (ONE_OFF_TYPES.has(t)) bucketOne.set(mk, (bucketOne.get(mk) ?? 0) + value);
        if (RECURRING_TYPES.has(t) && notReturning) bucketRet.set(mk, (bucketRet.get(mk) ?? 0) + value); // new retainers only
        if (notReturning) bucketNew.set(mk, (bucketNew.get(mk) ?? 0) + value); // all new business
      }
      if (mk === prevMonthKey) lastMonthValue += value;

      if (!close.startsWith(year)) continue; // YTD metrics only
      const company = w.company;
      const isNew = notReturning && RECURRING_TYPES.has(t);
      ytdValue += value;
      ytdCount += 1;
      if (!notReturning) returningValue += value; // renewals + current-retainer add-ons
      else newValue += value;
      if (ONE_OFF_TYPES.has(t)) oneOffWon += value;
      const vert = w.vertical || "Other";
      const vs = vertMap.get(vert) ?? { vertical: vert, value: 0, count: 0 };
      vs.value += value;
      vs.count += 1;
      vertMap.set(vert, vs);
      const createdW = w.created;
      if (createdW && close) {
        const d = dayDiff(close, createdW);
        if (d >= 0 && d < 1000) {
          cycleSum += d;
          cycleCount += 1;
        }
      }
      if (isNew && company) newYtd.add(company.toLowerCase());
      if (close.startsWith(month)) {
        monthValue += value;
        monthCount += 1;
        if (isNew && company) newMonth.add(company.toLowerCase());
        // Leaderboard — each BD/AM on the deal credited a split share.
        const names = w.owners;
        const each = w.value / Math.max(1, names.length);
        for (const o of names) {
          const os = leaderMap.get(o) ?? { owner: o, count: 0, value: 0 };
          os.count += 1;
          os.value += each;
          leaderMap.set(o, os);
        }
      }
    }

    const monthly: MonthPoint[] = months.map((m) => ({
      key: m.key,
      label: m.label,
      value: Math.round(bucket.get(m.key) ?? 0),
      oneTime: Math.round(bucketOne.get(m.key) ?? 0),
      retainer: Math.round(bucketRet.get(m.key) ?? 0),
      newBusiness: Math.round(bucketNew.get(m.key) ?? 0),
      count: bucketCount.get(m.key) ?? 0,
      current: m.key === month,
    }));
    const monthlyAvg = Math.round(monthly.reduce((s, p) => s + p.value, 0) / Math.max(1, monthly.length));
    const leaders = [...leaderMap.values()].sort((a, b) => b.value - a.value).slice(0, 5);
    const wonByVertical = [...vertMap.values()].sort((a, b) => b.value - a.value).slice(0, 6);

    // New leads per week — deals created in the last 8 weeks, bucketed. Counts
    // (not dollars), so a shared lead shows for each of its owners.
    const leadList = person ? leadRows.filter((l) => l.owners.includes(person)) : leadRows;
    const leadCounts = new Array(LEAD_WEEKS).fill(0) as number[];
    for (const l of leadList) {
      const c = l.created;
      if (!c) continue;
      const days = Math.floor((todayMs - new Date(`${c}T12:00:00`).getTime()) / 86400000);
      const wk = Math.floor(days / 7);
      if (wk >= 0 && wk < LEAD_WEEKS) leadCounts[LEAD_WEEKS - 1 - wk] += 1;
    }
    const newLeads: WeekPoint[] = Array.from({ length: LEAD_WEEKS }, (_, i) => {
      const d = new Date(todayMs);
      d.setDate(d.getDate() - 7 * (LEAD_WEEKS - 1 - i));
      return { label: d.toLocaleDateString("en-US", { month: "short", day: "numeric" }), count: leadCounts[i] };
    });

    // New leads per month — same created-deals data, bucketed by calendar month.
    const monthKeys = Array.from({ length: LEAD_MONTHS }, (_, i) => {
      const d = new Date(`${today}T12:00:00`);
      d.setMonth(d.getMonth() - (LEAD_MONTHS - 1 - i), 1);
      return { key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, label: d.toLocaleDateString("en-US", { month: "short" }) };
    });
    const monthLeadCount = new Map(monthKeys.map((m) => [m.key, 0]));
    for (const l of leadList) {
      const c = l.created;
      if (!c) continue;
      const key = c.slice(0, 7);
      if (monthLeadCount.has(key)) monthLeadCount.set(key, (monthLeadCount.get(key) ?? 0) + 1);
    }
    const newLeadsMonthly: WeekPoint[] = monthKeys.map((m) => ({ label: m.label, count: monthLeadCount.get(m.key) ?? 0 }));

    // Forecast (weighted, closing this month / quarter) + aging, over open deals.
    const qStartM = Math.floor((Number(month.slice(5, 7)) - 1) / 3) * 3 + 1;
    let forecastMonth = 0;
    let forecastQuarter = 0;
    let agingCount = 0;
    let ageSum = 0;
    let ageN = 0;
    for (const d of open) {
      if (d.closeDate && d.closeDate.startsWith(month)) forecastMonth += d.weighted;
      if (d.closeDate && d.closeDate.startsWith(year)) {
        const m = Number(d.closeDate.slice(5, 7));
        if (m >= qStartM && m <= qStartM + 2) forecastQuarter += d.weighted;
      }
      if (d.created) {
        const age = dayDiff(today, d.created);
        if (age >= 0) {
          ageSum += age;
          ageN += 1;
          if (age > 45) agingCount += 1;
        }
      }
    }
    const agingAvg = ageN ? Math.round(ageSum / ageN) : 0;

    // Forward forecast: weighted open pipeline by expected close month, the next
    // 6 months (current month first). Deals already past their close date, with
    // no date, or beyond the window don't land in a forward bucket.
    const FC_MONTHS = 6;
    const [fy, fm] = month.split("-").map(Number);
    const fcKeys = Array.from({ length: FC_MONTHS }, (_, i) => {
      const d = new Date(Date.UTC(fy, fm - 1 + i, 1));
      return { key: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`, label: d.toLocaleDateString("en-US", { month: "short", timeZone: "UTC" }) };
    });
    const fcW = new Map<string, number>(fcKeys.map((m) => [m.key, 0]));
    const fcC = new Map<string, number>(fcKeys.map((m) => [m.key, 0]));
    for (const d of open) {
      if (!d.closeDate) continue;
      const k = d.closeDate.slice(0, 7);
      if (fcW.has(k)) {
        fcW.set(k, (fcW.get(k) ?? 0) + d.weighted);
        fcC.set(k, (fcC.get(k) ?? 0) + 1);
      }
    }
    const forecastByMonth = fcKeys.map((m) => ({ key: m.key, label: m.label, weighted: Math.round(fcW.get(m.key) ?? 0), count: fcC.get(m.key) ?? 0 }));

    const runRateTtm = monthly.reduce((s, p) => s + p.value, 0);
    // Pro-rated 2026 pace: YTD bookings annualized by the fraction of the year gone.
    const runRate2026 = Math.round(ytdValue / yearFraction);
    const projectRunRate = Math.round(oneOffWon / yearFraction);
    // All-in annual revenue pace: the recurring retainer base (ARR) + annualized
    // one-off project work. The retainer base is company-level (not attributable
    // to one rep), so it stays whole even in a person-scoped view.
    const allInAnnual = retainer.arr + projectRunRate;
    const avgOpen = open.length ? Math.round(openValue / open.length) : 0;
    const avgWon = ytdCount ? Math.round(ytdValue / ytdCount) : 0;
    const cycleDays = cycleCount ? Math.round(cycleSum / cycleCount) : null;

    // Lost YTD (for win rate) — scoped to the person's lost deals when filtered.
    const lostYtd = (person ? lostRows.filter((l) => l.owners.includes(person)) : lostRows).filter((l) => l.close.startsWith(year)).length;
    const closedYtd = ytdCount + lostYtd;
    const winRatePct = closedYtd > 0 ? Math.round((ytdCount / closedYtd) * 100) : null;

    const momPct = lastMonthValue > 0 ? Math.round(((monthValue - lastMonthValue) / lastMonthValue) * 100) : null;

    return {
      open: { count: open.length, value: Math.round(openValue), weighted: Math.round(openWeighted), byStage, top, nextBest },
      closingThisWeek,
      overdue,
      hot: { count: hot.length, value: Math.round(hot.reduce((s, d) => s + d.value, 0)) },
      stalled: { count: stalled.length, value: Math.round(stalled.reduce((s, d) => s + d.value, 0)) },
      byOwner,
      leaders,
      mix: { oneOff: Math.round(oneOff), recurring: Math.round(recurring), total: Math.round(openValue), oneOffCount, recurringCount },
      serviceTypes,
      wonByVertical,
      newLeads,
      newLeadsMonthly,
      monthly,
      monthlyAvg,
      forecastByMonth,
      won: {
        ytdValue: Math.round(ytdValue),
        ytdCount,
        monthValue: Math.round(monthValue),
        monthCount,
        lastMonthValue: Math.round(lastMonthValue),
        momPct,
        newClientsYtd: newYtd.size,
        newClientsMonth: newMonth.size,
        winRatePct,
        closedYtd,
        newValue: Math.round(newValue),
        returningValue: Math.round(returningValue),
        oneOffWon: Math.round(oneOffWon),
      },
      retainer,
      health: { forecastMonth: Math.round(forecastMonth), forecastQuarter: Math.round(forecastQuarter), runRateTtm, runRate2026, projectRunRate, allInAnnual, avgOpen, avgWon, cycleDays, agingCount, agingAvg, yearFraction },
      generatedAt: new Date().toISOString(),
    };
  }

  const team = aggregate();
  const people = Array.from(new Set([...openDeals.flatMap((d) => d.owners), ...wonRows.flatMap((w) => w.owners)]))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b));
  const byPerson: Record<string, SalesPipeline> = {};
  for (const p of people) byPerson[p] = aggregate(p);

  // Deals closed Won this calendar month, shaped like OpenDeal so the UI can open
  // them in the deal drawer and list them in the "Won this month" drill-down.
  const wonThisMonth: OpenDeal[] = wonRaw
    .map((it) => ({ it, cv: rowMap(it) }))
    .filter(({ cv }) => (cv.get(COLS.close) || "").startsWith(month))
    .map(({ it, cv }) => {
      const owners = ownersOf(cv.get(COLS.person));
      const value = num(cv.get(COLS.value));
      return {
        id: it.id,
        name: it.name,
        url: `${BASE}/boards/${BOARD}/pulses/${it.id}`,
        company: cv.get(COLS.company) || cv.get(COLS.property) || it.name,
        owners,
        owner: owners[0] ?? "Unassigned",
        stage: "Won",
        dealType: cv.get(COLS.dealType) ?? "",
        created: cv.get(COLS.creation) || null,
        serviceType: cv.get(COLS.service) ?? "",
        value,
        prob: 100,
        weighted: value,
        closeDate: cv.get(COLS.close) || null,
        tier: null,
        hot: false,
        stalled: false,
      };
    })
    .sort((a, b) => ((a.closeDate ?? "") > (b.closeDate ?? "") ? -1 : 1));

  return { ...team, people, byPerson, allOpen: openDeals, wonThisMonth };
}
