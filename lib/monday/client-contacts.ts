// Who to talk to at a client we already have. Used by the New deal form so a
// deal for an existing client starts with its point of contact filled in.
//
// In order:
//   1. the client record's point of contact (poc_* on brands, kept by the AM)
//   2. the primary contact on the client's past deals, newest deal first
//   3. anyone on the Contacts board under the client's company name
// Team addresses (an AM who filled the intake in for the client) are skipped.

import type { SupabaseClient } from "@supabase/supabase-js";
import { TYPES } from "@/lib/brands/vertical-types";

const API = "https://api.monday.com/v2";
const CONTACTS_BOARD = process.env.MONDAY_BOARD_ID_CONTACTS || "9889822568";
const DEALS_BOARD = "9889817939";
const C = { company: "text_mkv57sgh", title: "text_mm974719", email: "email_mkv5w7sz", phone: "phone_mkv5x1gz", deals: "board_relation_mkv5k8kr" } as const;
const D = { company: "text_mm969c83", primaryContact: "board_relation_mkv5f97s", vertical: "color_mm96y6a6", type: "dropdown_mm96v0nb" } as const;
const INTERNAL = /@(surroundingsgroup\.com|nautical\.network|nauticalnetwork\.com)$/i;

// The client record's vertical, as the Deals board labels it.
const VERTICAL_LABEL: Record<string, string> = {
  marine: "Marine",
  real_estate: "Real Estate & Development",
  real_estate_development: "Real Estate & Development",
  luxury_real_estate: "Real Estate & Development",
  multifamily_residential: "Multifamily",
  private_aviation: "Private Aviation",
  resort_travel: "Resorts & Travel",
  hospitality: "Hospitality & Experiences",
  automotive: "Automotive",
  luxury_goods: "Luxury Goods",
  other: "Other",
};

/** What the deal form can fill in about the client besides its people. */
export type ClientProfile = { vertical: string; companyType: string };

export type ClientContact = {
  name: string;
  title: string;
  email: string;
  phone: string;
  source: "client" | "deal" | "contacts";
};

async function mf<T>(query: string, variables?: Record<string, unknown>): Promise<T | null> {
  const token = process.env.MONDAY_API_TOKEN;
  if (!token) return null;
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token, "API-Version": "2025-10" },
    body: JSON.stringify({ query, variables }),
    cache: "no-store",
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { data?: T; errors?: unknown[] };
  return body.errors?.length ? null : body.data ?? null;
}

type ContactItem = { id: string; name: string; column_values: Array<{ id: string; text: string | null }> };
const CONTACT_FIELDS = `id name column_values(ids: ${JSON.stringify(Object.values(C))}) { id text }`;

