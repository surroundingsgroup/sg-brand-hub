// Growth stats — how many new leads (deals), prospects, and contacts were
// added over time, bucketed by week / month / quarter / year. Uses each
// item's built-in created_at. Heavier than the pipeline read (it scans the
// three boards), so it's cached longer and loaded in its own Suspense
// boundary on My Surroundings.

const MONDAY_API_URL = "https://api.monday.com/v2";

const BOARDS = {
  leads: process.env.MONDAY_BOARD_ID_DEALS || "9889817939",
  prospects: "9889827523",
};

export type GrowthGranularity = "week" | "month" | "quarter" | "year";
export type GrowthBucket = { label: string; leads: number; prospects: number };
export type GrowthStats = Record<GrowthGranularity, GrowthBucket[]>;

function token() {
  const t = process.env.MONDAY_API_TOKEN;
  if (!t) throw new Error("MONDAY_API_TOKEN is not set");
  return t;
}

async function mf<T>(query: string): Promise<T> {
  const res = await fetch(MONDAY_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token(), "API-Version": "2024-10" },
    body: JSON.stringify({ query }),
    next: { revalidate: 900 },
  });
  if (!res.ok) throw new Error(`Monday API HTTP ${res.status}`);
  const body = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (body.errors?.length) throw new Error(`Monday API: ${body.errors.map((e) => e.message).join("; ")}`);
  if (!body.data) throw new Error("Monday API returned no data");
  return body.data;
}

type Page = { cursor: string | null; items: Array<{ created_at: string | null }> };

/** Every item's created_at (ms) for a board. */
async function fetchCreatedMs(boardId: string): Promise<number[]> {
  const out: number[] = [];
  const first = await mf<{ boards: Array<{ items_page: Page }> }>(
    `query { boards(ids: ${boardId}) { items_page(limit: 500) { cursor items { created_at } } } }`
  );
  let page: Page = first.boards?.[0]?.items_page ?? { cursor: null, items: [] };
  const push = (p: Page) => {
    for (const it of p.items) {
      if (!it.created_at) continue;
      const t = Date.parse(it.created_at);
      if (Number.isFinite(t)) out.push(t);
    }
  };
  push(page);
  let guard = 0;
  while (page.cursor && guard < 20) {
    const next = await mf<{ next_items_page: Page }>(
      `query { next_items_page(limit: 500, cursor: ${JSON.stringify(page.cursor)}) { cursor items { created_at } } }`
    );
    page = next.next_items_page;
    push(page);
    guard += 1;
  }
  return out;
}

type Range = { start: number; end: number; label: string };

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

function buildRanges(gran: GrowthGranularity, now: Date): Range[] {
  const ranges: Range[] = [];
  if (gran === "week") {
    // 8 trailing 7-day windows ending today (inclusive).
    for (let i = 7; i >= 0; i--) {
      const end = startOfDay(new Date(now));
      end.setDate(end.getDate() - 7 * i + 1);
      const start = new Date(end);
      start.setDate(start.getDate() - 7);
      ranges.push({ start: start.getTime(), end: end.getTime(), label: end.toLocaleDateString("en-US", { month: "short", day: "numeric" }) });
    }
  } else if (gran === "month") {
    for (let i = 11; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      ranges.push({ start: start.getTime(), end: end.getTime(), label: start.toLocaleDateString("en-US", { month: "short" }) });
    }
  } else if (gran === "quarter") {
    const q = Math.floor(now.getMonth() / 3);
    for (let i = 5; i >= 0; i--) {
      const start = new Date(now.getFullYear(), (q - i) * 3, 1);
      const end = new Date(now.getFullYear(), (q - i + 1) * 3, 1);
      ranges.push({ start: start.getTime(), end: end.getTime(), label: `Q${Math.floor(start.getMonth() / 3) + 1} ’${String(start.getFullYear()).slice(2)}` });
    }
  } else {
    for (let i = 3; i >= 0; i--) {
      const start = new Date(now.getFullYear() - i, 0, 1);
      const end = new Date(now.getFullYear() - i + 1, 0, 1);
      ranges.push({ start: start.getTime(), end: end.getTime(), label: String(start.getFullYear()) });
    }
  }
  return ranges;
}

function countInto(ranges: Range[], ms: number[]): number[] {
  const counts = new Array(ranges.length).fill(0) as number[];
  for (const t of ms) {
    for (let i = 0; i < ranges.length; i++) {
      if (t >= ranges[i].start && t < ranges[i].end) {
        counts[i] += 1;
        break;
      }
    }
  }
  return counts;
}

export async function loadGrowthStats(): Promise<GrowthStats | null> {
  if (!process.env.MONDAY_API_TOKEN) return null;
  const [leads, prospects] = await Promise.all([fetchCreatedMs(BOARDS.leads), fetchCreatedMs(BOARDS.prospects)]);
  const now = new Date();
  const grans: GrowthGranularity[] = ["week", "month", "quarter", "year"];
  const out = {} as GrowthStats;
  for (const g of grans) {
    const ranges = buildRanges(g, now);
    const lc = countInto(ranges, leads);
    const pc = countInto(ranges, prospects);
    out[g] = ranges.map((r, i) => ({ label: r.label, leads: lc[i], prospects: pc[i] }));
  }
  return out;
}
