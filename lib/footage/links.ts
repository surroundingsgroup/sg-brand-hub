// Share links for Footage Finder. Links are made only when someone asks for
// one, reused when the same person asks for the same path again before expiry,
// and every request is logged in footage_links.
//
// Dropbox: a Dropbox shared link to the folder (team members open it directly).
// NAS: a File Station share link, 7-day expiry by default, with an optional
// password for a client-facing link (the password is shown once).

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getRootedClient } from "@/lib/dropbox/client";
import { nasConfigured, nasCreateShare } from "./nas";
import type { FootageSource } from "./types";

export type FootageLinkRequest = {
  source: FootageSource;
  path: string;
  requesterEmail: string;
  requesterName?: string | null;
  clientFacing?: boolean; // NAS only: add a password, shown once
};

export type FootageLinkResult =
  | { ok: true; url: string; password?: string; reused: boolean; expiresAt: string | null }
  | { ok: false; error: string };

function randomPassword(): string {
  // Readable one-time password: no ambiguous characters.
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let out = "";
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(10));
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}

async function reuseLink(req: FootageLinkRequest): Promise<{ url: string; expiresAt: string | null } | null> {
  // Client-facing links carry a one-time password that cannot be re-shown, so
  // they are never reused.
  if (req.clientFacing) return null;
  const db = createSupabaseAdminClient();
  const nowIso = new Date().toISOString();
  const { data } = await db
    .from("footage_links")
    .select("url, expires_at")
    .eq("path", req.path)
    .eq("requester_email", req.requesterEmail.toLowerCase())
    .eq("client_facing", false)
    .or(`expires_at.is.null,expires_at.gt.${nowIso}`)
    .order("created_at", { ascending: false })
    .limit(1);
  const row = (data as { url: string; expires_at: string | null }[] | null)?.[0];
  return row ? { url: row.url, expiresAt: row.expires_at } : null;
}

async function logLink(req: FootageLinkRequest, url: string, expiresAt: string | null): Promise<void> {
  const db = createSupabaseAdminClient();
  await db.from("footage_links").insert({
    source: req.source,
    path: req.path,
    url,
    requester_email: req.requesterEmail.toLowerCase(),
    requester_name: req.requesterName ?? null,
    client_facing: Boolean(req.clientFacing),
    expires_at: expiresAt,
  });
}

async function createDropboxLink(path: string): Promise<string> {
  const dbx = await getRootedClient();
  try {
    const res = await dbx.sharingCreateSharedLinkWithSettings({ path });
    return res.result.url;
  } catch {
    const existing = await dbx.sharingListSharedLinks({ path, direct_only: true });
    const link = existing.result.links[0];
    if (!link) throw new Error("Could not create or find a Dropbox link for that folder.");
    return link.url;
  }
}

export async function getFootageLink(req: FootageLinkRequest): Promise<FootageLinkResult> {
  try {
    const reused = await reuseLink(req);
    if (reused) return { ok: true, url: reused.url, reused: true, expiresAt: reused.expiresAt };

    if (req.source === "dropbox") {
      const url = await createDropboxLink(req.path);
      await logLink(req, url, null);
      return { ok: true, url, reused: false, expiresAt: null };
    }

    // NAS
    if (!nasConfigured()) return { ok: false, error: "The NAS is not connected yet. Ask Billy to finish the NAS setup." };
    const password = req.clientFacing ? randomPassword() : undefined;
    const expireDays = 7;
    const share = await nasCreateShare(req.path, { expireDays, password });
    const expiresAt = new Date(Date.now() + expireDays * 86400000).toISOString();
    await logLink(req, share.url, expiresAt);
    return { ok: true, url: share.url, password, reused: false, expiresAt };
  } catch (e) {
    return { ok: false, error: (e as Error).message || "Could not create a link." };
  }
}
