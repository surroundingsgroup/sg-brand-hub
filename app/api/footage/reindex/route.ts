// Nightly Footage Finder reindex. Called by the Vercel cron (see vercel.json)
// with `Authorization: Bearer ${CRON_SECRET}`. Runs batches in a loop within
// the invocation until the pass is done or the time budget is spent; the cursor
// in footage_index_state means a killed run simply resumes next time.
//
// The manual "Refresh index" button does not hit this route; it calls
// reindexBatch() directly through a leadership-gated server action.

import { NextResponse } from "next/server";
import { reindexBatch } from "@/lib/footage/indexer";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const TIME_BUDGET_MS = 240_000;
const MAX_BATCHES = 300;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return NextResponse.json({ ok: false, error: "CRON_SECRET not set" }, { status: 500 });
  }
  const auth = req.headers.get("authorization") || "";
  if (auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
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
