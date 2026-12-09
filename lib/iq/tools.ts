// The tools Surroundings IQ's AI can call. Read-only. Each returns compact text
// for one area, already filtered to what the person asking may see
// (lib/iq/scope.ts), so the model can't reveal anything the hub wouldn't show
// them. Records carry a link the model copies into its answer:
//   /client/<id>          a client page
//   iq:deal/<id>          opens the deal drawer in place
//   iq:prospect/<id>      opens the prospect drawer
//   iq:contact/<id>       opens the contact drawer
//   /my/team?q=<name>     a person in the team directory

import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSalesDashboard } from "@/lib/monday/sales-dashboard";
import { loadAccountHealth, type AccountRow } from "@/lib/scope/accounts";
import { fetchTimeOffSoon } from "@/lib/pto/team";
import { searchFootageText } from "@/lib/footage/search";
import { fetchProjectsForClient } from "@/lib/monday/projects";
import { fetchBriefsForClient } from "@/lib/briefs/fetch";
import { normalizeBusinessName } from "@/lib/brands/name-match";
import { seesAccount } from "@/lib/access";
import { ENGAGEMENT_LABELS, VERTICAL_LABELS, type BrandVertical, type EngagementType } from "@/types/brand";
import { eventWhenLabel, isOver } from "@/lib/team/events";
import { cachedContacts, cachedDeals, cachedProspects } from "@/lib/iq/index";
import type { IqScope } from "@/lib/iq/scope";

type Schema = { type: "object"; properties: Record<string, unknown>; required?: string[] };
export type IqTool = { name: string; description: string; input_schema: Schema; gate?: "sales" };

const str = (d: string) => ({ type: "string", description: d });

const ALL_TOOLS: IqTool[] = [
  {
    name: "search",
    description:
      "Find records by name across everything this person can see: clients, people on the team, and (for sales) deals, prospects and contacts. Returns matches with their links. Use it first when a question names a specific company, person, boat, property or deal and you need to know what it is.",
    input_schema: { type: "object", properties: { query: str("A name or part of one: company, person, deal, property.") }, required: ["query"] },
  },
  {
    name: "client_dossier",
    description:
      "Everything about one client in one place: engagement, vertical, account manager, website and socials, Dropbox / asset / brand-kit links, the brand guide (overview, voice, look and feel, what to avoid, audience, music, colors), internal notes, projects in flight and recent (status, shoot date, brief and Dropbox links), recent briefs, contract health and renewal (when this person may see it), and for sales the company's deals and contacts. Use for 'pull together everything on X', 'what's going on with X', brand questions, or prepping for a client meeting.",
    input_schema: { type: "object", properties: { client: str("The client's name as best you know it.") }, required: ["client"] },
  },
  {
    name: "clients_accounts",
    description:
      "The client roster: each client's engagement (retainer/project), vertical and account manager, and where this person may see it, contract health (on track / at risk), deliverable pacing this period, renewal date and auto-renew, last and next shoot. Use for lists and comparisons across clients: who manages whom, at-risk accounts, upcoming renewals, clients by vertical, clients without a recent shoot.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "sales_pipeline",
    gate: "sales",
    description:
      "Sales numbers from the Deals board: won revenue this month/quarter/year, win rate, open pipeline by stage, weighted forecast, rep and vertical leaderboards. Use for revenue, pacing, forecast and how reps are doing.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "deals",
    gate: "sales",
    description:
      "The deals themselves: every open deal (stage, value, probability, owner, close date, next step, vertical, type) plus recently won ones, each with its link. Optional filters narrow it. Use to list or curate deals: by rep, stage, vertical, closing soon, stalled, hot.",
    input_schema: {
      type: "object",
      properties: {
        owner: str("Optional rep name."),
        stage: str("Optional stage name."),
        vertical: str("Optional vertical."),
        query: str("Optional text to match in the deal or company name."),
        include_won: { type: "boolean", description: "Include recently won deals. Default true." },
      },
    },
  },
  {
    name: "prospects",
    gate: "sales",
    description: "Prospects (leads that aren't deals yet): company, contact, status, owner, vertical, last touch, each with its link. Optional filters. Use for lead lists, follow-up lists, who owns which lead.",
    input_schema: { type: "object", properties: { owner: str("Optional rep name."), status: str("Optional status."), vertical: str("Optional vertical."), query: str("Optional text to match.") } },
  },
  {
    name: "contacts",
    gate: "sales",
    description: "CRM contacts matching a company, name, vertical or owner: name, title, company, email, phone, last touch, deal count, each with its link. A filter is required (there are ~1,500 contacts).",
    input_schema: { type: "object", properties: { query: str("Company, person, email domain, vertical or owner to match.") }, required: ["query"] },
  },
  {
    name: "team_directory",
    description: "The team: name, title, department, email, phone, manager, location, skills, contractor or not. Use for who does what, who to call, reporting lines, or finding someone with a skill.",
    input_schema: { type: "object", properties: { query: str("Optional name, skill, title or department to focus on.") } },
  },
  {
    name: "time_off",
    description: "Who is out today, and upcoming approved time off (the next ~6 weeks) for the people this person may see. Use for who's out, coverage, planning around absences.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "company_events",
    description: "Company updates and dated events: upcoming events (happy hours, all-hands, office closures, off-sites, due dates) and the latest posted updates. Use for what's coming up at the company or recent announcements.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "find_footage",
    description:
      "Find a shoot's folder by what someone remembers (client, boat, project, person). Searches the footage index across Dropbox and the NAS archive and returns matching projects with where they live and the folder path. For share links, point them to the Find footage page (/my/footage).",
    input_schema: { type: "object", properties: { query: str("What the person remembers about the shoot.") }, required: ["query"] },
  },
];

