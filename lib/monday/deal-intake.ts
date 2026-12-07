// Add a deal to the Monday "Deals - new" board's Deal Intake group, with its
// contact on the Contacts board. Same boards, columns and rules as the Quick
// Add Deal form on the website (sg-website lib/deal-intake.ts); this copy
// lets a signed-in team member add a deal from My Surroundings without
// opening Monday.

const API = "https://api.monday.com/v2";
const API_VERSION = "2025-04";

export const DEALS_BOARD = 9889817939;
const CONTACTS_BOARD = 9889822568;
const DEAL_INTAKE_GROUP = "group_mm91n945";
const ACTIVE_CONTACTS_GROUP = "topics";

// Deals board columns
const DEAL_BRAND = "color_mkv5zej5";
const DEAL_SOURCE = "color_mkv53nze";
const DEAL_STAGE = "status";
const DEAL_CREATED_DATE = "date_mkv5ztgm";
const DEAL_PRIMARY_CONTACT = "board_relation_mkv5f97s";
const DEAL_VERTICAL = "color_mm96y6a6";
const DEAL_COMPANY = "text_mm969c83";
const DEAL_BD = "person";
const DEAL_CREATED_BY = "multiple_person_mm911kap";
const DEAL_NEEDS_PHONE = "boolean_mm98jm1w"; // ticked when the contact has no phone on file
const DEAL_TYPE = "dropdown_mm96v0nb"; // the seven universal company types
const DEAL_PROPERTY = "text_mm97cf0x"; // the serviced client/community; set only when Company holds a management firm
const DEAL_SERVICE = "dropdown_mm3y4f8n"; // what is being sold (multi)
const DEAL_DEALTYPE = "color_mkv5rf69"; // One Time / Recurring / Mix / Renewal
const DEAL_VALUE = "numeric_mkv5d5ew"; // deal value in dollars
const DEAL_CLOSE = "date4"; // expected close date
const DEAL_LOCATION = "text_mm9ezp2b"; // where the project/shoot takes place (city/address)
const DEAL_RANK = "color_mm3a5n1x"; // triage tier
const DEAL_PROB = "numeric_mkv5gspy"; // close probability (%)
const DEAL_IDENTIFIER = "multiple_person_mkv5drtd"; // who sourced/identified the deal
const DEAL_BILLING_METHOD = "color_mm9dhmxp"; // Email invoice / Vendor portal
const DEAL_VENDOR_PORTAL = "text_mm9d6cc1"; // portal name/link when billed via a vendor portal
const DEAL_PROPOSAL_LINK = "link_mm987yty"; // link to the Proposify proposal
const DEAL_NEXT_STEP = "text_mm9jvbgt"; // the next action to move the deal forward
const DEAL_NEXT_STEP_DATE = "date_mm9jy4ct"; // when that next step is due
// Contacts board columns
const C_COMPANY = "text_mkv57sgh";
const C_EMAIL = "email_mkv5w7sz";
const C_PHONE = "phone_mkv5x1gz";
const C_LASTTOUCH = "date4";
const C_VERTICAL = "color_mm96z7xr";
const C_TITLE = "text_mm974719"; // the contact's job title

// "Prospects - new" board: someone worth reaching out to, lighter than a deal.
export const PROSPECTS_BOARD = 9889827523;
const PROSPECT_INTAKE_GROUP = "group_mm96tfym";
const P_FULLNAME = "text_mkzsremz";
const P_COMPANY = "text_mkzsastj";
const P_EMAIL = "email_mkzsmnxs";
const P_PHONE = "phone_mkzs6a83";
const P_VERTICAL = "color_mm96w31q";
const P_SOURCE = "color_mkzst6h8";
const P_DEALNAME = "text_mkzv5sa3";
const P_STATUS = "color_mm5f8ptv";
const P_BD = "person";
const P_IDENTIFIER = "multiple_person_mm5ejpb2"; // doubles as "who added it"
const P_LASTTOUCH = "date4";
const P_TITLE = "text_mm97np35";
const P_TYPE = "dropdown_mm96qprr"; // the seven universal company types

