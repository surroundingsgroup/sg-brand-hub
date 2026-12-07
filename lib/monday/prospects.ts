// Prospects board (9889827523) — leads that haven't become deals yet. Powers
// the /my/prospects surface: list, inline-edit, and convert a prospect into a
// deal (by setting the board's "Move To Deal" status, which fires Monday's own
// conversion automation). Also the prospect's touch history (its Monday
// updates, same feed and format as a deal's Activity) and its next step.

import { activityBody, parseActivity, type ActivityKind, type DealActivity } from "@/lib/monday/pipeline-board";

const MONDAY_API_URL = "https://api.monday.com/v2";
const BASE = "https://nauticalnetwork.monday.com";
const BOARD = process.env.MONDAY_BOARD_ID_PROSPECTS || "9889827523";

const COLS = {
  status: "color_mm5f8ptv",
  lastTouch: "date4",
  leadSource: "color_mkzst6h8",
  type: "dropdown_mm96qprr",
  vertical: "color_mm96w31q",
  contactName: "text_mkzsremz",
  email: "email_mkzsmnxs",
  phone: "phone_mkzs6a83",
  title: "text_mm97np35",
  person: "person",
  moveToDeal: "color_mkzsmq2v",
  dealLink: "link_mm96g8qh",
  touch: "color_mm5f5r2h", // Touch 1 / 2 / 3
  initialTouch: "color_mm5j70vz", // who made first contact
  nextStep: "text_mm9t8x38",
  nextStepDate: "date_mm9tws6t",
} as const;
const COL_IDS = Object.values(COLS);

export const PROSPECT_OPTIONS = {
  status: ["New Prospect", "Attempted to Engage", "Engaged", "Meeting Set", "Proposal Sent", "Unqualified", "CLOSED"],
  leadSource: ["Referral", "Network", "In-Person", "Website Inbound", "Event / Show", "Cold Call", "Call In", "Win Back", "Prospecting", "Returning Client", "Current Retainer / Add-On", "Email — Inbound", "Email — Outbound", "Text / WhatsApp", "LinkedIn", "IG DM — Inbound", "IG DM — Outbound", "Instagram — Surroundings", "Instagram — Nautical"],
  type: ["Dealer / Broker / Agent", "Builder / Developer / Designer", "Operator / Service", "Brand / Goods", "Technology / Platform", "Association / Group", "Other"],
  vertical: ["Marine", "Multifamily", "Real Estate & Development", "Hospitality & Experiences", "Private Aviation", "Automotive", "Resorts & Travel", "Luxury Goods", "Other"],
  touch: ["Touch 1", "Touch 2", "Touch 3"],
  initialTouch: ["BD/Phallon Touched", "Abbey Touched"],
} as const;

export type ProspectField = "status" | "lastTouch" | "leadSource" | "type" | "vertical" | "contactName" | "email" | "phone" | "title" | "owner" | "touch" | "initialTouch" | "nextStep" | "nextStepDate";

export type ProspectRow = {
  id: string;
  company: string;
  contactName: string;
  status: string;
  lastTouch: string | null;
  type: string;
  vertical: string;
  owner: string;
  converted: boolean;
};

