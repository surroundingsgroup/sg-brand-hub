// Retention tracker — the active retainer book as a renewal + upsell pipeline,
// for AM managers. Reads the All Accounts board (7006568275, the source of truth
// for retainers) and surfaces each retainer's renewal timing, auto-renew, health
// and an editable Renewal Stage. Money is gated by the caller (lib/access).

const MONDAY_API_URL = "https://api.monday.com/v2";
const BASE = "https://nauticalnetwork.monday.com";
const BOARD = process.env.MONDAY_BOARD_ID_ACCOUNTS || "7006568275";

const COLS = {
  am: "person",
  type: "color_mm9c6095", // CLIENT TYPE (Retainer / Non-Retainer)
  spend: "numbers__1", // MONTHLY SPEND
  start: "date8__1", // CONTRACT START
  retentionDue: "date_1__1", // RETENTION DUE (≈60d before due — start the convo)
  contractDue: "date__1", // CONTRACT DUE (the renewal date)
  autoRenew: "color_mm9c6s8s", // AUTO RENEW (Yes / No)
  health: "status__1", // HEALTH (1–5)
  stage: "color_mm9js0s8", // RENEWAL STAGE (hub-added; blank/grey slot = "On Track")
  vertical: "color_mm9ce516",
  internalCo: "status9__1",
} as const;
const COL_IDS = Object.values(COLS);

export const RENEWAL_STAGES = ["On Track", "Renewal Due Soon", "In Conversation", "Upsell Opportunity", "At Risk", "Renewed", "Churned"] as const;
export type RenewalStage = (typeof RENEWAL_STAGES)[number];

export type HealthLevel = "green" | "yellow" | "red" | "none";

export type Retainer = {
  id: string;
  name: string;
  url: string;
  am: string;
  amAll: string[];
  monthlySpend: number;
  contractStart: string | null;
  retentionDue: string | null;
  contractDue: string | null;
  daysToDue: number | null;
  daysToRetention: number | null;
  autoRenew: boolean | null; // true = Yes, false = No, null = unset
  health: string;
  healthLevel: HealthLevel;
  stage: string;
  vertical: string;
  internalCo: string;
  window: "overdue" | "soon" | "auto" | "later" | "none"; // renewal window bucket
  atRisk: boolean;
};

function token() {
  const t = process.env.MONDAY_API_TOKEN;
  if (!t) throw new Error("MONDAY_API_TOKEN is not set");
  return t;
}

async function mf<T>(query: string): Promise<T> {
  const res = await fetch(MONDAY_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token(), "API-Version": "2025-10" },
    body: JSON.stringify({ query }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Monday API HTTP ${res.status}`);
  const body = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (body.errors?.length) throw new Error(body.errors.map((e) => e.message).join("; "));
  if (!body.data) throw new Error("Monday API returned no data");
  return body.data;
}

function daysUntil(iso: string | null): number | null {
  if (!iso) return null;
  const d = new Date(`${iso.length <= 10 ? iso + "T12:00:00" : iso}`);
  if (isNaN(d.getTime())) return null;
  const today = new Date();
  const t0 = new Date(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}T12:00:00`);
  return Math.round((d.getTime() - t0.getTime()) / 86_400_000);
}

function healthLevel(text: string): HealthLevel {
  const m = text.match(/\d/);
  if (m) {
    const n = Number(m[0]);
    if (n >= 4) return "green";
    if (n === 3) return "yellow";
    if (n >= 1) return "red";
  }
  const t = text.toLowerCase();
  if (/healthy|great|good|strong/.test(t)) return "green";
  if (/ok|fair|watch|neutral/.test(t)) return "yellow";
  if (/risk|poor|bad|churn|unhappy/.test(t)) return "red";
  return "none";
}

type RawItem = { id: string; name: string; group: { id: string; title: string } | null; column_values: Array<{ id: string; text: string | null }> };