export { DEAL_BRANDS, DEAL_SOURCES, DEAL_VERTICALS } from "./deal-options";

async function gql<T>(query: string, variables: Record<string, unknown>): Promise<T> {
  const token = process.env.MONDAY_API_TOKEN;
  if (!token) throw new Error("Monday is not configured");
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token, "API-Version": API_VERSION },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
  });
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join("; "));
  if (!json.data) throw new Error(`Monday returned HTTP ${res.status}`);
  return json.data;
}

const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

/** "(813) 555-0100" -> what Monday's phone column takes. Null when it is not a usable number. */
export function phoneValue(raw: string): { phone: string; countryShortName: string } | null {
  const digits = raw.replace(/[^\d+]/g, "");
  const n = digits.startsWith("+") ? digits : digits.length === 10 ? `+1${digits}` : digits.length === 11 && digits.startsWith("1") ? `+${digits}` : "";
  return /^\+\d{10,15}$/.test(n) ? { phone: n, countryShortName: n.startsWith("+1") ? "US" : "" } : null;
}

/** The contact with exactly this email, and whether a phone is on file for them. */
async function findContactByEmail(email: string): Promise<{ id: string; hasPhone: boolean } | null> {
  const data = await gql<{ boards: { items_page: { items: { id: string; column_values: { id: string; text: string | null }[] }[] } }[] }>(
    `query($b:[ID!]!,$p:ItemsQuery){ boards(ids:$b){ items_page(limit:12, query_params:$p){ items{ id column_values(ids:["${C_EMAIL}","${C_PHONE}"]){ id text } } } } }`,
    { b: [String(CONTACTS_BOARD)], p: { rules: [{ column_id: C_EMAIL, compare_value: [email], operator: "contains_text" }] } }
  );
  const lc = email.toLowerCase();
  for (const it of data.boards?.[0]?.items_page?.items ?? []) {
    const val = (id: string) => (it.column_values.find((c) => c.id === id)?.text ?? "").trim();
    if (val(C_EMAIL).toLowerCase() === lc) return { id: String(it.id), hasPhone: !!val(C_PHONE) };
  }
  return null;
}

// Who a signed-in team member is on Monday. Some people sign in here with one
// company address and sit on Monday under another (same name before the @), so
// an exact match is tried first and then a same-name match, but only when
// exactly one person on Monday has that name. The list is compared here; the
// address is never sent to Monday.
let people: { at: number; list: { id: string; name: string; email: string }[] } | null = null;

async function loadPeople(): Promise<{ id: string; name: string; email: string }[]> {
  if (!people || Date.now() - people.at > 5 * 60 * 1000) {
    const data = await gql<{ users: { id: string; name: string; email: string | null; enabled: boolean }[] }>(
      `query { users(limit: 500, kind: non_guests){ id name email enabled } }`,
      {}
    );
    people = {
      at: Date.now(),
      list: (data.users ?? []).filter((u) => u.enabled && u.email).map((u) => ({ id: String(u.id), name: u.name, email: (u.email as string).trim().toLowerCase() })),
    };
  }
  return people.list;
}

export async function findMondayPerson(email: string): Promise<{ id: string; name: string } | null> {
  const want = email.trim().toLowerCase();
  if (!want.includes("@")) return null;
  const list = await loadPeople();
  const exact = list.find((u) => u.email === want);
  if (exact) return { id: exact.id, name: exact.name };
  const local = want.split("@")[0];
  const sameName = list.filter((u) => u.email.split("@")[0] === local);
  return sameName.length === 1 ? { id: sameName[0].id, name: sameName[0].name } : null;
}

/** The team roster (non-guest Monday users), name-sorted, for the BD/AM and Deal Identifier pickers. */
export async function listMondayPeople(): Promise<{ id: string; name: string }[]> {
  const list = await loadPeople();
  return list.map((u) => ({ id: u.id, name: u.name })).sort((a, b) => a.name.localeCompare(b.name));
}

