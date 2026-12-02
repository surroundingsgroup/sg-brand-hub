// A lightweight index of the Monday All Projects board for matching an indexed
// folder to its project item: id, name, and the "Dropbox Path" column
// (text_mm7fcj2p, a lowercased path). Many items have that column empty, so
// name matching is the main route; the path is used when it is filled.
//
// Fails soft: any error returns an empty index and folders just stay unmatched.

import { squashText } from "./match";

const MONDAY_API_URL = "https://api.monday.com/v2";
const COL_DROPBOX_PATH = "text_mm7fcj2p";

export type MondayProjectEntry = {
  id: string;
  name: string;
  nameSquash: string;
  dropboxPath: string | null;
};

export type MondayProjectIndex = {
  byNameSquash: Map<string, MondayProjectEntry>;
  byPath: Map<string, MondayProjectEntry>;
  all: MondayProjectEntry[];
};

const EMPTY: MondayProjectIndex = { byNameSquash: new Map(), byPath: new Map(), all: [] };

type RawItem = { id: string; name: string; column_values?: { id: string; text: string | null }[] };
type ItemsPage = { cursor: string | null; items: RawItem[] };

export async function loadMondayProjectIndex(): Promise<MondayProjectIndex> {
  const token = process.env.MONDAY_API_TOKEN;
  const boardId = process.env.MONDAY_BOARD_ID_ALL_PROJECTS;
  if (!token || !boardId) return EMPTY;

  const entries: MondayProjectEntry[] = [];
  let cursor: string | null = null;
  try {
    for (let page = 0; page < 40; page++) {
      const query: string = cursor
        ? `query($c:String!){ next_items_page(limit:500, cursor:$c){ cursor items{ id name column_values(ids:["${COL_DROPBOX_PATH}"]){ id text } } } }`
        : `query($b:[ID!]){ boards(ids:$b){ items_page(limit:500){ cursor items{ id name column_values(ids:["${COL_DROPBOX_PATH}"]){ id text } } } } }`;
      const variables: Record<string, unknown> = cursor ? { c: cursor } : { b: [String(boardId)] };
      const res = await fetch(MONDAY_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: token, "API-Version": "2024-10" },
        body: JSON.stringify({ query, variables }),
      });
      if (!res.ok) break;
      const body = (await res.json()) as {
        data?: { boards?: { items_page: ItemsPage }[]; next_items_page?: ItemsPage };
        errors?: unknown;
      };
      if (body.errors) break;
      const pageData: ItemsPage | undefined = cursor ? body.data?.next_items_page : body.data?.boards?.[0]?.items_page;
      const items: RawItem[] = pageData?.items ?? [];
      for (const it of items) {
        const path = (it.column_values?.find((c) => c.id === COL_DROPBOX_PATH)?.text ?? "").trim().toLowerCase() || null;
        entries.push({ id: String(it.id), name: it.name, nameSquash: squashText(it.name), dropboxPath: path });
      }
      cursor = pageData?.cursor ?? null;
      if (!cursor) break;
    }
  } catch {
    return EMPTY;
  }

  const byNameSquash = new Map<string, MondayProjectEntry>();
  const byPath = new Map<string, MondayProjectEntry>();
  for (const e of entries) {
    if (e.nameSquash && !byNameSquash.has(e.nameSquash)) byNameSquash.set(e.nameSquash, e);
    if (e.dropboxPath) byPath.set(e.dropboxPath.replace(/\/+$/, ""), e);
  }
  return { byNameSquash, byPath, all: entries };
}

// Match a folder (its project name and full path) to a Monday item. Path wins
// when it is filled; otherwise an exact squashed-name match.
export function matchMondayProject(
  index: MondayProjectIndex,
  projectName: string,
  fullPath: string
): MondayProjectEntry | null {
  const p = fullPath.replace(/\/+$/, "").toLowerCase();
  const byPath = index.byPath.get(p);
  if (byPath) return byPath;
  const squash = squashText(projectName);
  if (squash.length >= 4) {
    const byName = index.byNameSquash.get(squash);
    if (byName) return byName;
  }
  return null;
}
