// Live Footage Finder search. Reads the index (service-role, server-side),
// ranks with the pure matcher, and groups the same project across its locations
// into one result with Client Archive 2 listed first.
//
// At this scale (a few thousand folder rows) ranking in JS over the non-stale
// rows is fast and keeps one ranking implementation shared with the test. The
// pg_trgm index on search_text is in place for a SQL prefilter if it ever grows.

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { rankMatches, squashText } from "./match";
import { FOOTAGE_ROOTS } from "./roots";
import type { FootageResult, FootageLocation, FootageProjectRow } from "./types";

const MONDAY_SLUG = "nauticalnetwork";

function locationLabelFor(source: string, root: string): { priority: number; label: string } {
  const r = FOOTAGE_ROOTS.find((x) => x.source === source && x.root === root);
  return { priority: r?.priority ?? 9, label: r?.locationLabel ?? root };
}

function mondayUrl(itemId: string | null): string | null {
  const boardId = process.env.MONDAY_BOARD_ID_ALL_PROJECTS;
  if (!itemId || !boardId) return null;
  return `https://${MONDAY_SLUG}.monday.com/boards/${boardId}/pulses/${itemId}`;
}

async function loadLiveRows(): Promise<FootageProjectRow[]> {
  const db = createSupabaseAdminClient();
  const rows: FootageProjectRow[] = [];
  // Page through non-stale rows (PostgREST caps a single response).
  const pageSize = 1000;
  for (let from = 0; from < 50_000; from += pageSize) {
    const { data, error } = await db
      .from("footage_projects")
      .select("id, source, root, status, client, year, project, path, created_on, modified_at, monday_item_id, monday_project_name, search_text, search_squash")
      .eq("stale", false)
      .range(from, from + pageSize - 1);
    if (error || !data || data.length === 0) break;
    rows.push(...(data as FootageProjectRow[]));
    if (data.length < pageSize) break;
  }
  return rows;
}

function groupKey(r: { client: string; year: number | null; project: string }): string {
  return `${squashText(r.client)}|${r.year ?? ""}|${squashText(r.project)}`;
}

export async function searchFootage(query: string, limit = 10): Promise<FootageResult[]> {
  const q = (query || "").trim();
  if (!q) return [];
  const rows = await loadLiveRows();
  if (rows.length === 0) return [];

  const ranked = rankMatches(q, rows, 120); // over-fetch, then group and cut

  const groups = new Map<string, FootageResult>();
  for (const r of ranked) {
    const key = groupKey(r);
    const { priority, label } = locationLabelFor(r.source, r.root);
    const loc: FootageLocation = { id: r.id, source: r.source, root: r.root, path: r.path, priority, locationLabel: label };
    const existing = groups.get(key);
    if (existing) {
      existing.locations.push(loc);
      existing.score = Math.max(existing.score, r.score);
      // Prefer a monday match / created date if this row has one and the group lacks it.
      if (!existing.mondayItemId && r.monday_item_id) {
        existing.mondayItemId = r.monday_item_id;
        existing.mondayUrl = mondayUrl(r.monday_item_id);
      }
      if (!existing.createdOn && r.created_on) existing.createdOn = r.created_on;
    } else {
      groups.set(key, {
        key,
        client: r.client,
        project: r.project,
        year: r.year,
        status: r.status,
        createdOn: r.created_on,
        mondayItemId: r.monday_item_id,
        mondayUrl: mondayUrl(r.monday_item_id),
        score: r.score,
        locations: [loc],
      });
    }
  }

  const results = Array.from(groups.values());
  for (const g of results) g.locations.sort((a, b) => a.priority - b.priority || a.locationLabel.localeCompare(b.locationLabel));
  results.sort((a, b) => b.score - a.score);
  return results.slice(0, limit);
}

// Distinct client names in the index, for the "no results" suggestion.
export async function closestClients(query: string, limit = 5): Promise<string[]> {
  const db = createSupabaseAdminClient();
  const { data } = await db.from("footage_projects").select("client").eq("stale", false).limit(5000);
  const clients = Array.from(new Set(((data as { client: string }[] | null) ?? []).map((r) => r.client).filter(Boolean)));
  const qs = squashText(query);
  if (!qs) return clients.slice(0, limit);
  const scored = clients
    .map((c) => {
      const cs = squashText(c);
      let overlap = 0;
      for (let i = 0; i < qs.length - 1; i++) if (cs.includes(qs.slice(i, i + 2))) overlap++;
      return { c, overlap };
    })
    .sort((a, b) => b.overlap - a.overlap)
    .filter((x) => x.overlap > 0);
  return (scored.length ? scored.map((x) => x.c) : clients).slice(0, limit);
}

// A compact text block of the top results, for the assistant tool.
export async function searchFootageText(query: string): Promise<string> {
  const results = await searchFootage(query, 8);
  if (results.length === 0) {
    const near = await closestClients(query);
    return near.length
      ? `No footage projects matched "${query}". Closest clients in the archive: ${near.join(", ")}. Try one of those on the Find footage page.`
      : `No footage projects matched "${query}". The footage index may be empty or still building.`;
  }
  const lines = results.map((r) => {
    const where = r.locations.map((l) => l.locationLabel).join(", ");
    const yr = r.year ? ` (${r.year})` : "";
    return `- ${r.client}: ${r.project}${yr} — found in ${where}. Path: ${r.locations[0].path}`;
  });
  return `Top footage matches for "${query}":\n${lines.join("\n")}\nOpen the Find footage page to get a share link.`;
}
