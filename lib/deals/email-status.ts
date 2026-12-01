// Deal reply tracker — "did we email the client back, and are we late?"
//
// The Gmail service account lives in the Brief tool (that's where the
// domain-wide delegation + GOOGLE_SERVICE_ACCOUNT_JSON are), so the hub asks
// its bridge (/api/hub/deal-emails, bearer HUB_BRIEF_API_TOKEN) to impersonate
// the deal owner's mailbox and report who owes whom a reply. Read-only; fails
// soft to configured:false when Gmail isn't wired up.

import { fetchUserEmails } from "@/lib/monday/pipeline-board";

export type DealThread = {
  subject: string;
  lastDate: string;
  lastFromClient: boolean;
  lastFrom: string;
  snippet: string;
  awaiting: boolean;
  waitingHours: number | null;
};

export type DealReplyStatus = {
  ok: boolean;
  configured: boolean;
  awaitingReply: boolean;
  waitingSince: string | null;
  waitingHours: number | null;
  lastInbound: string | null;
  lastOutbound: string | null;
  threadCount: number;
  threads: DealThread[];
  error?: string;
};

const EMPTY: DealReplyStatus = {
  ok: false,
  configured: false,
  awaitingReply: false,
  waitingSince: null,
  waitingHours: null,
  lastInbound: null,
  lastOutbound: null,
  threadCount: 0,
  threads: [],
};

function briefBase(): string {
  return (process.env.BRIEF_TOOL_URL ?? "https://briefs.surroundingsgroup.com").replace(/\/$/, "");
}

/** The client name to resolve to an email/domain: the deal's Company, else the
 *  name before a "|", "—" or "-" separator (deals read "Client | Project"). */
export function dealBrandName(company: string, dealName: string): string {
  const c = (company ?? "").trim();
  if (c) return c;
  return (dealName ?? "").split(/[|—]|\s-\s/)[0].trim();
}

type Resolved = { ownerEmails: string[] };

/** Resolve a deal's owner mailboxes (so the drawer can gate on them too). */
export async function resolveOwnerEmails(ownerIds: string[]): Promise<Resolved> {
  const ownerEmails = ownerIds.length ? await fetchUserEmails(ownerIds) : [];
  return { ownerEmails: ownerEmails.filter((e) => /@surroundingsgroup\.com$/i.test(e)) };
}

export async function fetchDealReplyStatus(opts: {
  ownerEmails: string[];
  brandName: string;
  clientEmails?: string[];
  days?: number;
  max?: number;
}): Promise<DealReplyStatus> {
  const token = process.env.HUB_BRIEF_API_TOKEN;
  if (!token) return { ...EMPTY, error: "bridge_not_configured" };
  const owners = opts.ownerEmails.filter((e) => /@surroundingsgroup\.com$/i.test(e));
  if (!owners.length) return { ...EMPTY, configured: true, error: "no_owner_mailbox" };
  try {
    const res = await fetch(`${briefBase()}/api/hub/deal-emails`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ owners, brandName: opts.brandName, clientEmails: opts.clientEmails ?? [], days: opts.days ?? 120, max: opts.max ?? 8 }),
      cache: "no-store",
    });
    if (!res.ok) return { ...EMPTY, configured: true, error: `bridge_${res.status}` };
    return (await res.json()) as DealReplyStatus;
  } catch (e) {
    return { ...EMPTY, configured: true, error: e instanceof Error ? e.message.slice(0, 120) : "bridge_error" };
  }
}
