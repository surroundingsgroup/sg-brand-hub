// Contacts board (9889822568) — the people directory behind deals and
// prospects. Powers the /my/contacts surface: searchable list + inline-edit.
// The contact's name is the Monday item name (renamed via the special "name"
// key in change_multiple_column_values).

const MONDAY_API_URL = "https://api.monday.com/v2";
const BASE = "https://nauticalnetwork.monday.com";
const BOARD = process.env.MONDAY_BOARD_ID_CONTACTS || "9889822568";

const COLS = {
  company: "text_mkv57sgh",
  title: "text_mm974719",
  email: "email_mkv5w7sz",
  phone: "phone_mkv5x1gz",
  type: "dropdown_mm96g65y",
  vertical: "color_mm96z7xr",
  lastTouch: "date4",
  person: "person",
  deals: "board_relation_mkv5k8kr",
} as const;
const COL_IDS = Object.values(COLS);

// Vertical (status) labels, ordered to match the rest of the hub.
const VERTICALS = ["Marine", "Multifamily", "Real Estate & Development", "Hospitality & Experiences", "Private Aviation", "Automotive", "Resorts & Travel", "Luxury Goods", "Other"];

// Type (dropdown) labels — role buckets, vertical-specific, single-select.
const TYPES = [
  "Dealer / Broker / Agent", "Builder / Developer / Designer", "Operator / Service", "Brand / Goods", "Technology", "Association", "Creative Agency", "Finance / Wealth", "Professional Services", "Nonprofit", "Other",
  "Dealer / Brokerage", "Boat / Yacht Builder", "Marina", "Charter Operator", "Yacht Management", "Service / Refit", "Marine Products",
  "Developer", "Developer / Builder", "Architect", "Interior Designer", "Brokerage / Agent", "Pool Builder", "Landscape / Outdoor", "Property Management", "Owner / Operator", "Amenity Provider",
  "Aircraft Dealer / Broker", "FBO", "Management Company", "MRO / Maintenance", "OEM / Manufacturer",
  "Resort", "Hotel", "Vacation Rental", "Travel Advisor", "Cruise / Yacht Charter", "Tourism Board / DMO",
  "Restaurant", "Bar / Nightlife", "Event Venue", "Experience / Activity", "Catering", "Club / Membership",
  "Dealership", "Exotic / Luxury Rental", "Custom / Aftermarket", "Service / Detailing",
  "Jewelry / Watches", "Fashion / Apparel", "Art / Gallery", "Wine & Spirits", "Home / Furnishings", "Retail / Boutique", "Home Service Company",
];

export const CONTACT_OPTIONS = {
  vertical: VERTICALS,
  type: TYPES,
} as const;

export type ContactField = "name" | "company" | "title" | "email" | "phone" | "type" | "vertical" | "lastTouch" | "owner";

export type ContactRow = {
  id: string;
  name: string;
  company: string;
  title: string;
  vertical: string;
  email: string;
  phone: string;
  owner: string;
  lastTouch: string | null;
  dealCount: number;
};

