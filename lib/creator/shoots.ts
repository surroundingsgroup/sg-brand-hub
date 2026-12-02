// The signed-in creator's shoots, for the Creator tool's "My shoots" screen.
//
// A creator owns shoot/footage SUB-ITEMS on the monday All Projects board (the
// same sub-items the My Surroundings home shows as "Footage", "Photos",
// "Content Shoot"...). This collects those sub-items for one person, rolls them
// up to their parent projects, and reads each project's client, shoot date,
// brief link, and the Dropbox project-folder path (column text_mm7fcj2p).
//
// Fails soft: any monday/network error returns an empty list with ok:false so
// the screen can show a plain message instead of breaking.

const API = "https://api.monday.com/v2";
const SUBITEMS_BOARD = 7006063086;
const PROJECTS_BOARD = 7006062832;

// Sub-item column ids (mirror lib/monday/my-tasks.ts).
const COL_OWNER = "person";
const COL_STATUS = "status2";
const COL_DUE = "date__1";
const COL_TYPE = "dup__of_auto_schedule";

// Parent (All Projects) column ids (mirror lib/monday/projects.ts).
const COL_CLIENT = "dropdown";
const COL_SHOOT_DATE = "date4";
const COL_BRIEF = "link_1";
const COL_PROJECT_STATUS = "status";
const COL_DROPBOX_PATH = "text_mm7fcj2p"; // lowercase path to the project folder

// Sub-item task types that mean a day on set whose footage gets uploaded.
const SHOOT_TYPE = /footage|photo|shoot|coverage|filming|session|micro content|content/i;

export type CreatorShootTask = {
  id: string;
  name: string;
  type: string | null;
  status: string | null;
  due: string | null; // YYYY-MM-DD
};

export type CreatorShoot = {
  projectId: string;
  projectName: string;
  clientName: string | null;
  shootDate: string | null; // YYYY-MM-DD HH:MM when present
  shootDateIso: string | null;
  dropboxPath: string | null;
  briefUrl: string | null;
  mondayUrl: string;
  projectStatus: string | null;
  tasks: CreatorShootTask[];
};

export type CreatorShoots = { ok: boolean; shoots: CreatorShoot[]; error?: string };

async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const token = process.env.MONDAY_API_TOKEN;
  if (!token) throw new Error("monday_not_configured");
  const res = await fetch(API, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: token, "API-Version": "2024-10" },
    body: JSON.stringify({ query, variables }),
    // My shoots must reflect monday right now: a creator who just shot a project
    // needs to see it immediately. Caching (even 30s) let Vercel's Data Cache
    // serve a stale list across deploys, hiding the newest shoots. Match
    // lib/monday/my-tasks.ts and never cache.
    cache: "no-store",
  });
  const json = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (json.errors?.length) throw new Error(json.errors.map((e) => e.message).join("; "));
  if (!json.data) throw new Error(`Monday returned HTTP ${res.status}`);
  return json.data;
}

function parseLink(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { url?: string };
    const u = parsed.url?.trim();
    return u && /^https?:\/\//i.test(u) ? u : null;
  } catch {
    return null;
  }
}

