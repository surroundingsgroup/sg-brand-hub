// Proposal nudges. Called by the Vercel schedule (see vercel.json) with
// `Authorization: Bearer ${CRON_SECRET}`. Emails the rep(s) on proposals that
// have gone quiet:
//   • accepted 24h+ ago but not countersigned  → "countersign needed"
//   • opened (viewed) 2 days+ ago, still unsigned → "follow up"
// Each proposal is nudged once (a marker column is stamped after the email), so
// re-runs don't re-send. Best-effort per proposal; one failure never blocks the
// rest.

import { NextResponse } from "next/server";
import { findProposalsToNudge, markCountersignNudged, markFollowUpNudged } from "@/lib/proposals/store";
import { notifyCountersignReminder, notifyProposalStalled } from "@/lib/proposals/notify";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { getViewer } from "@/lib/access";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export async function GET(req: Request) {
  // Authorized by EITHER the Vercel schedule (Bearer CRON_SECRET) OR a signed-in
  // team member hitting this URL directly (to force a pass from the browser).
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

  let countersignSent = 0;
  let staleSent = 0;
  try {
    const { countersign, stale } = await findProposalsToNudge();

    for (const p of countersign) {
      try {
        await notifyCountersignReminder(p, APP_URL);
      } catch (e) {
        console.error(`[proposal-nudges] countersign reminder failed for ${p.id}: ${(e as Error).message}`);
      }
      // Stamp the marker even if the email no-ops/fails, so a misconfigured
      // mailer can't turn this into a daily repeat for the same proposal.
      await markCountersignNudged(p.id).catch(() => {});
      countersignSent++;
    }

    for (const p of stale) {
      try {
        await notifyProposalStalled(p, APP_URL);
      } catch (e) {
        console.error(`[proposal-nudges] stalled follow-up failed for ${p.id}: ${(e as Error).message}`);
      }
      await markFollowUpNudged(p.id).catch(() => {});
      staleSent++;
    }
  } catch (e) {
    return NextResponse.json({ ok: false, error: (e as Error).message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, countersignSent, staleSent });
}
