// Sales dashboard data — one read of the whole Deals board (9889817939),
// reduced to the compact arrays the mobile dashboard needs. The client does the
// period math (month / quarter / year) so switching periods is instant and
// needs no refetch. Sales team + leadership only (gated at the page).

const MONDAY_API_URL = "https://api.monday.com/v2";
const BASE = "https://nauticalnetwork.monday.com";
const BOARD = process.env.MONDAY_BOARD_ID_DEALS || "9889817939";

const COLS = {
  status: "status",
  value: "numeric_mkv5d5ew",
  prob: "numeric_mkv5gspy",
  close: "date4",
  company: "text_mm969c83",
  property: "text_mm97cf0x",
  person: "person",
  vertical: "color_mm96y6a6",
  dealType: "color_mkv5rf69",
  leadSource: "color_mkv53nze",
};
const COL_IDS = Object.values(COLS);

// Lead sources that mean existing-client money (not net-new business sold).
const RETURNING_SOURCES = new Set(["Returning Client", "Current Retainer / Add-On"]);

// Active (open) pipeline stages, earliest → latest.
export const ACTIVE_STAGES = ["Discovery Set", "Capabilities Review", "Proposal Sent", "Negotiation"] as const;

// Deal-type classification for the goal chart (labels match the live Deals board).
export const ONE_TIME_TYPES = ["One Time", "One-Time"] as const;
export const RETAINER_TYPES = ["Retainer", "Retainer Upsell", "Mix (One time + Recurring)", "Renewal"] as const;

// 2026 sales goals (annual). The dashboard pro-rates these to the viewed period.
export const SALES_GOALS = {
  totalAnnual: 2_000_000, // all-in revenue
  oneTimeMonthly: 40_000, // one-time / project work → 480k/yr
  oneTimeAnnual: 480_000,
  newRetainers: 12, // new retainer clients / yr
  retainerMinMonthly: 4_000, // min MRR per new retainer
  // 12 new retainers × $4k/mo × 12mo = booked retainer value goal.
  retainerAnnual: 12 * 4_000 * 12, // 576k/yr
  // The sales goal: net-new business sold = new retainers + one-off projects.
  newBusinessAnnual: 12 * 4_000 * 12 + 480_000, // 1.056M/yr
} as const;

export type WonDeal = { d: string; v: number; o: string; owners: string[]; vert: string; type: string; nb: boolean };
export type OpenDeal = {
  id: string;
  name: string;
  company: string;
  value: number;
  prob: number;
  stage: string;
  owner: string;
  owners: string[];
  type: string;
  closeDate: string | null;
  url: string;
};
export type StageBucket = { stage: string; count: number; value: number };

export type SalesData = {
  won: WonDeal[]; // every Won deal with a close date
  lostDates: string[]; // Lost close dates (for win-rate-over-time)
  open: OpenDeal[]; // active-stage deals (pipeline chart + top-open list)
  openByStage: StageBucket[]; // active stages, earliest → latest
  nurture: { count: number; value: number };
  totalWon: { count: number; value: number }; // all-time, for context
  people: string[]; // distinct deal owners (BD/AM), for the person filter
  generatedAt: string;
};

function token(): string {
  const t = process.env.MONDAY_API_TOKEN;
  if (!t) throw new Error("MONDAY_API_TOKEN is not set");
  return t;
}

async function mf<T>(query: string): Promise<T> {
  const res = await fetch(MONDAY_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token(), "API-Version": "2024-10" },
    body: JSON.stringify({ query }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Monday API HTTP ${res.status}`);
  const body = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (body.errors?.length) throw new Error(`Monday API: ${body.errors.map((e) => e.message).join("; ")}`);
  if (!body.data) throw new Error("Monday API returned no data");
  return body.data;
}

function num(v: string | null | undefined): number {
  if (!v) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function ownersOf(v: string | null | undefined): string[] {
  return (v ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

type RawItem = { id: string; name: string; column_values: Array<{ id: string; text: string | null }> };

export async function loadSalesDashboard(): Promise<SalesData | null> {
  if (!process.env.MONDAY_API_TOKEN) return null;

  const cols = `id name column_values(ids: ${JSON.stringify(COL_IDS)}) { id text }`;
  type Page = { cursor: string | null; items: RawItem[] };

  const first = await mf<{ boards: Array<{ items_page: Page }> }>(
    `query { boards(ids: ${BOARD}) { items_page(limit: 250) { cursor items { ${cols} } } } }`
  );
  let page: Page = first.boards?.[0]?.items_page ?? { cursor: null, items: [] };
  const raw: RawItem[] = [...page.items];
  let guard = 0;
  while (page.cursor && guard < 20) {
    const next = await mf<{ next_items_page: Page }>(
      `query { next_items_page(limit: 250, cursor: ${JSON.stringify(page.cursor)}) { cursor items { ${cols} } } }`
    );
    page = next.next_items_page;
    raw.push(...page.items);
    guard += 1;
  }

  const won: WonDeal[] = [];
  const lostDates: string[] = [];
  const open: OpenDeal[] = [];
  const stageMap = new Map<string, StageBucket>();
  for (const s of ACTIVE_STAGES) stageMap.set(s, { stage: s, count: 0, value: 0 });
  let nurtureCount = 0;
  let nurtureValue = 0;
  let totalWonCount = 0;
  let totalWonValue = 0;
  const people = new Set<string>();

  for (const it of raw) {
    const cv = new Map(it.column_values.map((c) => [c.id, c.text]));
    const stage = cv.get(COLS.status) ?? "";
    const value = num(cv.get(COLS.value));
    const owners = ownersOf(cv.get(COLS.person));
    for (const o of owners) people.add(o);
    const owner = owners[0] ?? "Unassigned";
    const vert = cv.get(COLS.vertical) || "Other";
    const type = cv.get(COLS.dealType) || "";
    const nb = !RETURNING_SOURCES.has(cv.get(COLS.leadSource) || "") && type !== "Renewal"; // net-new business (a renewal never is)
    const close = cv.get(COLS.close) || null;

    if (stage === "Won") {
      totalWonCount += 1;
      totalWonValue += value;
      if (close) won.push({ d: close, v: value, o: owner, owners, vert, type, nb });
      continue;
    }
    if (stage === "Lost") {
      if (close) lostDates.push(close);
      continue;
    }
    if (stage === "Nurture") {
      nurtureCount += 1;
      nurtureValue += value;
      continue;
    }
    const bucket = stageMap.get(stage);
    if (bucket) {
      bucket.count += 1;
      bucket.value += value;
      open.push({
        id: it.id,
        name: it.name,
        company: cv.get(COLS.company) || cv.get(COLS.property) || it.name,
        value,
        prob: num(cv.get(COLS.prob)),
        stage,
        owner,
        owners,
        type,
        closeDate: close,
        url: `${BASE}/boards/${BOARD}/pulses/${it.id}`,
      });
    }
  }

  open.sort((a, b) => b.value - a.value);

  return {
    won,
    lostDates,
    open,
    openByStage: ACTIVE_STAGES.map((s) => stageMap.get(s)!),
    nurture: { count: nurtureCount, value: nurtureValue },
    totalWon: { count: totalWonCount, value: totalWonValue },
    people: [...people].sort((a, b) => a.localeCompare(b)),
    generatedAt: new Date().toISOString(),
  };
}
