// Synology DSM File Station client for Footage Finder (read-only, plus share
// links). Reached through QuickConnect at NAS_BASE_URL with a dedicated
// read-only bot account (NAS_BOT_USER / NAS_BOT_PASSWORD).
//
// Not configured until Billy creates the bot and sets the env vars: every entry
// point throws a clear "NAS is not configured" so callers fail soft and the
// build/typecheck/lint never depend on live credentials. The password and
// session id are never logged.
//
// Synology quirks handled here:
//  - All string/path parameters are JSON-quoted, or File Station calls fail in
//    confusing ways.
//  - The relay can be slow or drop; calls retry twice with backoff.
//  - Share-link create is looked-up-before-recreate so a timeout never makes
//    duplicate links.

const AUTH_API = "SYNO.API.Auth";
const LIST_API = "SYNO.FileStation.List";
const SHARE_API = "SYNO.FileStation.Sharing";

export function nasConfigured(): boolean {
  return Boolean(process.env.NAS_BASE_URL && process.env.NAS_BOT_USER && process.env.NAS_BOT_PASSWORD);
}

function baseUrl(): string {
  const u = process.env.NAS_BASE_URL;
  if (!u) throw new Error("NAS is not configured (NAS_BASE_URL missing)");
  return u.replace(/\/+$/, "");
}

type SynoResponse<T> = { success: boolean; data?: T; error?: { code: number } };

async function call<T>(api: string, params: Record<string, string>): Promise<T> {
  const url = new URL(`${baseUrl()}/webapi/entry.cgi`);
  const search = new URLSearchParams({ api, ...params });
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 400 * attempt));
    try {
      const res = await fetch(url.toString(), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: search.toString(),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error(`NAS HTTP ${res.status}`);
      const json = (await res.json()) as SynoResponse<T>;
      if (!json.success) throw new Error(`NAS API ${api} error code ${json.error?.code ?? "unknown"}`);
      return json.data as T;
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`NAS did not respond (${api}): ${(lastErr as Error)?.message ?? "unknown"}`);
}

let cachedSid: { sid: string; at: number } | null = null;

async function login(): Promise<string> {
  if (!nasConfigured()) throw new Error("NAS is not configured");
  // Reuse a session for a few minutes within one run.
  if (cachedSid && Date.now() - cachedSid.at < 5 * 60 * 1000) return cachedSid.sid;
  const data = await call<{ sid: string }>(AUTH_API, {
    version: "3",
    method: "login",
    account: process.env.NAS_BOT_USER as string,
    passwd: process.env.NAS_BOT_PASSWORD as string,
    session: "FileStation",
    format: "sid",
  });
  if (!data?.sid) throw new Error("NAS login returned no session");
  cachedSid = { sid: data.sid, at: Date.now() };
  return data.sid;
}

export type NasEntry = {
  name: string;
  path: string;
  isdir: boolean;
  mtime: number | null; // epoch seconds when present
};

type ListResult = {
  files?: Array<{ name: string; path: string; isdir: boolean; additional?: { time?: { mtime?: number } } }>;
  total?: number;
};

// List the direct children of a folder (folders of interest), paging to cover
// large directories. Returns directories only by default.
export async function nasListFolders(folderPath: string): Promise<NasEntry[]> {
  const sid = await login();
  const out: NasEntry[] = [];
  let offset = 0;
  const limit = 1000;
  // Guard against an unexpectedly huge directory.
  for (let page = 0; page < 20; page++) {
    const data = await call<ListResult>(LIST_API, {
      version: "2",
      method: "list",
      folder_path: JSON.stringify(folderPath), // JSON-quoted, per Synology
      filetype: "dir",
      limit: String(limit),
      offset: String(offset),
      additional: JSON.stringify(["time"]),
      _sid: sid,
    });
    const files = data.files ?? [];
    for (const f of files) {
      if (!f.isdir) continue;
      out.push({ name: f.name, path: f.path, isdir: true, mtime: f.additional?.time?.mtime ?? null });
    }
    offset += files.length;
    if (files.length < limit || (data.total != null && offset >= data.total)) break;
  }
  return out;
}

export type NasShare = { url: string; id: string };

// Existing share links for a path, so a create that timed out is not retried
// into a duplicate.
async function nasListShareForPath(path: string): Promise<NasShare | null> {
  try {
    const sid = await login();
    const data = await call<{ links?: Array<{ id: string; url: string; path: string }> }>(SHARE_API, {
      version: "3",
      method: "list",
      _sid: sid,
    });
    const match = (data.links ?? []).find((l) => l.path === path);
    return match ? { url: match.url, id: match.id } : null;
  } catch {
    return null;
  }
}

// Create a share link for a path. Sets an expiry on every link; optional
// password for client-facing links. Reuses an existing link for the same path.
export async function nasCreateShare(
  path: string,
  opts: { expireDays?: number; password?: string } = {}
): Promise<NasShare> {
  if (!nasConfigured()) throw new Error("NAS is not configured");
  const existing = await nasListShareForPath(path);
  if (existing && !opts.password) return existing;

  const sid = await login();
  const expireDays = opts.expireDays ?? 7;
  const dateExpired = new Date(Date.now() + expireDays * 86400000).toISOString().slice(0, 10);
  const params: Record<string, string> = {
    version: "3",
    method: "create",
    path: JSON.stringify([path]), // JSON array of one path
    date_expired: JSON.stringify(dateExpired),
    _sid: sid,
  };
  if (opts.password) params.password = JSON.stringify(opts.password);

  try {
    const data = await call<{ links?: Array<{ id: string; url: string }> }>(SHARE_API, params);
    const link = data.links?.[0];
    if (!link) throw new Error("NAS share create returned no link");
    return { url: link.url, id: link.id };
  } catch (e) {
    // A timeout may have still created the link; look it up before giving up.
    const recovered = await nasListShareForPath(path);
    if (recovered) return recovered;
    throw e;
  }
}
