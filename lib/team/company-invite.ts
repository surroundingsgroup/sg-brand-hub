// Calendar invites for Company updates. The Brief tool sends them (it holds
// the Google service account) from the poster's own calendar; this calls its
// bridge, /api/hub/company-invite, with the shared HUB_BRIEF_API_TOKEN.
//
// The Google event id comes from the team_events id, so an invite can be
// re-sent (updated), checked or cancelled without storing anything else.

import type { SupabaseClient } from "@supabase/supabase-js";
import { etDate, isAllDay } from "@/lib/team/events";

export type InviteEvent = {
  id: string;
  title: string;
  starts_at: string;
  ends_at: string | null;
  location: string | null;
  notes: string | null;
  created_by_email: string | null;
};

export type InviteResult = { ok: true; count: number; updated: boolean } | { ok: false; error: string };
export type InviteStatus = Record<string, { count: number; link: string | null }>;

const HUB_URL = (process.env.NEXT_PUBLIC_APP_URL ?? "https://sg-brand-hub.vercel.app").replace(/\/$/, "");
const TEAM_DOMAIN = /@surroundingsgroup\.com$/i;

async function bridge<T>(body: Record<string, unknown>): Promise<T & { error?: string }> {
  const token = process.env.HUB_BRIEF_API_TOKEN;
  if (!token) return { error: "The Brief tool connection isn't configured (HUB_BRIEF_API_TOKEN)." } as T & { error?: string };
  const base = (process.env.BRIEF_TOOL_URL ?? "https://briefs.surroundingsgroup.com").replace(/\/$/, "");
  try {
    const res = await fetch(`${base}/api/hub/company-invite`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const json = (await res.json().catch(() => ({}))) as T & { error?: string };
    if (!res.ok && !json.error) return { ...json, error: `Brief tool error (${res.status})` };
    return json;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't reach the Brief tool." } as T & { error?: string };
  }
}

/** Whose calendar the invite comes from: the person who posted it. */
export function inviteOrganizer(ev: InviteEvent): string | null {
  const email = (ev.created_by_email ?? "").trim().toLowerCase();
  return TEAM_DOMAIN.test(email) ? email : null;
}

export async function sendTeamInvite(ev: InviteEvent, attendees: string[]): Promise<InviteResult> {
  const organizer = inviteOrganizer(ev);
  if (!organizer) return { ok: false, error: "Invites go out from the poster's surroundingsgroup.com calendar, and this item has none." };
  const allDay = isAllDay(ev);
  const description = [ev.notes?.trim(), `Posted in Surroundings: ${HUB_URL}/my/events`].filter(Boolean).join("\n\n");
  const r = await bridge<{ ok?: boolean; count?: number; updated?: boolean }>({
    action: "send",
    key: ev.id,
    organizer,
    title: ev.title,
    allDay,
    start: allDay ? etDate(ev.starts_at) : ev.starts_at,
    end: allDay ? etDate(ev.ends_at ?? ev.starts_at) : ev.ends_at ?? "",
    location: ev.location ?? "",
    description,
    attendees,
  });
  if (r.error || !r.ok) return { ok: false, error: r.error ?? "The invite didn't go out." };
  return { ok: true, count: r.count ?? attendees.length, updated: !!r.updated };
}

export async function cancelTeamInvite(ev: InviteEvent): Promise<{ ok: boolean; cancelled: boolean; error?: string }> {
  const organizer = inviteOrganizer(ev);
  if (!organizer) return { ok: true, cancelled: false };
  const r = await bridge<{ ok?: boolean; cancelled?: boolean }>({ action: "cancel", key: ev.id, organizer });
  return r.error ? { ok: false, cancelled: false, error: r.error } : { ok: true, cancelled: !!r.cancelled };
}

export async function teamInviteStatus(events: InviteEvent[]): Promise<InviteStatus> {
  const items = events.map((e) => ({ key: e.id, organizer: inviteOrganizer(e) })).filter((i) => i.organizer);
  if (!items.length) return {};
  const r = await bridge<{ invited?: InviteStatus }>({ action: "status", items });
  return r.invited ?? {};
}

/** Everyone on the team (a Surroundings profile with a company address). */
export async function teamInvitees(supabase: SupabaseClient): Promise<{ name: string; email: string }[]> {
  const { data } = await supabase.from("team_profiles").select("name, email");
  return ((data as { name: string | null; email: string | null }[] | null) ?? [])
    .map((p) => ({ name: (p.name ?? "").trim(), email: (p.email ?? "").trim().toLowerCase() }))
    .filter((p) => TEAM_DOMAIN.test(p.email))
    .map((p) => ({ name: p.name || p.email.split("@")[0], email: p.email }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
