// The instant-search index behind Surroundings IQ. Two parts so the palette is
// useful the moment it opens:
//   core  — Supabase only (fast): clients, people, upcoming company events, pages
//   sales — Monday (slower, cached two minutes): deals, prospects, contacts
// Items are compact on purpose (contacts alone are ~1,500 rows).

import { unstable_cache } from "next/cache";
import type { createSupabaseServerClient } from "@/lib/supabase/server";
import { ENGAGEMENT_LABELS, VERTICAL_LABELS, type BrandVertical, type EngagementType } from "@/types/brand";
import { loadPipelineDeals } from "@/lib/monday/pipeline-board";
import { fetchProspects } from "@/lib/monday/prospects";
import { fetchContacts } from "@/lib/monday/contacts";
import { eventWhenLabel, isOver } from "@/lib/team/events";
import { pagesFor } from "@/lib/iq/pages";
import type { IqScope } from "@/lib/iq/scope";

export type IqKind = "client" | "deal" | "prospect" | "contact" | "person" | "page" | "event";

export type IqItem = {
  k: IqKind;
  id: string;
  /** Title */
  t: string;
  /** Subtitle */
  s: string;
  /** Extra words to match on (lowercased) */
  h: string;
  /** Where it goes. Drawer kinds (deal/prospect/contact) open in place instead. */
  href?: string;
};

const lc = (...parts: Array<string | null | undefined>) => parts.filter(Boolean).join(" ").toLowerCase();

export async function loadCoreIndex(supabase: ReturnType<typeof createSupabaseServerClient>, scope: IqScope): Promise<IqItem[]> {
  const [{ data: brands }, { data: people }, { data: events }] = await Promise.all([
    supabase.from("brands").select("id, business_name, account_manager, engagement_type, vertical, vertical_other, vertical_type, website, status").neq("status", "archived").order("business_name"),
    supabase.from("team_profiles").select("email, name, title, department, location, skills").order("name"),
    supabase
      .from("team_events")
      .select("id, title, kind, starts_at, ends_at, location")
      .gte("starts_at", new Date(Date.now() - 31 * 86400 * 1000).toISOString())
      .order("starts_at", { ascending: true })
      .limit(40),
  ]);

  const items: IqItem[] = [];

  for (const b of brands ?? []) {
    const vertical = b.vertical ? (b.vertical === "other" ? (b.vertical_other as string | null) : VERTICAL_LABELS[b.vertical as BrandVertical]) : null;
    const eng = b.engagement_type ? ENGAGEMENT_LABELS[b.engagement_type as EngagementType] ?? (b.engagement_type as string) : null;
    items.push({
      k: "client",
      id: b.id as string,
      t: (b.business_name as string) || "Untitled",
      s: [eng, vertical, b.account_manager ? `AM ${b.account_manager}` : "No AM"].filter(Boolean).join(" · "),
      h: lc(b.account_manager as string, vertical, b.vertical_type as string, b.website as string),
      href: `/client/${b.id}`,
    });
  }

  for (const p of people ?? []) {
    const name = ((p.name as string | null) ?? "").trim() || (p.email as string);
    items.push({
      k: "person",
      id: p.email as string,
      t: name,
      s: [p.title, p.department].filter(Boolean).join(" · ") || (p.email as string),
      h: lc(p.email as string, p.location as string, ((p.skills as string[] | null) ?? []).join(" ")),
      href: `/my/team?q=${encodeURIComponent(name)}`,
    });
  }

  for (const e of (events ?? []).filter((x) => !isOver(x as { starts_at: string; ends_at: string | null }))) {
    items.push({
      k: "event",
      id: e.id as string,
      t: e.title as string,
      s: [eventWhenLabel(e as { starts_at: string; ends_at: string | null }), e.location].filter(Boolean).join(" · "),
      h: lc(e.kind as string, e.location as string),
      href: "/my/events",
    });
  }

  for (const p of pagesFor(scope)) {
    items.push({ k: "page", id: p.path, t: p.label, s: p.hint, h: p.keywords, href: p.path });
  }

  return items;
}

// Monday reads are no-store at the source; the index caches them briefly so
// opening IQ a few times in a row doesn't re-read 1,500 contacts each time.
export const cachedDeals = unstable_cache(async () => (await loadPipelineDeals()) ?? null, ["iq-deals"], { revalidate: 120 });
export const cachedProspects = unstable_cache(async () => (await fetchProspects()) ?? null, ["iq-prospects"], { revalidate: 120 });
export const cachedContacts = unstable_cache(async () => (await fetchContacts()) ?? null, ["iq-contacts"], { revalidate: 300 });

const money = (v: number) => (v >= 1_000_000 ? `$${(v / 1_000_000).toFixed(1)}M` : v >= 1000 ? `$${Math.round(v / 1000)}k` : v > 0 ? `$${v}` : "");

export async function loadSalesIndex(scope: IqScope): Promise<IqItem[]> {
  if (!scope.sales) return [];
  const [deals, prospects, contacts] = await Promise.all([
    cachedDeals().catch(() => null),
    cachedProspects().catch(() => null),
    cachedContacts().catch(() => null),
  ]);
  const items: IqItem[] = [];
  const seen = new Set<string>();
  for (const d of [...(deals?.cards ?? []), ...(deals?.recentWon ?? [])]) {
    if (seen.has(d.id)) continue;
    seen.add(d.id);
    items.push({
      k: "deal",
      id: d.id,
      t: d.name,
      s: [d.stage, money(d.value), d.owner].filter(Boolean).join(" · "),
      h: lc(d.company, d.property, d.vertical, d.dealType, d.owners.join(" ")),
    });
  }
  for (const p of prospects ?? []) {
    if (p.converted) continue;
    items.push({
      k: "prospect",
      id: p.id,
      t: p.company,
      s: [p.status, p.contactName, p.owner].filter(Boolean).join(" · "),
      h: lc(p.contactName, p.vertical, p.type, p.owner),
    });
  }
  for (const c of contacts ?? []) {
    items.push({
      k: "contact",
      id: c.id,
      t: c.name,
      s: [c.title, c.company].filter(Boolean).join(" · ") || c.email,
      h: lc(c.company, c.email, c.vertical, c.owner),
    });
  }
  return items;
}