// The note, as the item's first update. A failure here never loses the item.
// The API posts as the token owner, so the note is signed "↳ Name" (the same
// byline the hub's Activity feeds read back to show who wrote it).
async function postNote(itemId: string, note: string | undefined, author?: string | null): Promise<void> {
  const text = (note ?? "").trim();
  if (!text) return;
  const signed = author?.trim() ? `${text.slice(0, 5000)}\n↳ ${author.trim()}` : text.slice(0, 5000);
  const body = signed.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\r\n|\r|\n/g, "<br>");
  await gql(`mutation($i:ID!,$t:String!){ create_update(item_id:$i, body:$t){ id } }`, { i: itemId, t: body }).catch(() => null);
}

export type NewProspect = {
  company: string;
  vertical: string;
  name?: string;
  title?: string;
  email?: string;
  phone?: string;
  source?: string | null;
  companyType?: string | null; // one of the seven universal types
  status?: string | null; // prospect pipeline status; defaults to New Prospect
  what?: string; // what it could be for, kept as the prospect's deal name
  note?: string;
  ownerMondayId: string | null;
  authorName?: string | null; // signs the note
};

/** Add a prospect to Prospect Intake. Only the company and vertical are needed. */
export async function addProspect(p: NewProspect): Promise<{ prospectId: string; prospectUrl: string }> {
  const cols: Record<string, unknown> = {
    [P_COMPANY]: p.company,
    [P_VERTICAL]: { label: p.vertical },
    [P_STATUS]: { label: p.status || "New Prospect" },
    [P_LASTTOUCH]: { date: today() },
  };
  if (p.name?.trim()) cols[P_FULLNAME] = p.name.trim().slice(0, 160);
  if (p.title?.trim()) cols[P_TITLE] = p.title.trim().slice(0, 160);
  if (p.email?.trim()) cols[P_EMAIL] = { email: p.email.trim(), text: p.email.trim() };
  const phone = phoneValue(p.phone ?? "");
  if (phone) cols[P_PHONE] = phone;
  if (p.source) cols[P_SOURCE] = { label: p.source };
  if (p.companyType) cols[P_TYPE] = { labels: [p.companyType] };
  if (p.what?.trim()) cols[P_DEALNAME] = `${p.company} | ${p.what.trim()}`.slice(0, 255);
  if (p.ownerMondayId && /^\d+$/.test(p.ownerMondayId)) {
    const me = { personsAndTeams: [{ id: Number(p.ownerMondayId), kind: "person" }] };
    cols[P_BD] = me;
    cols[P_IDENTIFIER] = me;
  }
  // Company type may be a canonical label the board doesn't carry yet; it is
  // validated against the fixed list in the API, so creating it is safe.
  const made = await gql<{ create_item: { id: string } }>(
    `mutation($b:ID!,$g:String!,$n:String!,$c:JSON!){ create_item(board_id:$b, group_id:$g, item_name:$n, column_values:$c, create_labels_if_missing:true){ id } }`,
    { b: String(PROSPECTS_BOARD), g: PROSPECT_INTAKE_GROUP, n: p.company.slice(0, 255), c: JSON.stringify(cols) }
  );
  const prospectId = String(made.create_item.id);
  await postNote(prospectId, p.note, p.authorName);
  return { prospectId, prospectUrl: `https://nauticalnetwork.monday.com/boards/${PROSPECTS_BOARD}/pulses/${prospectId}` };
}

