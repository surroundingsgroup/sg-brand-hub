// Read-only tools for the company "Ask Surroundings" assistant. Each returns a
// compact text snapshot of one domain so the model pulls only what a question
// needs. v1 is leadership-only (sees everything), so there is no per-row access
// filtering here — the route gates the whole assistant.

import type { SupabaseClient } from "@supabase/supabase-js";
import { loadSalesDashboard } from "@/lib/monday/sales-dashboard";
import { loadAccountHealth } from "@/lib/scope/accounts";
import { fetchTimeOffSoon } from "@/lib/pto/team";
import { searchFootageText } from "@/lib/footage/search";

export type AssistantTool = { name: string; description: string; input_schema: { type: "object"; properties: Record<string, unknown>; required?: string[] } };

export const ASSISTANT_TOOLS: AssistantTool[] = [
  {
    name: "sales_pipeline",
    description:
      "Sales pipeline and won-revenue numbers from the Deals board: won revenue by week/month/quarter/year, win rate, open pipeline by stage and weighted forecast, the biggest open deals, and rep & vertical leaderboards. Use for anything about deals, revenue, forecast, pacing, quotas, or how reps are doing.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "clients_accounts",
    description:
      "The full client roster with contract health: each client's account manager, service lines, health (on track vs at risk), contract renewal date and days until renewal, whether it auto-renews, last and next shoot dates, and amount owed per period. Use for questions about clients, accounts, who manages whom, at-risk accounts, upcoming renewals, or shoot schedules.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "team_directory",
    description:
      "The team directory: each person's name, title, department, email, phone, manager, location, and skills. Use for who does what, who to contact, team size, reporting lines, or finding someone with a particular skill.",
    input_schema: { type: "object", properties: { query: { type: "string", description: "Optional name, skill, or department to focus on." } } },
  },
  {
    name: "time_off",
    description: "Time off from the Time Off Request board: who is out today, and approved upcoming time off over the next ~6 weeks with dates. Use for who's out, who's covering, or planning around absences.",
    input_schema: { type: "object", properties: {} },
  },
  {
    name: "find_footage",
    description:
      "Find a shoot's project folder by what someone remembers about it (client, boat, project, person). Searches the footage index across Dropbox and the NAS archive and returns the top matching projects with where they live and the folder path. Use for 'where is the footage for X', 'find the X shoot', or locating a project's files. It returns locations and paths only; to get a share link, use the Find footage page.",
    input_schema: { type: "object", properties: { query: { type: "string", description: "What the person remembers about the shoot." } }, required: ["query"] },
  },
];