export function toolsFor(scope: IqScope): IqTool[] {
  return ALL_TOOLS.filter((t) => !t.gate || scope.sales);
}

// ── helpers ──────────────────────────────────────────────────────────────────
const lc = (s: string | null | undefined) => (s ?? "").toLowerCase();
const has = (hay: string | null | undefined, needle: string | undefined) => !needle || lc(hay).includes(lc(needle).trim());

function k(v: number): string {
  const n = Math.round(v);
  const a = Math.abs(n);
  if (a >= 1_000_000) return `$${(n / 1_000_000).toFixed(a >= 10_000_000 ? 1 : 2)}M`;
  if (a >= 1_000) return `$${(n / 1_000).toFixed(a >= 100_000 ? 0 : 1)}k`;
  return `$${n}`;
}
const parse = (d: string) => new Date(d + "T00:00:00");
const fmtDay = (ymd: string) => new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" });
const todayET = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

type BrandLite = { id: string; business_name: string; account_manager: string | null };

/** Best brand match for a name: exact, then normalized, then contains. */
function matchBrands<T extends BrandLite>(brands: T[], name: string): T[] {
  const q = lc(name).trim();
  const nq = normalizeBusinessName(name);
  if (!q) return [];
  const exact = brands.filter((b) => lc(b.business_name) === q);
  if (exact.length) return exact;
  const norm = brands.filter((b) => normalizeBusinessName(b.business_name) === nq);
  if (norm.length) return norm;
  const starts = brands.filter((b) => lc(b.business_name).startsWith(q) || normalizeBusinessName(b.business_name).startsWith(nq));
  if (starts.length) return starts;
  return brands.filter((b) => lc(b.business_name).includes(q) || (nq.length >= 3 && normalizeBusinessName(b.business_name).includes(nq)) || (nq.length >= 4 && nq.includes(normalizeBusinessName(b.business_name))));
}

const sameCompany = (a: string, b: string) => {
  const x = normalizeBusinessName(a);
  const y = normalizeBusinessName(b);
  return !!x && !!y && (x === y || (y.length >= 4 && x.includes(y)) || (x.length >= 4 && y.includes(x)));
};

