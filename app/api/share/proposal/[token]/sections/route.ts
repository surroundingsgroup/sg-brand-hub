// Section-dwell beacon for the client proposal page. The page flushes
// accumulated per-section seconds here (via sendBeacon / keepalive fetch). The
// token is the auth; writes go through the admin client in the store. Always
// returns 204 so it never surfaces errors to the reader or probes for slugs.

import { NextResponse } from "next/server";
import { recordSectionViews } from "@/lib/proposals/store";

type Entry = { sectionId?: unknown; title?: unknown; seconds?: unknown };

export async function POST(request: Request, { params }: { params: { token: string } }) {
  try {
    const body = (await request.json().catch(() => null)) as { entries?: Entry[] } | null;
    const raw = Array.isArray(body?.entries) ? body!.entries!.slice(0, 50) : [];
    const entries = raw
      .map((e) => ({
        sectionId: typeof e.sectionId === "string" ? e.sectionId.slice(0, 100) : "",
        title: typeof e.title === "string" ? e.title.slice(0, 300) : null,
        seconds: Math.max(0, Math.min(86_400, Number(e.seconds) || 0)),
      }))
      .filter((e) => e.sectionId && e.seconds > 0);
    if (entries.length) await recordSectionViews(params.token, entries);
  } catch {
    // best-effort; never surface to the reader
  }
  return new NextResponse(null, { status: 204 });
}
