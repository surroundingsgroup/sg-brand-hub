// When each of a client's projects last had feedback asked for (from
// brand_activity_log). An emailed ask wins over a copied link.

import type { createSupabaseServerClient } from "@/lib/supabase/server";
import { FEEDBACK_SOURCE, type FeedbackAsk } from "./link";

type Row = { created_at: string; metadata: { via?: string; project_id?: string; to?: string | null; by?: string | null } | null };

export async function loadFeedbackAsks(
  supabase: ReturnType<typeof createSupabaseServerClient>,
  brandId: string
): Promise<Record<string, FeedbackAsk>> {
  const { data, error } = await supabase
    .from("brand_activity_log")
    .select("created_at, metadata")
    .eq("brand_id", brandId)
    .eq("metadata->>source", FEEDBACK_SOURCE)
    .order("created_at", { ascending: false })
    .limit(200);
  if (error || !data) return {};
  const out: Record<string, FeedbackAsk> = {};
  for (const r of data as Row[]) {
    const id = r.metadata?.project_id;
    if (!id) continue;
    const via = r.metadata?.via === "email" ? "email" : "link";
    const seen = out[id];
    if (seen && (seen.via === "email" || via === "link")) continue;
    out[id] = { at: r.created_at, by: r.metadata?.by ?? null, to: r.metadata?.to ?? null, via };
  }
  return out;
}
