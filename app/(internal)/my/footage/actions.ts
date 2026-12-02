"use server";

import { createSupabaseServerClient, currentUser } from "@/lib/supabase/server";
import { getViewer } from "@/lib/access";
import { getFootageLink, type FootageLinkResult } from "@/lib/footage/links";
import { reindexBatch } from "@/lib/footage/indexer";
import type { FootageSource } from "@/lib/footage/types";

// Make (or reuse) a share link for a footage location. Any signed-in team
// member can do this; the request is logged against them.
export async function requestFootageLink(input: {
  source: FootageSource;
  path: string;
  clientFacing?: boolean;
}): Promise<FootageLinkResult> {
  const supabase = createSupabaseServerClient();
  const user = await currentUser(supabase);
  if (!user?.email) return { ok: false, error: "Please sign in." };
  if (input.source !== "dropbox" && input.source !== "nas") return { ok: false, error: "Unknown source." };
  if (!input.path || typeof input.path !== "string") return { ok: false, error: "Missing path." };

  return getFootageLink({
    source: input.source,
    path: input.path,
    requesterEmail: user.email,
    requesterName: user.name,
    clientFacing: Boolean(input.clientFacing),
  });
}

// Manually advance the index. Leadership only (Billy and Justin). Runs a bounded
// loop so one click makes real progress; click again to continue.
export async function refreshFootageIndex(): Promise<{ ok: boolean; done?: boolean; upserted?: number; note?: string; error?: string }> {
  const supabase = createSupabaseServerClient();
  const viewer = await getViewer(supabase);
  if (!viewer.everyone) return { ok: false, error: "Not allowed." };

  const started = Date.now();
  let upserted = 0;
  let note = "";
  let done = false;
  for (let i = 0; i < 40 && Date.now() - started < 45_000; i++) {
    const r = await reindexBatch();
    upserted += r.upserted;
    note = r.note ?? "";
    if (r.done) {
      done = true;
      break;
    }
  }
  return { ok: true, done, upserted, note };
}
