// The Footage Finder indexer: walks the configured roots down to project-folder
// level and upserts footage_projects rows. Resumable and chunked, because a
// full NAS pass is a thousand-plus folder listings that will not fit in one
// function run: a cursor in footage_index_state records which root and client
// it reached, each invocation processes a batch of clients, and the cron (or a
// self-chained call) keeps firing until the pass is done.
//
// Indexes folder NAMES only, down to the project level. It does not walk into
// projects and does not compute sizes (slow on the NAS: one 205 GB project took
// over 20 seconds just to count). Does not touch /Client Archive Pre 2024/.

import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { getRootedClient } from "@/lib/dropbox/client";
import { nasConfigured, nasListFolders, type NasEntry } from "./nas";
import { FOOTAGE_ROOTS } from "./roots";
import type { FootageRoot } from "./types";
import { parseCreatedOn, parseYear, buildSearchText } from "./parse";
import { loadMondayProjectIndex, matchMondayProject, type MondayProjectIndex } from "./monday-index";

const CLIENTS_PER_BATCH = 8; // clients processed per invocation
const STALE_AFTER_DAYS = 3;
// A frequent cron (every few minutes) drives one pass to completion via the
// persistent cursor, then should idle instead of re-crawling 24/7. A new pass
// only starts once the last completed one is this old.
const MIN_HOURS_BETWEEN_PASSES = 8;

type Child = { name: string; path: string; mtime: number | null };

// List the immediate sub-folders of a path for a given source.
async function listChildren(root: FootageRoot, path: string): Promise<Child[]> {
  if (root.source === "nas") {
    const entries: NasEntry[] = await nasListFolders(path);
    return entries.map((e) => ({ name: e.name, path: e.path, mtime: e.mtime }));
  }
  // Dropbox
  const dbx = await getRootedClient();
  const out: Child[] = [];
  let res = await dbx.filesListFolder({ path });
  const take = (entries: typeof res.result.entries) => {
    for (const e of entries) {
      if (e[".tag"] === "folder") out.push({ name: e.name, path: e.path_display ?? `${path}/${e.name}`, mtime: null });
    }
  };
  take(res.result.entries);
  while (res.result.has_more) {
    res = await dbx.filesListFolderContinue({ cursor: res.result.cursor });
    take(res.result.entries);
  }
  return out;
}

type Row = {
  source: string;
  root: string;
  status: string;
  client: string;
  year: number | null;
  project: string;
  path: string;
  created_on: string | null;
  modified_at: string | null;
  monday_item_id: string | null;
  monday_project_name: string | null;
  search_text: string;
  search_squash: string;
  last_seen_at: string;
  stale: boolean;
};

function buildRow(root: FootageRoot, client: string, year: number | null, proj: Child, monday: MondayProjectIndex): Row {
  const match = matchMondayProject(monday, proj.name, proj.path);
  const { search_text, search_squash } = buildSearchText({
    client,
    project: proj.name,
    mondayName: match?.name ?? null,
  });
  return {
    source: root.source,
    root: root.root,
    status: root.status,
    client,
    year,
    project: proj.name,
    path: proj.path,
    created_on: parseCreatedOn(proj.name),
    modified_at: proj.mtime ? new Date(proj.mtime * 1000).toISOString() : null,
    monday_item_id: match?.id ?? null,
    monday_project_name: match?.name ?? null,
    search_text,
    search_squash,
    last_seen_at: new Date().toISOString(),
    stale: false,
  };
}

export type ReindexResult = {
  done: boolean;
  rootIndex: number;
  clientIndex: number;
  processedClients: number;
  upserted: number;
  note?: string;
};