export type NewDeal = {
  name: string; // the deal's name on the board
  company: string;
  brand: string;
  source: string;
  vertical: string;
  contact: { name: string; email: string; phone: string; title?: string };
  note?: string; // posted on the deal as its first update
  ownerMondayId: string | null; // who is adding it: Created By, and the default BD/AM
  authorName?: string | null; // signs the note
  // Dashboard-shaping fields (all optional). Validated against fixed lists in the API.
  stage?: string | null; // defaults to Discovery Set
  value?: number | null; // dollars
  dealType?: string | null; // One Time / Recurring / Mix / Renewal
  services?: string[]; // what is being sold
  companyType?: string | null; // one of the seven universal types
  // `company` is the CLIENT you service (for multifamily, the property/community).
  // `managementCompany` is the optional parent/billing firm. They are routed to
  // Monday so the Company column always holds the billing entity (mgmt firm when
  // there is one, else the client) and the Property column holds the serviced
  // community only when a management company is set — keeping the invoice Bill To
  // and the mirrored client brand correct for both multifamily and normal deals.
  managementCompany?: string | null;
  location?: string | null; // where the project/shoot takes place
  rank?: string | null; // triage tier
  probability?: number | null; // close probability %
  closeDate?: string | null; // YYYY-MM-DD
  bdMondayId?: string | null; // BD/AM override; falls back to ownerMondayId
  identifierMondayIds?: string[]; // Deal Identifier people
  billingMethod?: string | null; // Email invoice / Vendor portal
  vendorPortal?: string | null; // portal name/link (when Vendor portal)
  proposalLink?: string | null; // Proposify proposal URL
  nextStep?: string | null; // the opening next action
  nextStepDate?: string | null; // when the next step is due (YYYY-MM-DD)
};

export type NewDealResult = { dealId: string; dealUrl: string; contactId: string; contactWasOnFile: boolean; needsPhone: boolean };