export type ProspectDetail = ProspectRow & {
  url: string;
  leadSource: string;
  email: string;
  phone: string;
  title: string;
  ownerNames: string[];
  ownerIds: string[];
  dealLink: string | null;
  touch: string;
  initialTouch: string;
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

type RawItem = { id: string; name: string; column_values: Array<{ id: string; text: string | null; value?: string | null }> };

/** List prospects (paginated). Sorted most-recently-touched first. */
export async function fetchProspects(): Promise<ProspectRow[] | null> {
  if (!process.env.MONDAY_API_TOKEN) return null;
  const frag = `id name column_values(ids: ${JSON.stringify(COL_IDS)}) { id text }`;
  type Page = { cursor: string | null; items: RawItem[] };
  const first = await mf<{ boards: Array<{ items_page: Page }> }>(
    `query { boards(ids: ${BOARD}) { items_page(limit: 250) { cursor items { ${frag} } } } }`
  );
  let page = first.boards[0]?.items_page ?? { cursor: null, items: [] };
  const raw: RawItem[] = [...page.items];
  let guard = 0;
  while (page.cursor && guard < 8) {
    const next = await mf<{ next_items_page: Page }>(`query ($c: String!) { next_items_page(limit: 250, cursor: $c) { cursor items { ${frag} } } }`, { c: page.cursor });
    page = next.next_items_page;
    raw.push(...page.items);
    guard += 1;
  }
  const rows = raw.map((it) => {
    const cv = new Map(it.column_values.map((c) => [c.id, c.text ?? ""]));
    const g = (id: string) => cv.get(id) ?? "";
    return {
      id: it.id,
      company: it.name,
      contactName: g(COLS.contactName),
      status: g(COLS.status),
      lastTouch: g(COLS.lastTouch) || null,
      type: g(COLS.type),
      vertical: g(COLS.vertical),
      owner: (g(COLS.person).split(",")[0] || "").trim() || "Unassigned",
      converted: /converted/i.test(g(COLS.moveToDeal)),
    } satisfies ProspectRow;
  });
  rows.sort((a, b) => (b.lastTouch ?? "").localeCompare(a.lastTouch ?? ""));
  return rows;
}

export async function fetchProspectDetail(id: string): Promise<ProspectDetail | null> {
  if (!process.env.MONDAY_API_TOKEN) return null;
  const data = await mf<{ items: Array<RawItem> }>(
    `query ($ids: [ID!]) { items(ids: $ids) { id name column_values(ids: ${JSON.stringify(COL_IDS)}) { id text value } } }`,
    { ids: [id] }
  );
  const it = data.items?.[0];
  if (!it) return null;
  const cv = new Map(it.column_values.map((c) => [c.id, c.text ?? ""]));
  const rawVal = new Map(it.column_values.map((c) => [c.id, c.value ?? ""]));
  const g = (k: string) => cv.get(k) ?? "";
  let ownerIds: string[] = [];
  try {
    const pv = JSON.parse(rawVal.get(COLS.person) || "{}") as { personsAndTeams?: Array<{ id: number | string; kind: string }> };
    ownerIds = (pv.personsAndTeams ?? []).filter((p) => p.kind === "person").map((p) => String(p.id));
  } catch {
    /* none */
  }
  let dealLink: string | null = null;
  try {
    const lv = JSON.parse(rawVal.get(COLS.dealLink) || "{}") as { url?: string };
    dealLink = lv.url || null;
  } catch {
    /* none */
  }
  const ownerNames = g(COLS.person) ? g(COLS.person).split(",").map((s) => s.trim()).filter(Boolean) : [];
  return {
    id: it.id,
    company: it.name,
    url: `${BASE}/boards/${BOARD}/pulses/${it.id}`,
    contactName: g(COLS.contactName),
    status: g(COLS.status),
    lastTouch: g(COLS.lastTouch) || null,
    leadSource: g(COLS.leadSource),
    type: g(COLS.type),
    vertical: g(COLS.vertical),
    email: g(COLS.email),
    phone: g(COLS.phone),
    title: g(COLS.title),
    owner: ownerNames[0] ?? "Unassigned",
    ownerNames,
    ownerIds,
    converted: /converted/i.test(g(COLS.moveToDeal)),
    dealLink,
    touch: g(COLS.touch),
    initialTouch: g(COLS.initialTouch),
    nextStep: g(COLS.nextStep),
    nextStepDate: g(COLS.nextStepDate) || null,
  };
}

function columnValueFor(field: ProspectField, value: unknown): Record<string, unknown> {
  switch (field) {
    case "status":
    case "leadSource":
    case "vertical":
    case "touch":
    case "initialTouch":
      return { [COLS[field]]: value ? { label: String(value) } : {} };
    case "type":
      return { [COLS.type]: value ? { labels: [String(value)] } : {} };
    case "lastTouch":
    case "nextStepDate":
      return { [COLS[field]]: value ? { date: String(value) } : {} };
    case "contactName":
    case "title":
    case "nextStep":
      return { [COLS[field]]: String(value ?? "") };
    case "email":
      return { [COLS.email]: { email: String(value ?? ""), text: String(value ?? "") } };
    case "phone":
      return { [COLS.phone]: { phone: String(value ?? ""), countryShortName: "US" } };
    case "owner":
      return { [COLS.person]: { personsAndTeams: (Array.isArray(value) ? (value as string[]) : []).map((uid) => ({ id: Number(uid), kind: "person" })) } };
  }
}

export async function setProspectField(id: string, field: ProspectField, value: unknown): Promise<void> {
  if (!process.env.MONDAY_API_TOKEN) throw new Error("MONDAY_API_TOKEN is not set");
  await mf(
    `mutation ($board: ID!, $item: ID!, $vals: JSON!) { change_multiple_column_values(board_id: $board, item_id: $item, column_values: $vals) { id } }`,
    { board: BOARD, item: id, vals: JSON.stringify(columnValueFor(field, value)) }
  );
}

/** Create a new prospect. The company is the Monday item name. Returns the id. */
export async function createProspect(company: string, values: Partial<Record<ProspectField, unknown>>): Promise<string> {
  if (!process.env.MONDAY_API_TOKEN) throw new Error("MONDAY_API_TOKEN is not set");
  const name = (company ?? "").trim();
  if (!name) throw new Error("A prospect needs a company name.");
  const cv: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v) && v.length === 0) continue;
    Object.assign(cv, columnValueFor(k as ProspectField, v));
  }
  const data = await mf<{ create_item: { id: string } }>(
    `mutation ($board: ID!, $name: String!, $vals: JSON!) { create_item(board_id: $board, item_name: $name, column_values: $vals) { id } }`,
    { board: BOARD, name, vals: JSON.stringify(cv) }
  );
  return data.create_item.id;
}

