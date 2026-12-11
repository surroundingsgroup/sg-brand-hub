// Single source of truth for who can use the sales CRM (pipeline, deal drawer,
// contacts, prospects, proposals, the sales page + ask): leadership, the BD /
// sales team, account managers, and anyone in SALES_ALLOW. The check used to be copy-pasted
// in ~10 places; it lives here now so granting access is one line.

import { createSupabaseServerClient } from "@/lib/supabase/server";

// Leadership — full rights, including editing sales goals and the company-wide
// "Ask Surroundings" bar.
export const SALES_LEADERSHIP = ["billy@surroundingsgroup.com", "justin@surroundingsgroup.com"];

// People explicitly granted CRM / sales access who aren't "sales" by department
// or title (e.g. ops helping run a specific deal). Add an email here to grant
// access everywhere the sales gate is used — no profile change needed.
export const SALES_ALLOW = ["arial@surroundingsgroup.com"];

export function isLeadership(email: string | null): boolean {
  return !!email && SALES_LEADERSHIP.includes(email.toLowerCase());
}

// Account managers work their own deals (renewals, upsells, new work for their
// accounts), so they get the full CRM too (Billy, 2026-12-11).
export function isAccountManagerRole(dept?: string | null, title?: string | null): boolean {
  return (dept ?? "").toLowerCase() === "account management" || /account manager/.test((title ?? "").toLowerCase());
}

// Sales check against an already-loaded profile (no DB round-trip). Use this in
// pages that already read team_profiles.
export function isSalesRole(email: string | null, dept?: string | null, title?: string | null): boolean {
  if (!email) return false;
  const e = email.toLowerCase();
  if (SALES_LEADERSHIP.includes(e) || SALES_ALLOW.includes(e)) return true;
  const d = (dept ?? "").toLowerCase();
  const t = (title ?? "").toLowerCase();
  return d === "strategy" || d === "sales" || /business development|sales|account executive/.test(t) || isAccountManagerRole(dept, title);
}

// Async sales check — looks the profile up itself. Use in server actions / API
// routes that don't already have the profile in hand.
export async function isSalesEmail(email: string | null): Promise<boolean> {
  if (!email) return false;
  const e = email.toLowerCase();
  if (SALES_LEADERSHIP.includes(e) || SALES_ALLOW.includes(e)) return true;
  const supabase = createSupabaseServerClient();
  const { data } = await supabase.from("team_profiles").select("department, title").eq("email", e).maybeSingle();
  return isSalesRole(e, data?.department as string | null, data?.title as string | null);
}
