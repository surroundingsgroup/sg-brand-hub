// Kanban pipeline board — the deals from the Deals board (9889817939) across
// the active stages, for a drag-and-drop board on My Surroundings. Moving a
// card writes the Stage status back to Monday.
//
// Won/Lost are deliberately NOT drag targets here: marking a deal Won fires
// the client-board + invoice automations, so that stays a confirmed action.

const MONDAY_API_URL = "https://api.monday.com/v2";
const BASE = "https://nauticalnetwork.monday.com";
const BOARD = process.env.MONDAY_BOARD_ID_DEALS || "9889817939";

// The active pipeline stages, earliest → latest. These are the kanban columns
// and the only valid drag targets.
export const PIPELINE_STAGES = ["Discovery Set", "Capabilities Review", "Proposal Sent", "Negotiation"] as const;
export type PipelineStage = (typeof PIPELINE_STAGES)[number];

const STAGE_INDEX: Record<string, number> = {
  "Proposal Sent": 3,
  "Capabilities Review": 4,
  "Discovery Set": 9,
  Negotiation: 10,
};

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
  vertical: "color_mm96y6a6",
  nextStep: "text_mm9jvbgt",
  nextStepDate: "date_mm9jy4ct",
};
const COL_IDS = Object.values(COLS);

export type PipelineCard = {
  id: string;
  name: string;
  url: string;
  company: string;
  property: string;
  owner: string;
  owners: string[];
  stage: string;
  value: number;
  prob: number;
  weighted: number;
  closeDate: string | null;
  tier: string | null;
  hot: boolean;
  stalled: boolean;
  vertical: string;
  dealType: string;
  nextStep: string;
  nextStepDate: string | null;
};

function token() {
  const t = process.env.MONDAY_API_TOKEN;
  if (!t) throw new Error("MONDAY_API_TOKEN is not set");
  return t;
}

async function mf<T>(query: string, variables?: Record<string, unknown>): Promise<T> {
  const res = await fetch(MONDAY_API_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token(), "API-Version": "2024-10" },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`Monday API HTTP ${res.status}: ${(await res.text().catch(() => "")).slice(0, 300)}`);
  const body = (await res.json()) as { data?: T; errors?: Array<{ message: string }> };
  if (body.errors?.length) throw new Error(`Monday API: ${body.errors.map((e) => e.message).join("; ")}`);
  if (!body.data) throw new Error("Monday API returned no data");
  return body.data;
}

type RawItem = { id: string; name: string; column_values: Array<{ id: string; text: string | null }> };