export async function addDeal(d: NewDeal): Promise<NewDealResult> {
  // The contact: reuse the one with this email, or add it (the Contacts board
  // needs both an email and a phone on every new contact).
  const phone = phoneValue(d.contact.phone);
  const onFile = await findContactByEmail(d.contact.email);
  let contactId: string;
  let needsPhone = false;
  if (onFile) {
    contactId = onFile.id;
    // Touch the date; fill the phone only when the contact has none.
    const touch: Record<string, unknown> = { [C_LASTTOUCH]: { date: today() } };
    if (!onFile.hasPhone && phone) touch[C_PHONE] = phone;
    needsPhone = !onFile.hasPhone && !phone;
    await gql(`mutation($i:ID!,$b:ID!,$c:JSON!){ change_multiple_column_values(item_id:$i, board_id:$b, column_values:$c){ id } }`, {
      i: contactId,
      b: String(CONTACTS_BOARD),
      c: JSON.stringify(touch),
    });
  } else {
    if (!phone) throw new Error("Add a phone number: it is needed for a contact who is not on file yet.");
    const cols: Record<string, unknown> = {
      [C_COMPANY]: d.company,
      [C_EMAIL]: { email: d.contact.email, text: d.contact.email },
      [C_PHONE]: phone,
      [C_LASTTOUCH]: { date: today() },
      [C_VERTICAL]: { label: d.vertical },
    };
    if (d.contact.title?.trim()) cols[C_TITLE] = d.contact.title.trim().slice(0, 160);
    const made = await gql<{ create_item: { id: string } }>(
      `mutation($b:ID!,$g:String!,$n:String!,$c:JSON!){ create_item(board_id:$b, group_id:$g, item_name:$n, column_values:$c, create_labels_if_missing:false){ id } }`,
      { b: String(CONTACTS_BOARD), g: ACTIVE_CONTACTS_GROUP, n: d.contact.name.slice(0, 255), c: JSON.stringify(cols) }
    );
    contactId = String(made.create_item.id);
  }

  // Route the client vs management company onto the board's columns. Company =
  // the billing entity (the management firm when there is one, else the client
  // itself); Property = the serviced community, set only when a management
  // company exists (so normal brand deals leave Property empty). The invoice
  // (Bill To = Company) and the client-brand mirror (brand = Property || Company)
  // then come out right without any other change.
  const client = d.company.trim();
  const mgmt = (d.managementCompany ?? "").trim();
  const companyCol = (mgmt || client).slice(0, 160);
  const propertyCol = mgmt ? client.slice(0, 160) : "";

  const cols: Record<string, unknown> = {
    [DEAL_BRAND]: { label: d.brand },
    [DEAL_SOURCE]: { label: d.source },
    [DEAL_STAGE]: { label: d.stage || "Discovery Set" },
    [DEAL_CREATED_DATE]: { date: today() },
    [DEAL_PRIMARY_CONTACT]: { item_ids: [parseInt(contactId, 10)] },
    [DEAL_VERTICAL]: { label: d.vertical },
    [DEAL_COMPANY]: companyCol,
  };
  if (needsPhone) cols[DEAL_NEEDS_PHONE] = { checked: "true" };
  if (d.companyType) cols[DEAL_TYPE] = { labels: [d.companyType] };
  if (propertyCol) cols[DEAL_PROPERTY] = propertyCol;
  if (d.services?.length) cols[DEAL_SERVICE] = { labels: d.services };
  if (d.dealType) cols[DEAL_DEALTYPE] = { label: d.dealType };
  if (typeof d.value === "number" && isFinite(d.value) && d.value > 0) cols[DEAL_VALUE] = String(Math.round(d.value));
  if (d.location?.trim()) cols[DEAL_LOCATION] = d.location.trim().slice(0, 255);
  if (d.rank) cols[DEAL_RANK] = { label: d.rank };
  if (typeof d.probability === "number" && isFinite(d.probability)) cols[DEAL_PROB] = String(Math.max(0, Math.min(100, Math.round(d.probability))));
  if (d.closeDate && /^\d{4}-\d{2}-\d{2}$/.test(d.closeDate)) cols[DEAL_CLOSE] = { date: d.closeDate };
  if (d.billingMethod) cols[DEAL_BILLING_METHOD] = { label: d.billingMethod };
  if (d.vendorPortal?.trim()) cols[DEAL_VENDOR_PORTAL] = d.vendorPortal.trim().slice(0, 255);
  if (d.proposalLink?.trim()) cols[DEAL_PROPOSAL_LINK] = { url: d.proposalLink.trim(), text: "Proposal" };
  if (d.nextStep?.trim()) cols[DEAL_NEXT_STEP] = d.nextStep.trim().slice(0, 500);
  if (d.nextStepDate && /^\d{4}-\d{2}-\d{2}$/.test(d.nextStepDate)) cols[DEAL_NEXT_STEP_DATE] = { date: d.nextStepDate };
  // Created By is always the person adding it; BD/AM defaults to them but can be reassigned.
  if (d.ownerMondayId && /^\d+$/.test(d.ownerMondayId)) {
    cols[DEAL_CREATED_BY] = { personsAndTeams: [{ id: Number(d.ownerMondayId), kind: "person" }] };
  }
  const bdId = d.bdMondayId && /^\d+$/.test(d.bdMondayId) ? d.bdMondayId : d.ownerMondayId;
  if (bdId && /^\d+$/.test(bdId)) {
    cols[DEAL_BD] = { personsAndTeams: [{ id: Number(bdId), kind: "person" }] };
  }
  const idPeople = (d.identifierMondayIds ?? []).filter((x) => /^\d+$/.test(x)).map((x) => ({ id: Number(x), kind: "person" }));
  if (idPeople.length) cols[DEAL_IDENTIFIER] = { personsAndTeams: idPeople };
  // Labels are all validated against fixed lists in the API, so creating a
  // missing one can only ever add a canonical label (e.g. a company type the
  // board doesn't carry yet) — never a stray value.
  const deal = await gql<{ create_item: { id: string } }>(
    `mutation($b:ID!,$g:String!,$n:String!,$c:JSON!){ create_item(board_id:$b, group_id:$g, item_name:$n, column_values:$c, create_labels_if_missing:true){ id } }`,
    { b: String(DEALS_BOARD), g: DEAL_INTAKE_GROUP, n: d.name.slice(0, 255), c: JSON.stringify(cols) }
  );
  const dealId = String(deal.create_item.id);

  await postNote(dealId, d.note, d.authorName);
  return {
    dealId,
    dealUrl: `https://nauticalnetwork.monday.com/boards/${DEALS_BOARD}/pulses/${dealId}`,
    contactId,
    contactWasOnFile: !!onFile,
    needsPhone,
  };
}