/** The creator's shoots, soonest first. `mondayPersonId` is their monday user id. */
export async function fetchCreatorShoots(mondayPersonId: string): Promise<CreatorShoots> {
  try {
    // 1. The creator's owned shoot/footage sub-items.
    const subData = await gql<{
      boards: {
        items_page: {
          items: {
            id: string;
            name: string;
            parent_item: { id: string } | null;
            column_values: { id: string; text: string | null }[];
          }[];
        };
      }[];
    }>(
      `query($p:ItemsQuery){ boards(ids:[${SUBITEMS_BOARD}]){ items_page(limit:500, query_params:$p){ items{ id name parent_item{ id } column_values(ids:["${COL_STATUS}","${COL_DUE}","${COL_TYPE}"]){ id text } } } } }`,
      // A busy creator owns hundreds of sub-items, so the default page cut off
      // the newest projects. Restrict to dated tasks and order by date
      // descending, so the most recent shoots come back first and fit the page.
      {
        p: {
          rules: [
            { column_id: COL_OWNER, compare_value: [`person-${mondayPersonId}`], operator: "any_of" },
            { column_id: COL_DUE, compare_value: [], operator: "is_not_empty" },
          ],
          order_by: [{ column_id: COL_DUE, direction: "desc" }],
        },
      }
    );

    const subs = subData.boards?.[0]?.items_page?.items ?? [];
    const byProject = new Map<string, CreatorShootTask[]>();
    for (const s of subs) {
      const val = (id: string) => (s.column_values.find((c) => c.id === id)?.text ?? "").trim() || null;
      const type = val(COL_TYPE);
      if (!SHOOT_TYPE.test(type ?? "")) continue;
      const pid = s.parent_item?.id;
      if (!pid) continue;
      const task: CreatorShootTask = {
        id: String(s.id),
        name: s.name,
        type,
        status: val(COL_STATUS),
        due: val(COL_DUE)?.slice(0, 10) ?? null,
      };
      const list = byProject.get(pid) ?? [];
      list.push(task);
      byProject.set(pid, list);
    }

    const projectIds = Array.from(byProject.keys());
    if (projectIds.length === 0) return { ok: true, shoots: [] };

    // 2. Those projects' details. monday's items(ids:) defaults to limit 25 and
    // caps at 100 per page, so a creator with shoot tasks across more than 25
    // projects would silently lose the newest ones (the project they just shot).
    // Fetch in batches of 100 with an explicit limit and concatenate.
    type ProjItem = { id: string; name: string; column_values: { id: string; text: string | null; value: string | null }[] };
    const projItems: ProjItem[] = [];
    for (let i = 0; i < projectIds.length; i += 100) {
      const chunk = projectIds.slice(i, i + 100);
      const projData = await gql<{ items: ProjItem[] }>(
        `query($ids:[ID!]){ items(ids:$ids, limit:100){ id name column_values(ids:["${COL_CLIENT}","${COL_SHOOT_DATE}","${COL_BRIEF}","${COL_PROJECT_STATUS}","${COL_DROPBOX_PATH}"]){ id text value } } }`,
        { ids: chunk }
      );
      projItems.push(...(projData.items ?? []));
    }

    const shoots: CreatorShoot[] = projItems.map((it) => {
      const col = (id: string) => it.column_values.find((c) => c.id === id) ?? null;
      const shootText = col(COL_SHOOT_DATE)?.text ?? null;
      return {
        projectId: String(it.id),
        projectName: it.name,
        clientName: col(COL_CLIENT)?.text?.trim() || null,
        shootDate: shootText,
        shootDateIso: shootText ? shootText.replace(" ", "T") : null,
        dropboxPath: col(COL_DROPBOX_PATH)?.text?.trim() || null,
        briefUrl: parseLink(col(COL_BRIEF)?.value),
        mondayUrl: `https://nauticalnetwork.monday.com/boards/${PROJECTS_BOARD}/pulses/${it.id}`,
        projectStatus: col(COL_PROJECT_STATUS)?.text?.trim() || null,
        tasks: byProject.get(String(it.id)) ?? [],
      };
    });

    // Most recent shoot first (the one you just shot is at the top); undated
    // shoots fall to the end.
    shoots.sort((a, b) => {
      if (a.shootDateIso && b.shootDateIso) return b.shootDateIso.localeCompare(a.shootDateIso);
      if (a.shootDateIso) return -1;
      if (b.shootDateIso) return 1;
      return a.projectName.localeCompare(b.projectName);
    });

    return { ok: true, shoots };
  } catch (e) {
    return { ok: false, shoots: [], error: (e as Error).message.slice(0, 200) };
  }
}

/** One project's header details, for the Drop footage screen. */
export async function fetchCreatorProject(projectId: string): Promise<CreatorShoot | null> {
  try {
    const projData = await gql<{
      items: { id: string; name: string; column_values: { id: string; text: string | null; value: string | null }[] }[];
    }>(
      `query($ids:[ID!]){ items(ids:$ids){ id name column_values(ids:["${COL_CLIENT}","${COL_SHOOT_DATE}","${COL_BRIEF}","${COL_PROJECT_STATUS}","${COL_DROPBOX_PATH}"]){ id text value } } }`,
      { ids: [projectId] }
    );
    const it = projData.items?.[0];
    if (!it) return null;
    const col = (id: string) => it.column_values.find((c) => c.id === id) ?? null;
    const shootText = col(COL_SHOOT_DATE)?.text ?? null;
    return {
      projectId: String(it.id),
      projectName: it.name,
      clientName: col(COL_CLIENT)?.text?.trim() || null,
      shootDate: shootText,
      shootDateIso: shootText ? shootText.replace(" ", "T") : null,
      dropboxPath: col(COL_DROPBOX_PATH)?.text?.trim() || null,
      briefUrl: parseLink(col(COL_BRIEF)?.value),
      mondayUrl: `https://nauticalnetwork.monday.com/boards/${PROJECTS_BOARD}/pulses/${it.id}`,
      projectStatus: col(COL_PROJECT_STATUS)?.text?.trim() || null,
      tasks: [],
    };
  } catch {
    return null;
  }
}