/** The active retainer book (All Accounts board, CLIENT TYPE = Retainer, not in an inactive group). */
export async function fetchRetainers(): Promise<Retainer[]> {
  if (!process.env.MONDAY_API_TOKEN) return [];
  const frag = `id name group { id title } column_values(ids: ${JSON.stringify(COL_IDS)}) { id text }`;
  type Page = { cursor: string | null; items: RawItem[] };
  const first = await mf<{ boards: Array<{ items_page: Page }> }>(
    `query { boards(ids: ${BOARD}) { items_page(limit: 250) { cursor items { ${frag} } } } }`
  );
  let page: Page = first.boards?.[0]?.items_page ?? { cursor: null, items: [] };
  const raw: RawItem[] = [...page.items];
  let guard = 0;
  while (page.cursor && guard < 12) {
    const next = await mf<{ next_items_page: Page }>(`query { next_items_page(limit: 250, cursor: ${JSON.stringify(page.cursor)}) { cursor items { ${frag} } } }`);
    page = next.next_items_page;
    raw.push(...page.items);
    guard += 1;
  }

  const out: Retainer[] = [];
  for (const it of raw) {
    const cv = new Map(it.column_values.map((c) => [c.id, c.text ?? ""]));
    const type = (cv.get(COLS.type) ?? "").trim().toLowerCase();
    const groupTitle = (it.group?.title ?? "").toLowerCase();
    // Retainers only. Guard against "Non-Retainer", which contains "retainer".
    if (!type.includes("retainer") || type.includes("non")) continue;
    if (/inactive|cancel|churn|lost|transition/.test(groupTitle)) {
      // keep transitioned active retainers, drop clearly-inactive groups
      if (!/transition/.test(groupTitle)) continue;
    }
    const amAll = (cv.get(COLS.am) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const contractDue = cv.get(COLS.contractDue) || null;
    const retentionDue = cv.get(COLS.retentionDue) || null;
    const daysToDue = daysUntil(contractDue);
    const autoRenewText = (cv.get(COLS.autoRenew) ?? "").toLowerCase();
    const autoRenew = autoRenewText.includes("yes") ? true : autoRenewText.includes("no") ? false : null;
    const stage = cv.get(COLS.stage) ?? "";
    const health = cv.get(COLS.health) ?? "";
    const hl = healthLevel(health);

    let window: Retainer["window"] = "none";
    if (daysToDue != null) {
      if (daysToDue < 0 && stage !== "Renewed" && autoRenew !== true) window = "overdue";
      else if (daysToDue <= 90) window = "soon";
      else if (autoRenew === true) window = "auto";
      else window = "later";
    } else if (autoRenew === true) window = "auto";

    const atRisk = stage === "At Risk" || hl === "red" || window === "overdue";

    out.push({
      id: it.id,
      name: it.name,
      url: `${BASE}/boards/${BOARD}/pulses/${it.id}`,
      am: amAll[0] ?? "Unassigned",
      amAll,
      monthlySpend: Number((cv.get(COLS.spend) ?? "").replace(/[^0-9.]/g, "")) || 0,
      contractStart: cv.get(COLS.start) || null,
      retentionDue,
      contractDue,
      daysToDue,
      daysToRetention: daysUntil(retentionDue),
      autoRenew,
      health,
      healthLevel: hl,
      stage,
      vertical: cv.get(COLS.vertical) ?? "",
      internalCo: cv.get(COLS.internalCo) ?? "",
      window,
      atRisk,
    });
  }

  // Sort: at-risk first, then soonest renewal (nulls last), then name.
  const rank = (r: Retainer) => (r.atRisk ? 0 : 1);
  out.sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    const da = a.daysToDue ?? 99999;
    const db = b.daysToDue ?? 99999;
    if (da !== db) return da - db;
    return a.name.localeCompare(b.name);
  });
  return out;
}

/** Set a retainer's Renewal Stage on the All Accounts board. */
export async function setRenewalStage(itemId: string, stage: string): Promise<void> {
  if (!process.env.MONDAY_API_TOKEN) throw new Error("MONDAY_API_TOKEN is not set");
  const vals = JSON.stringify({ [COLS.stage]: stage ? { label: stage } : {} });
  await mf(
    `mutation { change_multiple_column_values(board_id: ${BOARD}, item_id: ${itemId}, column_values: ${JSON.stringify(vals)}) { id } }`
  );
}