// ── tools ────────────────────────────────────────────────────────────────────
async function searchTool(supabase: SupabaseClient, scope: IqScope, query: string): Promise<string> {
  const q = query.trim();
  if (!q) return "Give me a name to search for.";
  const [{ data: brands }, { data: people }] = await Promise.all([
    supabase.from("brands").select("id, business_name, account_manager, engagement_type").neq("status", "archived"),
    supabase.from("team_profiles").select("name, email, title, department"),
  ]);
  const out: string[] = [];
  const clients = matchBrands((brands ?? []) as Array<BrandLite & { engagement_type: string | null }>, q).slice(0, 8);
  for (const b of clients) out.push(`- client: ${b.business_name} — ${b.engagement_type ?? "?"}, AM ${b.account_manager ?? "none"} (/client/${b.id})`);
  for (const p of (people ?? []).filter((p) => has(`${p.name} ${p.email} ${p.title}`, q)).slice(0, 6)) {
    out.push(`- person: ${p.name ?? p.email} — ${[p.title, p.department].filter(Boolean).join(", ")} — ${p.email} (/my/team?q=${encodeURIComponent((p.name as string) ?? "")})`);
  }
  if (scope.sales) {
    const [deals, prospects, contacts] = await Promise.all([cachedDeals().catch(() => null), cachedProspects().catch(() => null), cachedContacts().catch(() => null)]);
    for (const d of [...(deals?.cards ?? []), ...(deals?.recentWon ?? [])].filter((d) => has(`${d.name} ${d.company} ${d.property}`, q)).slice(0, 8)) {
      out.push(`- deal: ${d.name} — ${d.stage}, ${k(d.value)}, owner ${d.owner} (iq:deal/${d.id})`);
    }
    for (const p of (prospects ?? []).filter((p) => !p.converted && has(`${p.company} ${p.contactName}`, q)).slice(0, 6)) {
      out.push(`- prospect: ${p.company} — ${p.status}, contact ${p.contactName || "—"}, owner ${p.owner || "—"} (iq:prospect/${p.id})`);
    }
    for (const c of (contacts ?? []).filter((c) => has(`${c.name} ${c.company} ${c.email}`, q)).slice(0, 8)) {
      out.push(`- contact: ${c.name} — ${[c.title, c.company].filter(Boolean).join(", ")}${c.email ? `, ${c.email}` : ""} (iq:contact/${c.id})`);
    }
  }
  return out.length ? out.join("\n") : `Nothing matches "${q}".`;
}

