// POST /api/my/deal
//
// A signed-in team member adds a deal or a prospect from the widget on My
// Surroundings. A deal lands in Deal Intake on the Monday Deals board with its
// contact; a prospect lands in Prospect Intake on the Prospects board. Same
// rules as the website's Quick Add Deal form.

import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { isEmailAllowed } from "@/lib/auth/domain";
import { addDeal, addProspect, findMondayPerson, listMondayPeople } from "@/lib/monday/deal-intake";
import { repName } from "@/lib/team/rep-name";
import { DEAL_BRANDS, DEAL_BILLING_METHODS, DEAL_SOURCES, DEAL_VERTICALS, DEAL_TYPES, DEAL_SERVICES, DEAL_STAGES, DEAL_COMPANY_TYPES, DEAL_RANKS, PROSPECT_STATUSES } from "@/lib/monday/deal-options";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

const clean = (v: unknown, max: number) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "");
const pick = <T extends readonly string[]>(v: unknown, list: T): T[number] | null => (list as readonly string[]).includes(v as string) ? (v as T[number]) : null;
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

// The team roster + who the signed-in person is on Monday, for the BD/AM and
// Deal Identifier pickers (the form defaults BD/AM to "me").
export async function GET() {
  const supabase = createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isEmailAllowed(user.email)) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  try {
    const [people, me] = await Promise.all([listMondayPeople().catch(() => []), findMondayPerson(user.email ?? "").catch(() => null)]);
    return NextResponse.json({ ok: true, people, me });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}

export async function POST(request: Request) {
  const supabase = createSupabaseServerClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user || !isEmailAllowed(user.email)) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const mode = body?.mode === "prospect" ? "prospect" : "deal";
  const company = clean(body?.company, 160);
  const what = clean(body?.what, 120);
  const dealName = clean(body?.dealName, 255);
  const status = pick(body?.status, PROSPECT_STATUSES);
  const contactName = clean(body?.contactName, 120);
  const title = clean(body?.title, 120);
  const email = clean(body?.email, 160).toLowerCase();
  const phone = clean(body?.phone, 40);
  const note = typeof body?.note === "string" ? body.note.trim().slice(0, 5000) : "";
  const source = pick(body?.source, DEAL_SOURCES);
  const vertical = pick(body?.vertical, DEAL_VERTICALS);
  // Deal-only detail fields (all optional). Each is validated against a fixed list.
  const stage = pick(body?.stage, DEAL_STAGES);
  const dealType = pick(body?.dealType, DEAL_TYPES);
  const companyType = pick(body?.companyType, DEAL_COMPANY_TYPES);
  const rank = pick(body?.rank, DEAL_RANKS);
  const managementCompany = clean(body?.managementCompany, 160);
  const location = clean(body?.location, 255);
  const closeDate = typeof body?.closeDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.closeDate) ? body.closeDate : null;
  const rawValue = typeof body?.value === "number" ? body.value : typeof body?.value === "string" ? Number(body.value.replace(/[^0-9.]/g, "")) : NaN;
  const value = isFinite(rawValue) && rawValue > 0 ? rawValue : null;
  const rawProb = typeof body?.probability === "number" ? body.probability : typeof body?.probability === "string" && body.probability.trim() ? Number(body.probability.replace(/[^0-9.]/g, "")) : NaN;
  const probability = isFinite(rawProb) ? rawProb : null;
  const services = Array.isArray(body?.services)
    ? (body.services as unknown[]).filter((s): s is string => typeof s === "string" && (DEAL_SERVICES as readonly string[]).includes(s))
    : [];
  const brand = pick(body?.brand, DEAL_BRANDS) ?? DEAL_BRANDS[0]; // which agency brand; defaults to Surroundings Group
  const billingMethod = pick(body?.billingMethod, DEAL_BILLING_METHODS);
  const vendorPortal = clean(body?.vendorPortal, 255);
  const nextStep = clean(body?.nextStep, 500);
  const nextStepDate = typeof body?.nextStepDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.nextStepDate) ? body.nextStepDate : null;
  // Proposal link: a URL; tolerate a bare domain by assuming https.
  const proposalRaw = clean(body?.proposalLink, 500);
  const proposalLink = proposalRaw ? (/^https?:\/\//i.test(proposalRaw) ? proposalRaw : `https://${proposalRaw}`) : "";
  const bdMondayId = typeof body?.bdMondayId === "string" && /^\d+$/.test(body.bdMondayId) ? body.bdMondayId : null;
  const identifierMondayIds = Array.isArray(body?.identifierMondayIds)
    ? (body.identifierMondayIds as unknown[]).filter((x): x is string => typeof x === "string" && /^\d+$/.test(x)).slice(0, 10)
    : [];

  if (!company) return NextResponse.json({ error: "Add the company." }, { status: 400 });
  if (!vertical) return NextResponse.json({ error: "Pick the vertical." }, { status: 400 });
  if (email && !isEmail(email)) return NextResponse.json({ error: "That email does not look right." }, { status: 400 });
  if (mode === "deal") {
    if (!contactName) return NextResponse.json({ error: "Add the contact's name." }, { status: 400 });
    if (!email) return NextResponse.json({ error: "Add an email for the contact." }, { status: 400 });
    if (!source) return NextResponse.json({ error: "Pick where the lead came from." }, { status: 400 });
  }

  // Who is adding it, as a person on Monday (BD/AM, and who added it).
  const owner = await findMondayPerson(user.email ?? "").catch(() => null);
  // Signs the note: Monday shows every API-posted note under the token owner.
  const authorName = owner?.name || (await repName(user.email ?? null));

  try {
    if (mode === "prospect") {
      const result = await addProspect({ company, vertical, name: contactName, title, email, phone, source, companyType, status, what, note, ownerMondayId: owner?.id ?? null, authorName });
      return NextResponse.json({ ok: true, mode, url: result.prospectUrl, ownerName: owner?.name ?? null });
    }
    const result = await addDeal({
      name: dealName || (what ? `${company} | ${what}` : company),
      company,
      brand, // which agency brand (Surroundings / Nautical / Hive) — chosen on the form
      source: source as string,
      vertical,
      contact: { name: contactName, email, phone, title },
      note,
      ownerMondayId: owner?.id ?? null,
      authorName,
      stage,
      value,
      dealType,
      services,
      companyType,
      managementCompany,
      location,
      rank,
      probability,
      closeDate,
      bdMondayId,
      identifierMondayIds,
      billingMethod,
      vendorPortal: vendorPortal || null,
      proposalLink: proposalLink || null,
      nextStep: nextStep || null,
      nextStepDate,
    });
    return NextResponse.json({
      ok: true,
      mode,
      url: result.dealUrl,
      contactWasOnFile: result.contactWasOnFile,
      needsPhone: result.needsPhone,
      ownerName: owner?.name ?? null,
    });
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 502 });
  }
}