function num(v: string | null | undefined): number {
  if (!v) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

export async function loadPipelineDeals(): Promise<{ cards: PipelineCard[]; reps: string[] } | null> {
  if (!process.env.MONDAY_API_TOKEN) return null;

  const openStages = PIPELINE_STAGES.map((s) => STAGE_INDEX[s]).join(",");
  const colsFragment = `id name column_values(ids: ${JSON.stringify(COL_IDS)}) { id text }`;

  type Page = { cursor: string | null; items: RawItem[] };
  const firstData = await mf<{ boards: Array<{ items_page: Page }> }>(
    `query { boards(ids: ${BOARD}) { items_page(limit: 250, query_params: { operator: and, rules: [{column_id: "${COLS.status}", compare_value: [${openStages}], operator: any_of}] }) { cursor items { ${colsFragment} } } } }`
  );
  let page: Page = firstData.boards?.[0]?.items_page ?? { cursor: null, items: [] };
  const raw: RawItem[] = [...page.items];
  let guard = 0;
  while (page.cursor && guard < 12) {
    const nextData = await mf<{ next_items_page: Page }>(
      `query { next_items_page(limit: 250, cursor: ${JSON.stringify(page.cursor)}) { cursor items { ${colsFragment} } } }`
    );
    page = nextData.next_items_page;
    raw.push(...page.items);
    guard += 1;
  }

  const cards: PipelineCard[] = raw.map((it) => {
    const cv = new Map(it.column_values.map((c) => [c.id, c.text]));
    const owners = (cv.get(COLS.person) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const value = num(cv.get(COLS.value));
    const prob = num(cv.get(COLS.prob));
    const tier = cv.get(COLS.rank) ?? null;
    return {
      id: it.id,
      name: it.name,
      url: `${BASE}/boards/${BOARD}/pulses/${it.id}`,
      company: cv.get(COLS.company) || cv.get(COLS.property) || it.name,
      property: cv.get(COLS.property) || "",
      owners,
      owner: owners[0] ?? "Unassigned",
      stage: cv.get(COLS.status) ?? "",
      value,
      prob,
      weighted: Math.round(value * (prob / 100)),
      closeDate: cv.get(COLS.close) || null,
      tier,
      hot: !!tier && tier.includes("Tier 1"),
      stalled: !!tier && tier.includes("Tier 4"),
      vertical: cv.get(COLS.vertical) || "",
      dealType: cv.get(COLS.dealType) || "",
      nextStep: cv.get(COLS.nextStep) || "",
      nextStepDate: cv.get(COLS.nextStepDate) || null,
    };
  });

  const reps = Array.from(new Set(cards.flatMap((c) => c.owners))).sort();
  return { cards, reps };
}

/** Write a deal's Stage. Only the active pipeline stages are allowed here. */
export async function setDealStage(dealId: string, stage: string): Promise<void> {
  if (!(PIPELINE_STAGES as readonly string[]).includes(stage)) {
    throw new Error(`"${stage}" is not a drag-allowed stage.`);
  }
  await mf(
    `mutation Move($board: ID!, $item: ID!, $value: String!) {
      change_simple_column_value(board_id: $board, item_id: $item, column_id: "${COLS.status}", value: $value) { id }
    }`,
    { board: BOARD, item: dealId, value: stage }
  );
}

// ── Deal detail + write-layer (work the CRM from the hub) ─────────────────────

export const DEAL_COLS = {
  stage: "status",
  value: "numeric_mkv5d5ew",
  prob: "numeric_mkv5gspy",
  close: "date4",
  dealType: "color_mkv5rf69",
  leadSource: "color_mkv53nze",
  vertical: "color_mm96y6a6",
  rank: "color_mm3a5n1x",
  brand: "color_mkv5zej5",
  service: "dropdown_mm3y4f8n",
  company: "text_mm969c83",
  property: "text_mm97cf0x",
  person: "person",
  nextStep: "text_mm9jvbgt",
  nextStepDate: "date_mm9jy4ct",
  lostReason: "color_mm9j7p9z",
} as const;

// Editable option lists, straight from the Deals board's column settings.
export const DEAL_OPTIONS = {
  stage: ["Discovery Set", "Capabilities Review", "Proposal Sent", "Negotiation", "Won", "Lost", "Nurture"],
  dealType: ["Retainer", "One Time", "Mix (One time + Recurring)", "Renewal", "Retainer Upsell"],
  leadSource: ["Referral", "Network", "In-Person", "Website Inbound", "Event / Show", "Cold Call", "Call In", "Win Back", "Prospecting", "Returning Client", "Current Retainer / Add-On", "Email — Inbound", "Email — Outbound", "Text / WhatsApp", "LinkedIn", "IG DM — Inbound", "IG DM — Outbound", "Instagram — Surroundings", "Instagram — Nautical"],
  vertical: ["Marine", "Multifamily", "Real Estate & Development", "Hospitality & Experiences", "Private Aviation", "Automotive", "Resorts & Travel", "Luxury Goods", "Other"],
  rank: ["High Urgency - Tier 1", "Active Opp - Tier 2", "Early/Nurture - Tier 3", "Cold/Stalled - Tier 4"],
  brand: ["Surroundings Group", "Nautical Network", "Hive Digital Marketing"],
  service: ["Content", "Social Media", "Website", "Brand Strategy", "Distribution", "Events", "Paid Ads", "Travel Quote", "Influencer"],
  lostReason: ["Price / Budget", "Timing / Not now", "Went with competitor", "No response / Ghosted", "Not a fit", "Lost to in-house", "Other"],
} as const;

export type DealField = "stage" | "value" | "prob" | "close" | "dealType" | "leadSource" | "vertical" | "rank" | "brand" | "service" | "company" | "property" | "owner" | "nextStep" | "nextStepDate" | "lostReason";

export type DealDetail = {
  id: string;
  name: string;
  url: string;
  stage: string;
  value: number;
  prob: number;
  closeDate: string | null;
  dealType: string;
  leadSource: string;
  vertical: string;
  rank: string;
  brand: string;
  service: string[];
  company: string;
  property: string;
  ownerNames: string[];
  ownerIds: string[];
  nextStep: string;
  nextStepDate: string | null;
  lostReason: string;
  createdAt: string | null;
};

/** Resolve Monday user ids → their emails (to impersonate a mailbox for the reply tracker). */
export async function fetchUserEmails(ids: string[]): Promise<string[]> {
  if (!process.env.MONDAY_API_TOKEN || !ids.length) return [];
  const data = await mf<{ users: Array<{ id: string; email: string | null }> }>(
    `query ($ids: [ID!]) { users(ids: $ids) { id email } }`,
    { ids }
  );
  return (data.users ?? []).map((u) => (u.email ?? "").trim().toLowerCase()).filter(Boolean);
}

/** Full-column read of one deal, for the detail drawer. */
export async function fetchDealDetail(dealId: string): Promise<DealDetail | null> {
  if (!process.env.MONDAY_API_TOKEN) return null;
  const data = await mf<{ items: Array<{ id: string; name: string; created_at: string | null; column_values: Array<{ id: string; text: string | null; value: string | null }> }> }>(
    `query ($ids: [ID!]) { items(ids: $ids) { id name created_at column_values(ids: ${JSON.stringify(Object.values(DEAL_COLS))}) { id text value } } }`,
    { ids: [dealId] }
  );
  const it = data.items?.[0];
  if (!it) return null;
  const cv = new Map(it.column_values.map((c) => [c.id, c.text ?? ""]));
  const rawVal = new Map(it.column_values.map((c) => [c.id, c.value ?? ""]));
  const t = (id: string) => cv.get(id) ?? "";
  const list = (id: string) => (t(id) ? t(id).split(",").map((s) => s.trim()).filter(Boolean) : []);
  let ownerIds: string[] = [];
  try {
    const pv = JSON.parse(rawVal.get(DEAL_COLS.person) || "{}") as { personsAndTeams?: Array<{ id: number | string; kind: string }> };
    ownerIds = (pv.personsAndTeams ?? []).filter((p) => p.kind === "person").map((p) => String(p.id));
  } catch {
    /* no owner */
  }
  return {
    id: it.id,
    name: it.name,
    url: `${BASE}/boards/${BOARD}/pulses/${it.id}`,
    stage: t(DEAL_COLS.stage),
    value: num(t(DEAL_COLS.value)),
    prob: num(t(DEAL_COLS.prob)),
    closeDate: t(DEAL_COLS.close) || null,
    dealType: t(DEAL_COLS.dealType),
    leadSource: t(DEAL_COLS.leadSource),
    vertical: t(DEAL_COLS.vertical),
    rank: t(DEAL_COLS.rank),
    brand: t(DEAL_COLS.brand),
    service: list(DEAL_COLS.service),
    company: t(DEAL_COLS.company),
    property: t(DEAL_COLS.property),
    ownerNames: list(DEAL_COLS.person),
    ownerIds,
    nextStep: t(DEAL_COLS.nextStep),
    nextStepDate: t(DEAL_COLS.nextStepDate) || null,
    lostReason: t(DEAL_COLS.lostReason),
    createdAt: it.created_at ?? null,
  };
}

function columnValueFor(field: DealField, value: unknown): Record<string, unknown> {
  switch (field) {
    case "stage":
    case "dealType":
    case "leadSource":
    case "vertical":
    case "rank":
    case "brand":
    case "lostReason":
      return { [DEAL_COLS[field]]: value ? { label: String(value) } : {} };
    case "value":
    case "prob":
      return { [DEAL_COLS[field]]: String(Number(value) || 0) };
    case "close":
      return { [DEAL_COLS.close]: value ? { date: String(value) } : {} };
    case "nextStepDate":
      return { [DEAL_COLS.nextStepDate]: value ? { date: String(value) } : {} };
    case "service":
      return { [DEAL_COLS.service]: { labels: Array.isArray(value) ? (value as string[]) : [] } };
    case "company":
    case "property":
    case "nextStep":
      return { [DEAL_COLS[field]]: String(value ?? "") };
    case "owner":
      return { [DEAL_COLS.person]: { personsAndTeams: (Array.isArray(value) ? (value as string[]) : []).map((id) => ({ id: Number(id), kind: "person" })) } };
  }
}

// Stages a brand-new deal may be created in — never Won/Lost (those fire the
// client-board + invoice cascades on status change).
export const CREATE_STAGES = ["Discovery Set", "Capabilities Review", "Proposal Sent", "Negotiation", "Nurture"] as const;

/** Create a new deal. The deal name is the Monday item name. Returns the id.
 *  Rejects Won/Lost so the create path can never fire the won/lost automations. */
export async function createDeal(dealName: string, values: Partial<Record<DealField, unknown>>): Promise<string> {
  if (!process.env.MONDAY_API_TOKEN) throw new Error("MONDAY_API_TOKEN is not set");
  const name = (dealName ?? "").trim();
  if (!name) throw new Error("A deal needs a name.");
  const stage = values.stage ? String(values.stage) : "";
  if (stage && !(CREATE_STAGES as readonly string[]).includes(stage)) {
    throw new Error(`New deals can't start in "${stage}".`);
  }
  const cv: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v) && v.length === 0) continue;
    Object.assign(cv, columnValueFor(k as DealField, v));
  }
  const data = await mf<{ create_item: { id: string } }>(
    `mutation ($board: ID!, $name: String!, $vals: JSON!) { create_item(board_id: $board, item_name: $name, column_values: $vals) { id } }`,
    { board: BOARD, name, vals: JSON.stringify(cv) }
  );
  return data.create_item.id;
}