function k(v: number): string {
  const n = Math.round(v);
  const a = Math.abs(n);
  if (a >= 1_000_000) return `$${(n / 1_000_000).toFixed(a >= 10_000_000 ? 1 : 2)}M`;
  if (a >= 1_000) return `$${(n / 1_000).toFixed(a >= 100_000 ? 0 : 1)}k`;
  return `$${n}`;
}
function parse(d: string): Date {
  return new Date(d + "T00:00:00");
}
function fmtDay(ymd: string): string {
  return new Date(`${ymd}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" });
}

async function salesText(): Promise<string> {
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
  const recent = won.filter((w) => w.date >= since);
  const byOwner = new Map<string, number>();
  const byVert = new Map<string, number>();
  for (const w of recent) {
    byOwner.set(w.o, (byOwner.get(w.o) ?? 0) + w.v);
    byVert.set(w.vert, (byVert.get(w.vert) ?? 0) + w.v);
  }
  const reps = [...byOwner.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const verts = [...byVert.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  const openTotal = data.openByStage.reduce((s, b) => s + b.value, 0);
  const openCount = data.openByStage.reduce((s, b) => s + b.count, 0);
  const weighted = data.open.reduce((s, d) => s + d.value * (d.prob / 100), 0);
  return [
    `Today: ${now.toISOString().slice(0, 10)}.`,
    `WON REVENUE:`,
    ...lines,
    `OPEN PIPELINE: ${k(openTotal)} across ${openCount} active deals, weighted forecast ${k(weighted)}. By stage: ${data.openByStage.map((b) => `${b.stage} ${b.count}·${k(b.value)}`).join(", ")}. Plus ${data.nurture.count} in nurture (${k(data.nurture.value)}).`,
    `TOP OPEN DEALS: ${data.open.slice(0, 8).map((d) => `${d.company} [${d.stage}, ${k(d.value)}, ${d.prob}%, owner ${d.owner}${d.closeDate ? `, close ${d.closeDate}` : ""}]`).join("; ")}.`,
    `TOP REPS (won, last 90d): ${reps.map(([n, v]) => `${n} ${k(v)}`).join(", ")}.`,
    `TOP VERTICALS (won, last 90d): ${verts.map(([n, v]) => `${n} ${k(v)}`).join(", ")}.`,
    `All-time won: ${data.totalWon.count} deals, ${k(data.totalWon.value)}.`,
  ].join("\n");
}

async function clientsText(supabase: SupabaseClient): Promise<string> {
  const health = await loadAccountHealth(supabase);
  const lines = health.rows.map((r) => {
    const parts = [`- ${r.name}`];
    parts.push(`AM ${r.am || "unassigned"}`);
    if (r.services.length) parts.push(r.services.slice(0, 6).join("/"));
    if (r.level) parts.push(`health ${r.level}`);
    if (r.renewalDate) parts.push(`renews ${r.renewalDate}${r.daysToRenewal != null ? ` (${r.daysToRenewal}d)` : ""}${r.autoRenew ? ", auto-renew" : r.autoRenew === false ? ", no auto-renew" : ""}`);
    if (r.nextShoot) parts.push(`next shoot ${r.nextShoot}`);
    if (r.owedPerPeriod) parts.push(`owes ${k(r.owedPerPeriod)}/${r.unit || "period"}`);
    return parts.join(" — ");
  });
  const missing = health.missingScope.length ? `\nRetainer clients with no scope entered yet: ${health.missingScope.map((m) => m.name).join(", ")}.` : "";
  return `${health.rows.length} clients.\n${lines.join("\n")}${missing}`;
}

async function teamText(supabase: SupabaseClient, query?: string): Promise<string> {
  const { data } = await supabase.from("team_profiles").select("name, title, department, email, phone, skills, location, manager_email, employment_type").order("name");
  let rows = (data ?? []) as Array<{ name: string | null; title: string | null; department: string | null; email: string; phone: string | null; skills: string[] | null; location: string | null; manager_email: string | null; employment_type: string | null }>;
  const q = (query ?? "").trim().toLowerCase();
  if (q) {
    const hit = rows.filter((r) => `${r.name} ${r.title} ${r.department} ${(r.skills ?? []).join(" ")} ${r.location}`.toLowerCase().includes(q));
    if (hit.length) rows = hit;
  }
  const lines = rows.map((r) => {
    const parts = [`- ${r.name ?? r.email}`];
    parts.push(`${r.title || "—"}${r.department ? ` (${r.department})` : ""}`);
    parts.push(r.email);
    if (r.phone) parts.push(r.phone);
    if (r.employment_type === "contractor") parts.push("contractor");
    if (r.skills?.length) parts.push(`skills: ${r.skills.slice(0, 8).join(", ")}`);
    if (r.manager_email) parts.push(`reports to ${r.manager_email}`);
    return parts.join(" — ");
  });
  return `${rows.length} ${q ? "matching" : "team"} members.\n${lines.join("\n")}`;
}

async function timeOffText(): Promise<string> {
  const { ok, outToday, upcoming } = await fetchTimeOffSoon(45);
  if (!ok) return "Time-off data is unavailable right now.";
  const out = outToday.length ? outToday.map((p) => `${p.name}${p.multiDay ? ` (back ${fmtDay(p.returns)})` : ""}`).join(", ") : "nobody — everyone is in";
  const up = upcoming.length ? upcoming.map((u) => `${u.name} ${u.from}${u.to > u.from ? `→${u.to}` : ""}`).join("; ") : "none scheduled";
  return `Out today: ${out}.\nUpcoming approved time off (next 45 days): ${up}.`;
}

export async function runAssistantTool(name: string, input: Record<string, unknown>, supabase: SupabaseClient): Promise<string> {
  try {
    if (name === "sales_pipeline") return await salesText();
    if (name === "clients_accounts") return await clientsText(supabase);
    if (name === "team_directory") return await teamText(supabase, typeof input?.query === "string" ? input.query : undefined);
    if (name === "time_off") return await timeOffText();
    if (name === "find_footage") return await searchFootageText(typeof input?.query === "string" ? input.query : "");
    return `Unknown tool: ${name}.`;
  } catch {
    return `Couldn't load ${name} right now.`;
  }
}