async function dossierTool(supabase: SupabaseClient, scope: IqScope, name: string): Promise<string> {
  const { data: brands } = await supabase.from("brands").select("*").neq("status", "archived");
  const all = (brands ?? []) as Array<Record<string, unknown> & BrandLite>;
  const hits = matchBrands(all, name);
  if (hits.length === 0) return `No client matches "${name}". Try the search tool.`;
  if (hits.length > 1 && lc(hits[0].business_name) !== lc(name).trim()) {
    return `Several clients match "${name}": ${hits.slice(0, 8).map((h) => `${h.business_name} (/client/${h.id})`).join("; ")}. Ask which one, or pick the obvious one and call again with its exact name.`;
  }
  const b = hits[0];
  const s = (key: string) => {
    const v = b[key];
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const arr = (key: string) => (Array.isArray(b[key]) ? (b[key] as unknown[]).map(String).filter(Boolean) : []);
  const vertical = s("vertical") ? (s("vertical") === "other" ? s("vertical_other") : VERTICAL_LABELS[s("vertical") as BrandVertical]) : null;
  const eng = s("engagement_type") ? ENGAGEMENT_LABELS[s("engagement_type") as EngagementType] ?? s("engagement_type") : null;
  const lines: string[] = [`CLIENT: ${b.business_name} (/client/${b.id})`];
  lines.push(`Engagement ${eng ?? "?"}; vertical ${vertical ?? "?"}${s("vertical_type") ? ` (${s("vertical_type")})` : ""}; AM ${b.account_manager ?? "unassigned"}.`);
  const links = [
    ["website", s("website")],
    ["instagram", s("instagram")],
    ["facebook", s("facebook")],
    ["linkedin", s("linkedin")],
    ["youtube", s("youtube")],
    ["tiktok", s("tiktok")],
    ["Dropbox", s("dropbox_folder_url")],
    ["video assets", s("video_assets_folder_url")],
    ["client assets", s("client_asset_folder_url")],
    ["Canva brand kit", s("canva_brand_kit_url")],
    ["brand guidelines PDF", s("brand_guideline_pdf_url")],
    ["client Monday board", s("client_monday_board_url")],
  ].filter(([, v]) => v);
  if (links.length) lines.push(`Links: ${links.map(([l, v]) => `${l} ${v}`).join("; ")}.`);
  const guide = [
    ["Overview", s("overview_polished") ?? s("overview_client_raw")],
    ["Tagline", s("tagline")],
    ["Brand voice", s("brand_voice")],
    ["Look and feel", s("look_and_feel")],
    ["What to avoid", s("what_to_avoid")],
    ["Inspiration", s("inspiration_references")],
    ["Audience", [s("audience_type"), s("audience_age"), s("audience_gender")].filter(Boolean).join(", ") || null],
    ["Coloring/tone", s("coloring_tone")],
    ["Music", [arr("music_mood").join("/"), arr("music_genre").join("/"), s("music_notes")].filter(Boolean).join("; ") || null],
    ["Internal notes", s("internal_notes")],
  ].filter(([, v]) => v);
  for (const [l, v] of guide) lines.push(`${l}: ${String(v).slice(0, 700)}`);
  const colors = Array.isArray(b.colors) ? (b.colors as Array<{ hex?: string; name?: string }>).map((c) => [c.name, c.hex].filter(Boolean).join(" ")).filter(Boolean) : [];
  if (colors.length) lines.push(`Colors: ${colors.slice(0, 8).join(", ")}.`);

  const [projects, briefs, health] = await Promise.all([
    fetchProjectsForClient(b.business_name).catch(() => null),
    fetchBriefsForClient(b.business_name).catch(() => null),
    // Only this AM's book is read (far lighter than the whole roster).
    scope.leadership || seesAccount(scope.viewer, b.account_manager) ? loadAccountHealth(supabase, undefined, { am: b.account_manager }).catch(() => null) : Promise.resolve(null),
  ]);

  if (projects?.ok && projects.projects.length) {
    const ps = [...projects.projects].sort((x, y) => (y.shootDateIso ?? y.updatedAt).localeCompare(x.shootDateIso ?? x.updatedAt)).slice(0, 12);
    lines.push(`PROJECTS (${projects.projects.length} on All Projects, newest first):`);
    for (const p of ps) {
      lines.push(`- ${p.name} — ${p.status ?? "no status"}${p.projectType ? `, ${p.projectType}` : ""}${p.shootDate ? `, shoot ${p.shootDate}` : ""}${p.am ? `, AM ${p.am}` : ""}${p.briefUrl ? `, brief ${p.briefUrl}` : ""}${p.dropboxUrl ? `, Dropbox ${p.dropboxUrl}` : ""}`);
    }
  } else if (projects && !projects.ok) {
    lines.push("Projects: Monday couldn't be read just now.");
  } else {
    lines.push("Projects: none on All Projects.");
  }

  if (briefs?.ok && briefs.briefs.length) {
    lines.push(`BRIEFS (latest ${Math.min(8, briefs.briefs.length)} of ${briefs.briefs.length}):`);
    for (const br of briefs.briefs.slice(0, 8)) lines.push(`- ${br.project} — ${br.status}${br.date ? `, ${br.date}` : ""}${br.creators ? `, crew ${br.creators}` : ""} (${br.url})`);
  }

  const row = health?.rows.find((r) => r.id === b.id) ?? null;
  if (row) lines.push(`CONTRACT: ${healthLine(row, scope.leadership)}`);

  if (scope.sales) {
    const [deals, contacts] = await Promise.all([cachedDeals().catch(() => null), cachedContacts().catch(() => null)]);
    const ds = [...(deals?.cards ?? []), ...(deals?.recentWon ?? [])].filter((d) => sameCompany(d.company || d.name, b.business_name));
    if (ds.length) {
      lines.push("DEALS:");
      for (const d of ds.slice(0, 10)) lines.push(`- ${d.name} — ${d.stage}, ${k(d.value)}, owner ${d.owner}${d.closeDate ? `, close ${d.closeDate}` : ""}${d.nextStep ? `, next: ${d.nextStep}` : ""} (iq:deal/${d.id})`);
    }
    const cs = (contacts ?? []).filter((c) => sameCompany(c.company, b.business_name));
    if (cs.length) {
      lines.push("CONTACTS:");
      for (const c of cs.slice(0, 12)) lines.push(`- ${c.name} — ${c.title || "—"}${c.email ? `, ${c.email}` : ""}${c.phone ? `, ${c.phone}` : ""} (iq:contact/${c.id})`);
    }
  }
  return lines.join("\n");
}

function healthLine(r: AccountRow, leadership: boolean): string {
  const parts: string[] = [];
  if (r.level) parts.push(`health ${r.level}`);
  if (r.month?.label) parts.push(`this ${r.unit || "period"}: ${r.month.label}`);
  if (r.done != null && r.total != null) parts.push(`${r.done} of ${r.total} deliverables done`);
  if (r.owedPerPeriod) parts.push(`quota ${r.owedPerPeriod} per ${r.unit || "period"}`);
  if (r.renewalDate) parts.push(`renews ${r.renewalDate}${r.daysToRenewal != null ? ` (${r.daysToRenewal}d)` : ""}${r.autoRenew ? ", auto-renew" : r.autoRenew === false ? ", no auto-renew" : ""}`);
  if (r.lastShoot) parts.push(`last shoot ${r.lastShoot}`);
  if (r.nextShoot) parts.push(`next shoot ${r.nextShoot}${r.nextShootName ? ` (${r.nextShootName})` : ""}`);
  if (leadership && r.pooledWith) parts.push(`pooled with ${r.pooledWith}`);
  return parts.join("; ") || "no contract data";
}

async function clientsTool(supabase: SupabaseClient, scope: IqScope): Promise<string> {
  const [{ data: brands }, health] = await Promise.all([
    supabase.from("brands").select("id, business_name, account_manager, engagement_type, vertical, vertical_other").neq("status", "archived").order("business_name"),
    // Someone with no reports only ever sees their own book, so read just that.
    loadAccountHealth(supabase, undefined, !scope.leadership && scope.viewer.names.length <= 1 ? { am: scope.name } : {}).catch(() => null),
  ]);
  const byId = new Map((health?.rows ?? []).map((r) => [r.id, r]));
  const lines = (brands ?? []).map((b) => {
    const vertical = b.vertical ? (b.vertical === "other" ? b.vertical_other : VERTICAL_LABELS[b.vertical as BrandVertical]) : null;
    const parts = [`- ${b.business_name} (/client/${b.id})`, `${b.engagement_type ?? "?"}`, vertical ?? "no vertical", `AM ${b.account_manager || "unassigned"}`];
    const r = byId.get(b.id as string);
    if (r && (scope.leadership || seesAccount(scope.viewer, b.account_manager as string | null))) parts.push(healthLine(r, scope.leadership));
    return parts.join(" — ");
  });
  const note = scope.leadership ? "" : "\n(Contract health shows only for the accounts this person or their reports manage.)";
  return `${lines.length} clients.\n${lines.join("\n")}${note}`;
}

async function salesTool(): Promise<string> {
  const data = await loadSalesDashboard();
  if (!data) return "Sales data is unavailable right now.";
  const now = new Date();
  const y = now.getFullYear();
  const m = now.getMonth();
  const won = data.won.map((w) => ({ ...w, date: parse(w.d) }));
  const lost = data.lostDates.map(parse);
  const ranges: Record<string, { start: Date; end: Date }> = {
    "this month": { start: new Date(y, m, 1), end: new Date(y, m + 1, 1) },
    "this quarter": { start: new Date(y, Math.floor(m / 3) * 3, 1), end: new Date(y, Math.floor(m / 3) * 3 + 3, 1) },
    "this year": { start: new Date(y, 0, 1), end: new Date(y + 1, 0, 1) },
  };
  const lines: string[] = [];
  for (const [label, r] of Object.entries(ranges)) {
    const w = won.filter((x) => x.date >= r.start && x.date < r.end);
    const l = lost.filter((x) => x >= r.start && x < r.end).length;
    const val = w.reduce((s, x) => s + x.v, 0);
    const rate = w.length + l > 0 ? Math.round((w.length / (w.length + l)) * 100) : 0;
    lines.push(`- ${label}: ${k(val)} won across ${w.length} deals (win rate ${rate}%).`);
  }
  const since = new Date(now.getTime() - 90 * 86400000);
  const byOwner = new Map<string, number>();
  const byVert = new Map<string, number>();
  for (const w of won.filter((w) => w.date >= since)) {
    byOwner.set(w.o, (byOwner.get(w.o) ?? 0) + w.v);
    byVert.set(w.vert, (byVert.get(w.vert) ?? 0) + w.v);
  }
  const openTotal = data.openByStage.reduce((s, b) => s + b.value, 0);
  const openCount = data.openByStage.reduce((s, b) => s + b.count, 0);
  const weighted = data.open.reduce((s, d) => s + d.value * (d.prob / 100), 0);
  return [
    `Today: ${todayET()}.`,
    "WON REVENUE:",
    ...lines,
    `OPEN PIPELINE: ${k(openTotal)} across ${openCount} active deals, weighted forecast ${k(weighted)}. By stage: ${data.openByStage.map((b) => `${b.stage} ${b.count}·${k(b.value)}`).join(", ")}. Plus ${data.nurture.count} in nurture (${k(data.nurture.value)}).`,
    `TOP REPS (won, last 90d): ${[...byOwner.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, v]) => `${n} ${k(v)}`).join(", ")}.`,
    `TOP VERTICALS (won, last 90d): ${[...byVert.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([n, v]) => `${n} ${k(v)}`).join(", ")}.`,
    `All-time won: ${data.totalWon.count} deals, ${k(data.totalWon.value)}. For individual deals use the deals tool.`,
  ].join("\n");
}

async function dealsTool(input: Record<string, unknown>): Promise<string> {
  const deals = await cachedDeals();
  if (!deals) return "Deals are unavailable right now.";
  const f = (key: string) => (typeof input[key] === "string" ? (input[key] as string) : undefined);
  const includeWon = input.include_won !== false;
  const pick = (d: (typeof deals.cards)[number]) =>
    has(d.owners.join(" ") + " " + d.owner, f("owner")) && has(d.stage, f("stage")) && has(d.vertical, f("vertical")) && has(`${d.name} ${d.company} ${d.property}`, f("query"));
  const open = deals.cards.filter(pick);
  const won = includeWon ? deals.recentWon.filter(pick) : [];
  const line = (d: (typeof deals.cards)[number]) =>
    `- ${d.name} — ${d.stage}, ${k(d.value)} at ${d.prob}%, owner ${d.owner}${d.closeDate ? `, close ${d.closeDate}` : ""}${d.nextStep ? `, next: ${d.nextStep}${d.nextStepDate ? ` (${d.nextStepDate})` : ""}` : ""}${d.vertical ? `, ${d.vertical}` : ""}${d.dealType ? `, ${d.dealType}` : ""}${d.hot ? ", HOT" : ""}${d.stalled ? ", stalled" : ""}${d.intake ? ", in Deal Intake" : ""} (iq:deal/${d.id})`;
  const out = [`Today ${todayET()}. ${open.length} open deals match${won.length ? `, ${won.length} recently won` : ""}.`];
  out.push(...open.slice(0, 120).map(line));
  if (won.length) out.push("RECENTLY WON:", ...won.slice(0, 30).map(line));
  return out.join("\n");
}

async function prospectsTool(input: Record<string, unknown>): Promise<string> {
  const rows = await cachedProspects();
  if (!rows) return "Prospects are unavailable right now.";
  const f = (key: string) => (typeof input[key] === "string" ? (input[key] as string) : undefined);
  const hit = rows.filter((p) => !p.converted && has(p.owner, f("owner")) && has(p.status, f("status")) && has(p.vertical, f("vertical")) && has(`${p.company} ${p.contactName} ${p.type}`, f("query")));
  return [`${hit.length} prospects match.`, ...hit.slice(0, 100).map((p) => `- ${p.company} — ${p.status || "no status"}, contact ${p.contactName || "—"}, owner ${p.owner || "—"}${p.vertical ? `, ${p.vertical}` : ""}${p.lastTouch ? `, last touch ${p.lastTouch}` : ", never touched"} (iq:prospect/${p.id})`)].join("\n");
}

async function contactsTool(query: string): Promise<string> {
  const rows = await cachedContacts();
  if (!rows) return "Contacts are unavailable right now.";
  const q = query.trim();
  if (!q) return "Give me a company, name or owner to match.";
  const hit = rows.filter((c) => has(`${c.name} ${c.company} ${c.email} ${c.vertical} ${c.owner} ${c.title}`, q));
  return [`${hit.length} contacts match "${q}".`, ...hit.slice(0, 60).map((c) => `- ${c.name} — ${[c.title, c.company].filter(Boolean).join(", ") || "—"}${c.email ? `, ${c.email}` : ""}${c.phone ? `, ${c.phone}` : ""}${c.owner ? `, owner ${c.owner}` : ""}${c.lastTouch ? `, last touch ${c.lastTouch}` : ""}${c.dealCount ? `, ${c.dealCount} deals` : ""} (iq:contact/${c.id})`)].join("\n");
}

async function teamTool(supabase: SupabaseClient, query?: string): Promise<string> {
  const { data } = await supabase.from("team_profiles").select("name, title, department, email, phone, skills, location, manager_email, employment_type").order("name");
  let rows = (data ?? []) as Array<{ name: string | null; title: string | null; department: string | null; email: string; phone: string | null; skills: string[] | null; location: string | null; manager_email: string | null; employment_type: string | null }>;
  const q = (query ?? "").trim().toLowerCase();
  if (q) {
    const hit = rows.filter((r) => `${r.name} ${r.title} ${r.department} ${(r.skills ?? []).join(" ")} ${r.location} ${r.email}`.toLowerCase().includes(q));
    if (hit.length) rows = hit;
  }
  const nameByEmail = new Map(((data ?? []) as Array<{ email: string; name: string | null }>).map((r) => [r.email.toLowerCase(), r.name]));
  const lines = rows.map((r) => {
    const parts = [`- ${r.name ?? r.email} (/my/team?q=${encodeURIComponent(r.name ?? r.email)})`, `${r.title || "—"}${r.department ? ` (${r.department})` : ""}`, r.email];
    if (r.phone) parts.push(r.phone);
    if (r.location) parts.push(r.location);
    if (r.employment_type === "contractor") parts.push("contractor");
    if (r.skills?.length) parts.push(`skills: ${r.skills.slice(0, 8).join(", ")}`);
    if (r.manager_email) parts.push(`reports to ${nameByEmail.get(r.manager_email.toLowerCase()) ?? r.manager_email}`);
    return parts.join(" — ");
  });
  return `${rows.length} ${q ? "matching" : "team"} members.\n${lines.join("\n")}`;
}

async function timeOffTool(scope: IqScope): Promise<string> {
  const { ok, outToday, upcoming } = await fetchTimeOffSoon(45);
  if (!ok) return "Time off is unavailable right now.";
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const visible = scope.leadership ? upcoming : upcoming.filter((u) => scope.viewer.names.includes(norm(u.name)));
  const out = outToday.length ? outToday.map((p) => `${p.name}${p.multiDay ? ` (back ${fmtDay(p.returns)})` : ""}`).join(", ") : "nobody, everyone is in";
  const up = visible.length ? visible.map((u) => `${u.name} ${u.from}${u.to > u.from ? `→${u.to}` : ""}`).join("; ") : "none";
  const note = scope.leadership ? "" : " (Upcoming time off only covers this person and their direct reports.)";
  return `Out today: ${out}.\nUpcoming approved time off, next 45 days: ${up}.${note}`;
}

async function eventsTool(supabase: SupabaseClient): Promise<string> {
  const [{ data: events }, { data: updates }] = await Promise.all([
    supabase.from("team_events").select("title, kind, starts_at, ends_at, location, notes").gte("starts_at", new Date(Date.now() - 31 * 86400 * 1000).toISOString()).order("starts_at").limit(40),
    supabase.from("team_updates").select("title, body, kind, created_at, created_by_name").order("created_at", { ascending: false }).limit(8),
  ]);
  const ev = (events ?? []).filter((e) => !isOver(e as { starts_at: string; ends_at: string | null }));
  return [
    `UPCOMING (${ev.length}):`,
    ...ev.map((e) => `- ${e.title} — ${eventWhenLabel(e as { starts_at: string; ends_at: string | null; kind: string | null })}${e.location ? `, ${e.location}` : ""}${e.notes ? `. ${String(e.notes).slice(0, 200)}` : ""}`),
    "LATEST UPDATES:",
    ...(updates ?? []).map((u) => `- ${String(u.created_at).slice(0, 10)} ${u.title}${u.created_by_name ? ` (${u.created_by_name})` : ""}${u.body ? `: ${String(u.body).slice(0, 240)}` : ""}`),
    "Full list: /my/events",
  ].join("\n");
}

export async function runIqTool(name: string, input: Record<string, unknown>, ctx: { supabase: SupabaseClient; scope: IqScope }): Promise<string> {
  const { supabase, scope } = ctx;
  const tool = ALL_TOOLS.find((t) => t.name === name);
  if (!tool) return `Unknown tool: ${name}.`;
  if (tool.gate === "sales" && !scope.sales) return "This person doesn't have sales access.";
  const q = (key: string) => (typeof input?.[key] === "string" ? (input[key] as string).slice(0, 200) : "");
  try {
    switch (name) {
      case "search":
        return await searchTool(supabase, scope, q("query"));
      case "client_dossier":
        return await dossierTool(supabase, scope, q("client"));
      case "clients_accounts":
        return await clientsTool(supabase, scope);
      case "sales_pipeline":
        return await salesTool();
      case "deals":
        return await dealsTool(input ?? {});
      case "prospects":
        return await prospectsTool(input ?? {});
      case "contacts":
        return await contactsTool(q("query"));
      case "team_directory":
        return await teamTool(supabase, q("query") || undefined);
      case "time_off":
        return await timeOffTool(scope);
      case "company_events":
        return await eventsTool(supabase);
      case "find_footage":
        return await searchFootageText(q("query"));
    }
    return `Unknown tool: ${name}.`;
  } catch {
    return `Couldn't load ${name} right now.`;
  }
}

/** Short status line the palette shows while a tool runs. */
export const TOOL_STATUS: Record<string, string> = {
  search: "Searching records",
  client_dossier: "Pulling the client file",
  clients_accounts: "Reading the client roster",
  sales_pipeline: "Checking the pipeline numbers",
  deals: "Reading deals",
  prospects: "Reading prospects",
  contacts: "Looking through contacts",
  team_directory: "Checking the team",
  time_off: "Checking time off",
  company_events: "Checking company events",
  find_footage: "Searching the footage index",
};