/** Write one editable field of a deal back to Monday. */
export async function setDealField(dealId: string, field: DealField, value: unknown): Promise<void> {
  if (!process.env.MONDAY_API_TOKEN) throw new Error("MONDAY_API_TOKEN is not set");
  await mf(
    `mutation ($board: ID!, $item: ID!, $vals: JSON!) {
      change_multiple_column_values(board_id: $board, item_id: $item, column_values: $vals) { id }
    }`,
    { board: BOARD, item: dealId, vals: JSON.stringify(columnValueFor(field, value)) }
  );
}

// ── Activity log — a deal's touch history, on Monday's own item updates ────────
// Reps already post updates on deals ("Met with Jordyn, sent proposal"), so the
// timeline reads straight from there — one feed, visible in Monday too. Posting
// an update fires NO automation on this board (only status/date/people/file
// changes do). The Monday API posts as the token owner, so we stamp the acting
// rep as a "↳ Name" byline and parse it back for attribution.

export const ACTIVITY_KINDS = ["Call", "Email", "Meeting", "Text", "Note"] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export type DealActivity = {
  id: string;
  kind: ActivityKind;
  note: string;
  author: string;
  at: string; // ISO created_at
};

const BYLINE = "↳ ";

function parseActivity(textBody: string, creator: string, created_at: string, id: string): DealActivity {
  const lines = (textBody ?? "").replace(/\r/g, "").split("\n");
  let author = creator;
  if (lines.length && lines[lines.length - 1].startsWith(BYLINE)) {
    author = lines.pop()!.slice(BYLINE.length).trim() || creator;
  }
  const body = lines.join("\n").trim();
  const m = body.match(/^(Call|Email|Meeting|Text|Note):\s?([\s\S]*)$/i);
  let kind: ActivityKind = "Note";
  let note = body;
  if (m) {
    const k = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
    if ((ACTIVITY_KINDS as readonly string[]).includes(k)) {
      kind = k as ActivityKind;
      note = m[2].trim();
    }
  }
  return { id, kind, note, author, at: created_at };
}

