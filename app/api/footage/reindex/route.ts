// Nightly Footage Finder reindex. Called by the Vercel cron (see vercel.json)
// with `Authorization: Bearer ${CRON_SECRET}`. Runs batches in a loop within
// the invocation until the pass is done or the time budget is spent; the cursor
// in footage_index_state means a killed run simply resumes next time.
//
// The manual "Refresh index" button does not hit this route; it calls
// reindexBatch() directly through a leadership-gated server action.

import { NextResponse } from "next/server";
import { reindexBatch } from "@/lib/footage/indexer";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/access";
import { FOOTAGE_ROOTS } from "@/lib/footage/roots";
import { nasConfigured, nasListFolders } from "@/lib/footage/nas";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const TIME_BUDGET_MS = 240_000;
const MAX_BATCHES = 300;

export async function GET(req: Request) {
  // Authorized by EITHER the Vercel cron (Bearer CRON_SECRET) OR a signed-in
  // leadership user hitting this URL directly (so a full pass can be forced from
  // the browser when the cron is unavailable).
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") || "";
  const byCron = !!secret && auth === `Bearer ${secret}`;
  let byUser = false;
  if (!byCron) {
    try {
      const viewer = await getViewer(createSupabaseServerClient());
      byUser = !!viewer.everyone;
    } catch {
      byUser = false;
    }
  }
  if (!byCron && !byUser) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  // Read-only diagnostic: `?probe=nas` lists the NAS roots directly so the NAS
  // bot / QuickConnect can be verified without waiting for the crawl to grind
  // through every Dropbox folder first (NAS roots are indexed last).
  if (new URL(req.url).searchParams.get("probe") === "nas") {
    const nasRoots = FOOTAGE_ROOTS.filter((r) => r.source === "nas");
    const results = [] as Array<Record<string, unknown>>;
    for (const r of nasRoots) {
      try {
        const entries = await nasListFolders(r.basePath);
        results.push({
          root: r.root,
          basePath: r.basePath,
          ok: true,
          count: entries.length,
          sample: entries.slice(0, 6).map((e) => e.name),
        });
      } catch (e) {
        results.push({ root: r.root, basePath: r.basePath, ok: false, error: (e as Error).message });
      }
    }
    return NextResponse.json({ ok: true, probe: "nas", nasConfigured: nasConfigured(), results });
  }

  const started = Date.now();
  let batches = 0;
  let upserted = 0;
  let lastNote = "";
  let done = false;

  while (batches < MAX_BATCHES && Date.now() - started < TIME_BUDGET_MS) {
    const r = await reindexBatch();
    batches++;
    upserted += r.upserted;
    lastNote = r.note ?? "";
    if (r.done) {
      done = true;
      break;
    }
  }

  return NextResponse.json({
    ok: true,
    done,
    batches,
    upserted,
    elapsedMs: Date.now() - started,
    note: lastNote,
    message: done ? "Full pass complete." : "Time budget reached; will resume on the next run.",
  });
}
