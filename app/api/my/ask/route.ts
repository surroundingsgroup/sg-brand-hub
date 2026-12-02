// /api/my/ask: the "Ask Surroundings" sales assistant. A signed-in sales/
// leadership user asks a plain question; we ground Claude in the live Deals
// board numbers and return a short, concrete answer. Read-only — it never
// writes to Monday.

import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { isSalesEmail } from "@/lib/sales-access";
import { loadSalesDashboard, type SalesData } from "@/lib/monday/sales-dashboard";
import { loadGrowthStats, type GrowthStats } from "@/lib/monday/growth-stats";

export const runtime = "nodejs";
export const maxDuration = 60;
export const dynamic = "force-dynamic";

async function isSales(email: string | null): Promise<boolean> {
  return isSalesEmail(email);
}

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

// Compact, model-friendly summary of the board so answers stay grounded.
function summarize(data: SalesData, now: Date, growth: GrowthStats | null): string {
  const y = now.getFullYear();
  const mo = now.getMonth();
  const day = now.getDay();
  const ranges: Record<string, { start: Date; end: Date }> = {
    "this week": { start: new Date(y, mo, now.getDate() - day), end: new Date(y, mo, now.getDate() - day + 7) },
    "this month": { start: new Date(y, mo, 1), end: new Date(y, mo + 1, 1) },
    "last month": { start: new Date(y, mo - 1, 1), end: new Date(y, mo, 1) },
    "this quarter": { start: new Date(y, Math.floor(mo / 3) * 3, 1), end: new Date(y, Math.floor(mo / 3) * 3 + 3, 1) },
    "this year": { start: new Date(y, 0, 1), end: new Date(y + 1, 0, 1) },
  };
  const won = data.won.map((w) => ({ ...w, date: parse(w.d) }));
  const lost = data.lostDates.map(parse);
  const lines: string[] = [];
  for (const [label, r] of Object.entries(ranges)) {
    const w = won.filter((x) => x.date >= r.start && x.date < r.end);
    const l = lost.filter((x) => x >= r.start && x < r.end).length;
    const val = w.reduce((s, x) => s + x.v, 0);
    const rate = w.length + l > 0 ? Math.round((w.length / (w.length + l)) * 100) : 0;
    lines.push(`- ${label}: ${k(val)} won across ${w.length} deals (win rate ${rate}%, ${l} lost).`);
  }

  // last 90 days leaderboards
  const since = new Date(now.getTime() - 90 * 86400000);
  const recent = won.filter((w) => w.date >= since);
  const byOwner = new Map<string, { v: number; n: number }>();
  const byVert = new Map<string, { v: number; n: number }>();
  for (const w of recent) {
    const a = byOwner.get(w.o) ?? { v: 0, n: 0 };
    a.v += w.v; a.n += 1; byOwner.set(w.o, a);
    const b = byVert.get(w.vert) ?? { v: 0, n: 0 };
    b.v += w.v; b.n += 1; byVert.set(w.vert, b);
  }
  const reps = [...byOwner.entries()].sort((a, b) => b[1].v - a[1].v).slice(0, 6);
  const verts = [...byVert.entries()].sort((a, b) => b[1].v - a[1].v).slice(0, 6);

  const openTotal = data.openByStage.reduce((s, b) => s + b.value, 0);
  const openCount = data.openByStage.reduce((s, b) => s + b.count, 0);
  const weighted = data.open.reduce((s, d) => s + d.value * (d.prob / 100), 0);
  const topOpen = data.open.slice(0, 10);

  // New-business intake by creation date (new deals created + new prospects
  // added), so the assistant can answer "how many leads did we get in <month>".
  const intake: string[] = [];
  if (growth) {
    const months = growth.month ?? [];
    const years = growth.year ?? [];
    if (months.length) {
      intake.push(``, `NEW INTAKE BY MONTH — "leads" = new DEALS created on the board, "prospects" = new rows added to the Prospects board (trailing 12 months, by creation date):`);
      intake.push(months.map((b) => `${b.label}: ${b.leads} deals, ${b.prospects} prospects`).join("; ") + ".");
    }
    if (years.length) {
      intake.push(`NEW INTAKE BY YEAR: ${years.map((b) => `${b.label}: ${b.leads} deals, ${b.prospects} prospects`).join("; ")}.`);
    }
  } else {
    intake.push(``, `NEW INTAKE (deals/prospects created over time): not available right now.`);
  }

  return [
    `Today: ${now.toISOString().slice(0, 10)}.`,
    ``,
    `WON REVENUE BY PERIOD:`,
    ...lines,
    ``,
    `OPEN PIPELINE (active stages only): ${k(openTotal)} across ${openCount} deals, weighted forecast ${k(weighted)}.`,
    `By stage: ${data.openByStage.map((b) => `${b.stage} ${b.count}·${k(b.value)}`).join(", ")}.`,
    `Nurture (not active): ${data.nurture.count} deals, ${k(data.nurture.value)}.`,
    ``,
    `TOP OPEN DEALS (by value): ${topOpen.map((d) => `${d.company} [${d.stage}, ${k(d.value)}, ${d.prob}% close, owner ${d.owner}${d.closeDate ? `, close ${d.closeDate}` : ""}]`).join("; ")}.`,
    ``,
    `TOP REPS (won, last 90 days): ${reps.map(([n, x]) => `${n} ${k(x.v)} (${x.n})`).join(", ")}.`,
    `TOP VERTICALS (won, last 90 days): ${verts.map(([n, x]) => `${n} ${k(x.v)} (${x.n})`).join(", ")}.`,
    ...intake,
    ``,
    `All-time won: ${data.totalWon.count} deals, ${k(data.totalWon.value)}.`,
  ].join("\n");
}