/** Convert a prospect to a deal by setting the board's "Move To Deal" status to
 *  "Create Deal" — this fires Monday's own prospect→deal automation. */
export async function convertProspectToDeal(id: string): Promise<void> {
  if (!process.env.MONDAY_API_TOKEN) throw new Error("MONDAY_API_TOKEN is not set");
  await mf(
    `mutation ($board: ID!, $item: ID!, $vals: JSON!) { change_multiple_column_values(board_id: $board, item_id: $item, column_values: $vals) { id } }`,
    { board: BOARD, item: id, vals: JSON.stringify({ [COLS.moveToDeal]: { label: "Create Deal" } }) }
  );
}

// ── Activity: the prospect's touch history, on its Monday updates ─────────────
// Same feed and "Kind: note / ↳ Name" format as a deal's Activity, so notes
// typed in Monday, posted from the Add prospect form, or logged here all show.

export async function fetchProspectActivity(id: string): Promise<DealActivity[]> {
  if (!process.env.MONDAY_API_TOKEN) return [];
  const data = await mf<{ items: Array<{ updates: Array<{ id: string; text_body: string | null; created_at: string; creator: { name: string } | null }> }> }>(
    `query ($ids: [ID!]) { items(ids: $ids) { updates(limit: 100) { id text_body created_at creator { name } } } }`,
    { ids: [id] }
  );
  return (data.items?.[0]?.updates ?? [])
    .map((u) => parseActivity(u.text_body ?? "", u.creator?.name ?? "Someone", u.created_at, u.id))
    .sort((a, b) => (a.at < b.at ? 1 : -1));
}

/** Log a touch on a prospect as a Monday update, signed with the rep's name. */
export async function logProspectActivity(id: string, kind: ActivityKind, note: string, repName: string): Promise<DealActivity> {
  const clean = note.trim();
  const data = await mf<{ create_update: { id: string; created_at: string } }>(
    `mutation ($item: ID!, $body: String!) { create_update(item_id: $item, body: $body) { id created_at } }`,
    { item: id, body: activityBody(kind, clean, repName) }
  );
  return { id: data.create_update.id, kind, note: clean, author: repName || "You", at: data.create_update.created_at };
}