function toContact(it: ContactItem, source: ClientContact["source"]): ClientContact & { deals: number } {
  const g = (id: string) => (it.column_values.find((c) => c.id === id)?.text ?? "").trim();
  return {
    name: it.name.trim(),
    title: g(C.title),
    email: g(C.email),
    phone: g(C.phone),
    source,
    deals: g(C.deals) ? g(C.deals).split(",").filter((s) => s.trim()).length : 0,
  };
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export async function contactsForClient(
  supabase: SupabaseClient,
  client: string
): Promise<{ existing: boolean; contacts: ClientContact[]; profile?: ClientProfile }> {
  const name = client.trim();
  if (name.length < 2) return { existing: false, contacts: [] };

  const { data: brands } = await supabase
    .from("brands")
    .select("business_name, poc_name, poc_email, poc_num, vertical, vertical_type")
    .ilike("business_name", name.replace(/[%_]/g, ""))
    .order("created_at", { ascending: true })
    .limit(1);
  const brand = (brands ?? [])[0] as
    | { business_name: string; poc_name: string | null; poc_email: string | null; poc_num: string | null; vertical: string | null; vertical_type: string | null }
    | undefined;
  if (!brand) return { existing: false, contacts: [] };

  const rule = (column: string) => ({ rules: [{ column_id: column, compare_value: [brand.business_name], operator: "contains_text" }] });
  const [byCompany, deals] = await Promise.all([
    mf<{ boards: Array<{ items_page: { items: ContactItem[] } }> }>(
      `query ($b: [ID!], $q: ItemsQuery) { boards(ids: $b) { items_page(limit: 25, query_params: $q) { items { ${CONTACT_FIELDS} } } } }`,
      { b: [CONTACTS_BOARD], q: rule(C.company) }
    ).catch(() => null),
    mf<{ boards: Array<{ items_page: { items: Array<{ id: string; created_at: string; column_values: Array<{ id: string; text: string | null; linked_item_ids?: string[] }> }> } }> }>(
      `query ($b: [ID!], $q: ItemsQuery) { boards(ids: $b) { items_page(limit: 25, query_params: $q) { items { id created_at column_values(ids: ["${D.company}", "${D.primaryContact}", "${D.vertical}", "${D.type}"]) { id text ... on BoardRelationValue { linked_item_ids } } } } } }`,
      { b: [DEALS_BOARD], q: rule(D.company) }
    ).catch(() => null),
  ]);

  // Past deals' primary contacts, newest deal first.
  const dealItems = (deals?.boards?.[0]?.items_page?.items ?? []).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const dealContactIds: string[] = [];
  for (const d of dealItems) {
    for (const id of d.column_values.find((c) => c.id === D.primaryContact)?.linked_item_ids ?? []) {
      if (!dealContactIds.includes(String(id))) dealContactIds.push(String(id));
    }
  }
  const dealContacts = dealContactIds.length
    ? ((await mf<{ items: ContactItem[] }>(`query ($ids: [ID!]) { items(ids: $ids) { ${CONTACT_FIELDS} } }`, { ids: dealContactIds.slice(0, 10) }).catch(() => null))?.items ?? [])
        .sort((a, b) => dealContactIds.indexOf(a.id) - dealContactIds.indexOf(b.id))
        .map((it) => toContact(it, "deal"))
    : [];

  const want = squash(brand.business_name);

  // Vertical and company type: the client record first, then the newest of
  // this client's deals that has them (the contains-match is loose, so only
  // deals whose Company really is this client).
  const ownDeals = dealItems.filter((d) => squash(d.column_values.find((c) => c.id === D.company)?.text ?? "") === want);
  const fromDeals = (id: string) => ownDeals.map((d) => (d.column_values.find((c) => c.id === id)?.text ?? "").trim()).find(Boolean) ?? "";
  const recordType = (brand.vertical_type ?? "").trim();
  const profile: ClientProfile = {
    vertical: VERTICAL_LABEL[brand.vertical ?? ""] ?? fromDeals(D.vertical),
    companyType: (TYPES as readonly string[]).includes(recordType) ? recordType : fromDeals(D.type).split(",")[0].trim(),
  };

  // The Contacts board's contains-match is loose; keep the ones whose company
  // really is this client.
  const companyContacts = (byCompany?.boards?.[0]?.items_page?.items ?? [])
    .map((it) => ({ c: toContact(it, "contacts"), company: squash(it.column_values.find((x) => x.id === C.company)?.text ?? "") }))
    .filter((x) => x.company === want || x.company.startsWith(want))
    .map((x) => x.c)
    .sort((a, b) => b.deals - a.deals);

  const record: Array<ClientContact & { deals: number }> = brand.poc_name?.trim()
    ? [{ name: brand.poc_name.trim(), title: "", email: (brand.poc_email ?? "").trim(), phone: (brand.poc_num ?? "").trim(), source: "client", deals: 0 }]
    : [];

  // One entry per person (by email, else name); later sources fill what an
  // earlier one is missing (a title or phone from the Contacts board).
  const out: ClientContact[] = [];
  for (const c of [...record, ...dealContacts, ...companyContacts]) {
    if (!c.name || (c.email && INTERNAL.test(c.email))) continue;
    const key = (c.email || c.name).toLowerCase();
    const hit = out.find((o) => (o.email || o.name).toLowerCase() === key || (!!c.email && o.email.toLowerCase() === c.email.toLowerCase()));
    if (hit) {
      hit.title ||= c.title;
      hit.phone ||= c.phone;
      hit.email ||= c.email;
      continue;
    }
    out.push({ name: c.name, title: c.title, email: c.email, phone: c.phone, source: c.source });
  }
  return { existing: true, contacts: out.slice(0, 6), profile };
}