// Rebuild SalesData from what the client sent (the user's own dashboard view),
// coercing types and capping array sizes. Returns null if it doesn't look like
// our shape, so the caller falls back to a fresh server load.
function fromClient(c: unknown): SalesData | null {
  if (!c || typeof c !== "object") return null;
  const o = c as Record<string, unknown>;
  if (!Array.isArray(o.won)) return null;
  const s = (v: unknown) => String(v ?? "");
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Number(v) : 0);
  const arr = (v: unknown) => (Array.isArray(v) ? v : []);
  const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
  const names = (v: unknown) => arr(v).map((x) => s(x).slice(0, 80)).filter(Boolean).slice(0, 8);
  try {
    return {
      won: arr(o.won).slice(0, 4000).map((w) => { const r = obj(w); return { d: s(r.d).slice(0, 10), v: n(r.v), o: s(r.o).slice(0, 80), owners: names(r.owners), vert: s(r.vert).slice(0, 60), type: s(r.type).slice(0, 48), nb: Boolean(r.nb) }; }),
      lostDates: arr(o.lostDates).slice(0, 4000).map((d) => s(d).slice(0, 10)),
      open: arr(o.open).slice(0, 600).map((d) => { const r = obj(d); return { id: s(r.id).slice(0, 40), name: s(r.name).slice(0, 160), company: s(r.company).slice(0, 160), value: n(r.value), prob: n(r.prob), stage: s(r.stage).slice(0, 60), owner: s(r.owner).slice(0, 80), owners: names(r.owners), type: s(r.type).slice(0, 48), closeDate: r.closeDate ? s(r.closeDate).slice(0, 10) : null, url: s(r.url).slice(0, 240) }; }),
      openByStage: arr(o.openByStage).slice(0, 24).map((b) => { const r = obj(b); return { stage: s(r.stage).slice(0, 60), count: n(r.count), value: n(r.value) }; }),
      nurture: { count: n(obj(o.nurture).count), value: n(obj(o.nurture).value) },
      totalWon: { count: n(obj(o.totalWon).count), value: n(obj(o.totalWon).value) },
      people: names(o.people),
      generatedAt: s(o.generatedAt).slice(0, 40),
    };
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  const email = user?.email ?? null;
  if (!user) return NextResponse.json({ error: "Your session expired — refresh and sign in again." }, { status: 401 });
  if (!(await isSales(email))) return NextResponse.json({ error: "You don't have access to the sales assistant." }, { status: 403 });

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return NextResponse.json({ error: "The assistant isn't configured yet." }, { status: 503 });

  let question = "";
  let provided: unknown = null;
  let period = "";
  try {
    const body = (await request.json()) as { question?: unknown; context?: unknown; period?: unknown };
    question = String(body.question ?? "").trim().slice(0, 500);
    provided = body.context ?? null;
    period = String(body.period ?? "").slice(0, 12);
  } catch {
    return NextResponse.json({ error: "Bad request." }, { status: 400 });
  }
  if (!question) return NextResponse.json({ error: "Ask a question first." }, { status: 400 });

  // Use the numbers the dashboard already loaded (the signed-in user's own view)
  // so we skip a full board refetch; fall back to loading it if none was sent.
  // New-lead/deal-creation counts (growth stats) load in parallel so the
  // assistant can answer intake questions too ("how many leads in December").
  const growthP = loadGrowthStats().catch(() => null);
  const data = fromClient(provided) ?? (await loadSalesDashboard().catch(() => null));
  const growth = await growthP;
  if (!data) return NextResponse.json({ error: "Couldn't load the sales numbers just now." }, { status: 502 });

  const viewing = /^(week|month|quarter|year)$/.test(period) ? `\nThe user is currently viewing the "${period}" range on the dashboard, so prefer that range unless they ask otherwise.` : "";
  const context = summarize(data, new Date(), growth);
  const client = new Anthropic({ apiKey: key });

  try {
    const msg = await client.messages.create({
      model: "claude-sonnet-5-5",
      max_tokens: 700,
      system:
        "You are the Surroundings sales assistant inside the team's internal hub. Answer the user's question using ONLY the sales data provided — never invent numbers. Lead with the direct answer. Keep the whole reply under about 90 words. When you rank or list things, use up to 4 short lines, each starting with '- '. Use $k/$M for money and name specific deals, reps, or stages. Questions about how many leads, new deals, or prospects came in during a period are answered from the NEW INTAKE section (new deals created / prospects added, by creation date) — closed/won revenue is a different thing, don't conflate them. If the data doesn't cover the question, say so briefly. Plain text only — never use markdown, asterisks (**), headers, or bold. No preamble, no sign-off.",
      messages: [
        { role: "user", content: `Sales data (Surroundings, live from the Deals board):\n\n${context}${viewing}\n\n---\n\nQuestion: ${question}` },
      ],
    });
    const answer = msg.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
    return NextResponse.json({ answer: answer || "I couldn't find an answer in the data." });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message.slice(0, 200) : "The assistant had a problem — try again." }, { status: 502 });
  }
}