// Run one batch of indexing work and advance the cursor. Returns done:true when
// a full pass just completed (stale sweep run, cursor reset).
export async function reindexBatch(): Promise<ReindexResult> {
  const db = createSupabaseAdminClient();

  const { data: stateRow } = await db.from("footage_index_state").select("*").eq("id", true).single();
  let rootIndex: number = stateRow?.root_index ?? 0;
  let clientIndex: number = stateRow?.client_index ?? 0;
  const firstTouch = !stateRow?.pass_started_at || (rootIndex === 0 && clientIndex === 0);

  // Idle between full passes: at a fresh start, skip if the last pass completed
  // recently. (A pass already in flight — cursor past the start — always
  // continues.) Keeps a frequent cron cheap once the index is current.
  if (rootIndex === 0 && clientIndex === 0 && stateRow?.last_full_complete_at) {
    const sinceMs = Date.now() - new Date(stateRow.last_full_complete_at).getTime();
    if (sinceMs < MIN_HOURS_BETWEEN_PASSES * 3600_000) {
      return {
        done: true,
        rootIndex: 0,
        clientIndex: 0,
        processedClients: 0,
        upserted: 0,
        note: `idle: last full pass ${Math.round(sinceMs / 3600_000)}h ago`,
      };
    }
  }

  if (firstTouch) {
    await db.from("footage_index_state").update({ pass_started_at: new Date().toISOString(), rows_seen_this_pass: 0 }).eq("id", true);
  }

  // Pass complete: sweep stale, stamp completion, reset.
  if (rootIndex >= FOOTAGE_ROOTS.length) {
    const cutoff = new Date(Date.now() - STALE_AFTER_DAYS * 86400000).toISOString();
    await db.from("footage_projects").update({ stale: true }).lt("last_seen_at", cutoff).eq("stale", false);
    await db
      .from("footage_index_state")
      .update({ root_index: 0, client_index: 0, last_full_complete_at: new Date().toISOString(), last_batch_at: new Date().toISOString() })
      .eq("id", true);
    return { done: true, rootIndex: 0, clientIndex: 0, processedClients: 0, upserted: 0, note: "pass complete; stale swept" };
  }

  const root = FOOTAGE_ROOTS[rootIndex];

  // Skip a NAS root when the NAS is not configured yet (Dropbox-only indexing).
  if (root.source === "nas" && !nasConfigured()) {
    await db.from("footage_index_state").update({ root_index: rootIndex + 1, client_index: 0, last_batch_at: new Date().toISOString() }).eq("id", true);
    return { done: false, rootIndex: rootIndex + 1, clientIndex: 0, processedClients: 0, upserted: 0, note: `skipped NAS root ${root.root} (not configured)` };
  }

  const monday = await loadMondayProjectIndex();

  let clients: Child[];
  try {
    clients = await listChildren(root, root.basePath);
  } catch (e) {
    // This root could not be listed now; move past it so the pass still finishes.
    await db.from("footage_index_state").update({ root_index: rootIndex + 1, client_index: 0, last_batch_at: new Date().toISOString() }).eq("id", true);
    return { done: false, rootIndex: rootIndex + 1, clientIndex: 0, processedClients: 0, upserted: 0, note: `could not list ${root.root}: ${(e as Error).message}` };
  }
  clients.sort((a, b) => a.name.localeCompare(b.name));

  const slice = clients.slice(clientIndex, clientIndex + CLIENTS_PER_BATCH);
  const rows: Row[] = [];

  for (const client of slice) {
    let levelTwo: Child[];
    try {
      levelTwo = await listChildren(root, client.path);
    } catch {
      continue; // skip a client we cannot list; it will be retried next pass
    }
    for (const lvl2 of levelTwo) {
      const year = parseYear(lvl2.name);
      let projects: Child[];
      try {
        projects = await listChildren(root, lvl2.path);
      } catch {
        continue;
      }
      for (const proj of projects) {
        rows.push(buildRow(root, client.name, year, proj, monday));
      }
    }
  }

  if (rows.length) {
    // Upsert in chunks on (source, path).
    for (let i = 0; i < rows.length; i += 500) {
      await db.from("footage_projects").upsert(rows.slice(i, i + 500), { onConflict: "source,path" });
    }
  }

  const nextClientIndex = clientIndex + slice.length;
  const rootDone = nextClientIndex >= clients.length;
  await db
    .from("footage_index_state")
    .update({
      root_index: rootDone ? rootIndex + 1 : rootIndex,
      client_index: rootDone ? 0 : nextClientIndex,
      last_batch_at: new Date().toISOString(),
      rows_seen_this_pass: (stateRow?.rows_seen_this_pass ?? 0) + rows.length,
    })
    .eq("id", true);

  return {
    done: false,
    rootIndex: rootDone ? rootIndex + 1 : rootIndex,
    clientIndex: rootDone ? 0 : nextClientIndex,
    processedClients: slice.length,
    upserted: rows.length,
    note: `${root.root}: clients ${clientIndex}-${nextClientIndex} of ${clients.length}`,
  };
}