/** A deal's activity timeline (newest first), from its Monday updates. */
export async function fetchDealActivity(dealId: string): Promise<DealActivity[]> {
  if (!process.env.MONDAY_API_TOKEN) return [];
  const data = await mf<{ items: Array<{ updates: Array<{ id: string; text_body: string | null; created_at: string; creator: { name: string } | null }> }> }>(
    `query ($ids: [ID!]) { items(ids: $ids) { updates(limit: 100) { id text_body created_at creator { name } } } }`,
    { ids: [dealId] }
  );
  const ups = data.items?.[0]?.updates ?? [];
  return ups
    .map((u) => parseActivity(u.text_body ?? "", u.creator?.name ?? "Someone", u.created_at, u.id))
    .sort((a, b) => (a.at < b.at ? 1 : -1));
}

/** Log an activity on a deal as a Monday update, stamped with the rep's name. */
export async function logDealActivity(dealId: string, kind: ActivityKind, note: string, repName: string): Promise<DealActivity> {
  if (!process.env.MONDAY_API_TOKEN) throw new Error("MONDAY_API_TOKEN is not set");
  const clean = note.trim();
  const body = `${kind}: ${clean}${repName ? `\n${BYLINE}${repName}` : ""}`;
  const data = await mf<{ create_update: { id: string; created_at: string } }>(
    `mutation ($item: ID!, $body: String!) { create_update(item_id: $item, body: $body) { id created_at } }`,
    { item: dealId, body }
  );
  return { id: data.create_update.id, kind, note: clean, author: repName || "You", at: data.create_update.created_at };
}