export type ContactDetail = ContactRow & {
  url: string;
  type: string;
  ownerNames: string[];
  ownerIds: string[];
  deals: Array<{ id: string; name: string; url: string }>;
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

/** List contacts (paginated). Sorted A→Z by name. */
export async function fetchContacts(): Promise<ContactRow[] | null> {
  if (!process.env.MONDAY_API_TOKEN) return null;
  const frag = `id name column_values(ids: ${JSON.stringify(COL_IDS)}) { id text }`;
  type Page = { cursor: string | null; items: RawItem[] };
  const first = await mf<{ boards: Array<{ items_page: Page }> }>(
    `query { boards(ids: ${BOARD}) { items_page(limit: 250) { cursor items { ${frag} } } } }`
  );
  let page = first.boards[0]?.items_page ?? { cursor: null, items: [] };
  const raw: RawItem[] = [...page.items];
  let guard = 0;
  while (page.cursor && guard < 12) {
    const next = await mf<{ next_items_page: Page }>(`query ($c: String!) { next_items_page(limit: 250, cursor: $c) { cursor items { ${frag} } } }`, { c: page.cursor });
    page = next.next_items_page;
    raw.push(...page.items);
    guard += 1;
  }
  const rows = raw.map((it) => {
    const cv = new Map(it.column_values.map((c) => [c.id, c.text ?? ""]));
    const g = (id: string) => cv.get(id) ?? "";
    const dealsText = g(COLS.deals);
    return {
      id: it.id,
      name: it.name,
      company: g(COLS.company),
      title: g(COLS.title),
      vertical: g(COLS.vertical),
      email: g(COLS.email),
      phone: g(COLS.phone),
      owner: (g(COLS.person).split(",")[0] || "").trim() || "Unassigned",
      lastTouch: g(COLS.lastTouch) || null,
      dealCount: dealsText ? dealsText.split(",").filter((s) => s.trim()).length : 0,
    } satisfies ContactRow;
  });
  rows.sort((a, b) => a.name.localeCompare(b.name));
  return rows;
}

/** Deals linked to the contacts whose email is at this company domain (the
 *  exact domain or a subdomain, never a lookalike). Used to match a brand form
 *  to its deal by the client's email. */
export async function findDealIdsByEmailDomain(domain: string): Promise<string[]> {
  const d = domain.trim().toLowerCase();
  if (!process.env.MONDAY_API_TOKEN || !/^[a-z0-9.-]+\.[a-z]{2,}$/.test(d)) return [];
  const data = await mf<{
    boards: Array<{ items_page: { items: Array<{ id: string; column_values: Array<{ id: string; text: string | null; linked_item_ids?: string[] }> }> } }>;
  }>(
    `query { boards(ids: ${BOARD}) { items_page(limit: 50, query_params: { rules: [{ column_id: "${COLS.email}", compare_value: ${JSON.stringify([d])}, operator: contains_text }] }) { items { id column_values(ids: ${JSON.stringify([COLS.email, COLS.deals])}) { id text ... on BoardRelationValue { linked_item_ids } } } } } }`
  );
  const out = new Set<string>();
  for (const it of data.boards[0]?.items_page.items ?? []) {
    const email = (it.column_values.find((c) => c.id === COLS.email)?.text ?? "").trim().toLowerCase();
    const host = email.split("@")[1] ?? "";
    if (host !== d && !host.endsWith(`.${d}`)) continue;
    for (const id of it.column_values.find((c) => c.id === COLS.deals)?.linked_item_ids ?? []) out.add(String(id));
  }
  return Array.from(out);
}

export async function fetchContactDetail(id: string): Promise<ContactDetail | null> {
  if (!process.env.MONDAY_API_TOKEN) return null;
  const data = await mf<{ items: Array<RawItem & { column_values: Array<{ id: string; text: string | null; value: string | null }> }> }>(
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

  // Linked deals: names from text (comma-sep), ids from value JSON.
  let dealIds: string[] = [];
  try {
    const dv = JSON.parse(rawVal.get(COLS.deals) || "{}") as { linkedPulseIds?: Array<{ linkedPulseId: number | string }> };
    dealIds = (dv.linkedPulseIds ?? []).map((p) => String(p.linkedPulseId));
  } catch {
    /* none */
  }
  const dealNames = g(COLS.deals) ? g(COLS.deals).split(",").map((s) => s.trim()).filter(Boolean) : [];
  const deals = dealIds.map((did, i) => ({ id: did, name: dealNames[i] ?? "Deal", url: `${BASE}/boards/9889817939/pulses/${did}` }));

  const ownerNames = g(COLS.person) ? g(COLS.person).split(",").map((s) => s.trim()).filter(Boolean) : [];
  return {
    id: it.id,
    name: it.name,
    url: `${BASE}/boards/${BOARD}/pulses/${it.id}`,
    company: g(COLS.company),
    title: g(COLS.title),
    vertical: g(COLS.vertical),
    type: g(COLS.type),
    email: g(COLS.email),
    phone: g(COLS.phone),
    lastTouch: g(COLS.lastTouch) || null,
    owner: ownerNames[0] ?? "Unassigned",
    ownerNames,
    ownerIds,
    dealCount: deals.length,
    deals,
  };
}

function columnValueFor(field: ContactField, value: unknown): Record<string, unknown> {
  switch (field) {
    case "name":
      return { name: String(value ?? "") };
    case "company":
    case "title":
      return { [COLS[field]]: String(value ?? "") };
    case "email":
      return { [COLS.email]: { email: String(value ?? ""), text: String(value ?? "") } };
    case "phone":
      return { [COLS.phone]: { phone: String(value ?? ""), countryShortName: "US" } };
    case "type":
      return { [COLS.type]: value ? { labels: [String(value)] } : { labels: [] } };
    case "vertical":
      return { [COLS.vertical]: value ? { label: String(value) } : {} };
    case "lastTouch":
      return { [COLS.lastTouch]: value ? { date: String(value) } : {} };
    case "owner":
      return { [COLS.person]: { personsAndTeams: (Array.isArray(value) ? (value as string[]) : []).map((uid) => ({ id: Number(uid), kind: "person" })) } };
  }
}

export async function setContactField(id: string, field: ContactField, value: unknown): Promise<void> {
  if (!process.env.MONDAY_API_TOKEN) throw new Error("MONDAY_API_TOKEN is not set");
  if (field === "name" && !String(value ?? "").trim()) throw new Error("A contact needs a name.");
  await mf(
    `mutation ($board: ID!, $item: ID!, $vals: JSON!) { change_multiple_column_values(board_id: $board, item_id: $item, column_values: $vals) { id } }`,
    { board: BOARD, item: id, vals: JSON.stringify(columnValueFor(field, value)) }
  );
}

function mergeColumnValues(values: Partial<Record<ContactField, unknown>>): Record<string, unknown> {
  const cv: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(values)) {
    if (k === "name") continue;
    if (v === undefined || v === null || v === "") continue;
    if (Array.isArray(v) && v.length === 0) continue;
    Object.assign(cv, columnValueFor(k as ContactField, v));
  }
  return cv;
}

/** Create a new contact. Returns the new item id. */
export async function createContact(values: Partial<Record<ContactField, unknown>>): Promise<string> {
  if (!process.env.MONDAY_API_TOKEN) throw new Error("MONDAY_API_TOKEN is not set");
  const name = String(values.name ?? "").trim();
  if (!name) throw new Error("A contact needs a name.");
  const data = await mf<{ create_item: { id: string } }>(
    `mutation ($board: ID!, $name: String!, $vals: JSON!) { create_item(board_id: $board, item_name: $name, column_values: $vals) { id } }`,
    { board: BOARD, name, vals: JSON.stringify(mergeColumnValues(values)) }
  );
  return data.create_item.id;
}
