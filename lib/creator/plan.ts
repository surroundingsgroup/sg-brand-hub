// Pure plan + sort logic for the Creator footage-upload tool.
//
// This module has NO browser, Node, or Dropbox imports. It takes plain data
// (the scanned files plus the creator's picks) and returns where each file
// should land in the project's Dropbox folder, what gets skipped, and the
// per-folder summary shown before upload. Keeping it pure means the same logic
// can drive the browser upload today and a Mac helper app later (handoff
// section 3), and it can be unit-tested with no I/O.
//
// Sorting comes from metadata (camera, drone vs card structure, audio, photo).
// The On-Camera / B-Roll Selects / NG split is NOT read from a camera flag:
// verified 2026-12-01 that A7 III / A7S III / FX3 do not write OK/NG/Keep to
// the card. That split comes from the creator's pick in the hub instead. When
// nothing is picked, everything files as Unflagged and still uploads (the
// handoff's documented fallback).

// ----------------------------------------------------------------------------
// Camera labels
// ----------------------------------------------------------------------------

// Map a camera's model string to the folder label the team already uses
// (e.g. "A7S III (GS)"). Add bodies here as the fleet grows.
const CAMERA_LABELS: Record<string, string> = {
  "ILCE-7M3": "A7 III",
  "ILCE-7M4": "A7 IV",
  "ILCE-7SM3": "A7S III",
  "ILCE-7RM4": "A7R IV",
  "ILCE-7RM5": "A7R V",
  "ILCE-1": "A1",
  "ILCE-9M3": "A9 III",
  "ILME-FX3": "FX3",
  "ILME-FX30": "FX30",
  "ILME-FX6": "FX6",
};

/** The short folder label for a camera model, or a cleaned fallback. */
export function cameraLabel(model: string | null | undefined): string {
  const m = (model ?? "").trim();
  if (!m) return "Camera";
  if (CAMERA_LABELS[m]) return CAMERA_LABELS[m];
  if (CAMERA_LABELS[m.toUpperCase()]) return CAMERA_LABELS[m.toUpperCase()];
  // Fallback: strip the maker prefix and tidy, so an unknown body still gets a
  // readable folder rather than a raw model code.
  return m.replace(/^(SONY|ILCE-|ILME-)/i, "").replace(/[\\/:*?"<>|]+/g, "").trim() || "Camera";
}

/** Initials from a display name: "Billy Pavlock" -> "BP". */
export function initialsFromName(name: string | null | undefined): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

// ----------------------------------------------------------------------------
// Capture dates (for the "which shoot" filter)
// ----------------------------------------------------------------------------

/** Local calendar-day key (YYYY-MM-DD) for a capture timestamp in ms. */
export function captureDateKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Short human label (e.g. "Tue, Dec 2") for a capture timestamp in ms. */
export function captureDateLabel(ms: number): string {
  return new Date(ms).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

// ----------------------------------------------------------------------------
// Types
// ----------------------------------------------------------------------------

export type SourceKind = "video" | "photo" | "audio" | "thumbnail" | "other";

// The creator's pick for a file. Video: on-camera / b-roll / ng. Photo:
// select / skip. Absent or "none" means unflagged (still uploaded, except
// photos never carry ng and videos never carry select).
export type FilePick = "on-camera" | "b-roll" | "talking-head" | "ng" | "select" | "skip" | "none";

// One source file, as the browser scanner describes it. relativePath is the
// path within the chosen card folder, forward-slashed.
export type ScannedFile = {
  relativePath: string;
  name: string;
  sizeBytes: number;
  kind: SourceKind;
  isDrone?: boolean;
  camera?: string | null; // model, e.g. "ILCE-7SM3"
  fps?: string | null;
  resolution?: string | null;
  gamma?: string | null;
  // For a video: its Sony sidecar XML, carried to the same destination folder.
  sidecarRelativePath?: string | null;
  sidecarBytes?: number | null;
  // For a video: its camera thumbnail (M4ROOT/THMBNL), used only to preview the
  // clip in the selection grid. Ignored by the planner.
  thumbnailRelativePath?: string | null;
  // For a drone clip: its DJI low-res proxy (.LRF next to the .MP4). Used only
  // to draw a poster thumbnail (the 4K originals are 10-bit and do not decode in
  // the browser). Never uploaded.
  proxyRelativePath?: string | null;
  // Capture time (ms), from the DJI filename stamp when present, else the file's
  // modified time. Used to group HDR bracket bursts and to filter by shoot date.
  capturedAtMs?: number | null;
  pick?: FilePick | null;
  // A video clip the creator starred as a keeper: also copied into the flat
  // Video Selects folder, the way a selected photo copies into Photo Selects.
  starred?: boolean | null;
  // For a ground camera clip: the folder under RAW/Video it files into - one of
  // the defaults ("On-Camera", "B-Roll", "General"), "NG" to skip, or a custom
  // folder the creator added for this shoot ("Flybridge", "Cam A", ...). Unset
  // means "General".
  destination?: string | null;
};

export type PlanCategory =
  | "On-Camera"
  | "B-Roll Selects"
  | "Talking Head"
  | "Unflagged"
  | "Drone"
  | "Audio"
  | "Photos"
  | "Photo Selects"
  | "Sidecar"
  | "NG"
  | "Skipped"
  | "Thumbnail"
  | "Unrecognized";

export type PlanItem = {
  relativePath: string;
  name: string;
  bytes: number;
  kind: SourceKind;
  category: PlanCategory;
  // Destination folder(s) relative to the project root (e.g.
  // "RAW/A7S III (BP)/On-Camera"). Empty when the file is not uploaded.
  destFolders: string[];
  upload: boolean;
  skipReason?: string;
  flag?: string | null;
  camera?: string | null;
  fps?: string | null;
  gamma?: string | null;
  hdrGroup?: string | null;
};

export type FolderSummary = { path: string; fileCount: number; bytes: number };
export type SkippedItem = { relativePath: string; reason: string; bytes: number };

export type UploadPlan = {
  items: PlanItem[];
  folders: FolderSummary[];
  skipped: SkippedItem[];
  unrecognized: SkippedItem[];
  totals: {
    uploadFiles: number;
    uploadBytes: number;
    skippedFiles: number;
    thumbnailsIgnored: number;
  };
};

export type PlanOptions = { initials: string };

// ----------------------------------------------------------------------------
// Folder helpers
// ----------------------------------------------------------------------------

const RAW = "RAW";

function suffix(initials: string): string {
  return initials ? ` (${initials})` : "";
}
// Sanitize a creator-typed folder name into one safe Dropbox folder (no path
// separators or illegal characters, collapsed whitespace).
export function cleanFolderName(name: string | null | undefined): string {
  return (name ?? "").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
}
// Ground camera video is sorted flat under RAW/Video by shot type (On-Camera,
// B-Roll, or General for untagged) - no per-camera folder. Creators add their
// own section / camera-angle folders on top of these (Pass 2).
function videoFolder(sub: string): string {
  return `${RAW}/Video/${sub}`;
}
// Drone video has its own folder under RAW/Video.
function droneVideoFolder(initials: string): string {
  return `${RAW}/Video/Drone${suffix(initials)}`;
}
// Favorites: the starred keepers, one folder under RAW/Video.
function videoFavoritesFolder(initials: string): string {
  return `${RAW}/Video/Favorites${suffix(initials)}`;
}
// Raw photos split by source so the editor knows what came from where.
function cameraPhotosFolder(initials: string): string {
  return `${RAW}/Photos/Camera${suffix(initials)}`;
}
function dronePhotosFolder(initials: string): string {
  return `${RAW}/Photos/Drone${suffix(initials)}`;
}
// Photo selects live inside RAW (matching the project folder template).
function photoSelectsFolder(initials: string): string {
  return `${RAW}/Photo Selects${suffix(initials)}`;
}
const AUDIO_FOLDER = `${RAW}/Audio`;

// ----------------------------------------------------------------------------
// HDR bracket detection
// ----------------------------------------------------------------------------

// Group RAW photos shot in rapid bursts (3 to 5 frames within ~2s) as HDR
// bracket sets, so they stay adjacent and are noted in the manifest. We key off
// capture time only; exposure stepping is not re-derived here. Needs capturedAtMs.
const BRACKET_WINDOW_MS = 2200;
const BRACKET_MIN = 3;
const BRACKET_MAX = 5;

function assignHdrGroups(photos: ScannedFile[], prefix = "hdr"): Map<string, string> {
  const groups = new Map<string, string>(); // relativePath -> group id
  const timed = photos
    .filter((p) => typeof p.capturedAtMs === "number")
    .sort((a, b) => (a.capturedAtMs as number) - (b.capturedAtMs as number));
  let i = 0;
  let groupSeq = 0;
  while (i < timed.length) {
    let j = i + 1;
    while (
      j < timed.length &&
      (timed[j].capturedAtMs as number) - (timed[j - 1].capturedAtMs as number) <= BRACKET_WINDOW_MS
    ) {
      j++;
    }
    const run = j - i;
    if (run >= BRACKET_MIN && run <= BRACKET_MAX) {
      groupSeq++;
      const id = `${prefix}-${String(groupSeq).padStart(3, "0")}`;
      for (let k = i; k < j; k++) groups.set(timed[k].relativePath, id);
    }
    i = j;
  }
  return groups;
}

/**
 * HDR bracket groups for the photos in a scanned file list, as a map from each
 * photo's relativePath to its bracket-set id. Photos not in a bracket set are
 * absent from the map. Exposed so the selection grid can show one tile per
 * stack; the planner uses the same grouping internally.
 */
export function photoHdrGroups(files: ScannedFile[]): Map<string, string> {
  // Group camera and drone photos in separate passes: a bracket set comes from
  // one device, and separate passes keep their ids from colliding.
  const groups = new Map<string, string>();
  for (const [k, v] of assignHdrGroups(files.filter((f) => f.kind === "photo" && !f.isDrone), "cam")) groups.set(k, v);
  for (const [k, v] of assignHdrGroups(files.filter((f) => f.kind === "photo" && f.isDrone), "drn")) groups.set(k, v);
  return groups;
}

// ----------------------------------------------------------------------------
// Build the plan
// ----------------------------------------------------------------------------

export function buildPlan(files: ScannedFile[], opts: PlanOptions): UploadPlan {
  const { initials } = opts;
  const items: PlanItem[] = [];

  const hdr = photoHdrGroups(files);

  for (const f of files) {
    const pick = f.pick ?? "none";
    const base = {
      relativePath: f.relativePath,
      name: f.name,
      bytes: f.sizeBytes,
      kind: f.kind,
      camera: f.camera ?? null,
      fps: f.fps ?? null,
      gamma: f.gamma ?? null,
    };

    if (f.kind === "thumbnail") {
      items.push({ ...base, category: "Thumbnail", destFolders: [], upload: false, skipReason: "Camera thumbnail (not uploaded)" });
      continue;
    }

    if (f.kind === "audio") {
      items.push({ ...base, category: "Audio", destFolders: [AUDIO_FOLDER], upload: true, flag: null });
      continue;
    }

    // Drone VIDEO files into RAW/Video/Drone. Drone PHOTOS are not caught here;
    // they fall through to the photo block and go through the select flow.
    if (f.isDrone && f.kind === "video") {
      if (pick === "ng") {
        items.push({ ...base, category: "NG", destFolders: [], upload: false, skipReason: "Marked NG", flag: "ng" });
      } else {
        const dest = [droneVideoFolder(initials)];
        if (f.starred) dest.push(videoFavoritesFolder(initials)); // starred keeper -> Favorites too
        items.push({ ...base, category: "Drone", destFolders: dest, upload: true, flag: null });
      }
      continue;
    }

    if (f.kind === "video") {
      let category: PlanCategory;
      let dest: string[];
      let flag: string | null;
      let upload = true;
      let skipReason: string | undefined;
      // The clip files into the folder the creator chose under RAW/Video: a
      // default (On-Camera / B-Roll / General), "NG" to skip, or a custom folder
      // (a section or camera angle) they added for this shoot.
      const dstName = cleanFolderName(f.destination) || "General";
      if (dstName === "NG") {
        category = "NG";
        dest = [];
        flag = "ng";
        upload = false;
        skipReason = "Marked NG";
      } else {
        category = dstName === "On-Camera" ? "On-Camera" : dstName === "B-Roll" ? "B-Roll Selects" : "Unflagged";
        dest = [videoFolder(dstName)];
        flag = dstName;
      }
      // A starred keeper also copies into the Favorites folder.
      if (upload && f.starred) dest = [...dest, videoFavoritesFolder(initials)];
      items.push({ ...base, category, destFolders: dest, upload, flag, skipReason });

      // Carry the Sony sidecar XML to the same folder as the clip (unless NG).
      if (f.sidecarRelativePath) {
        if (upload) {
          items.push({
            relativePath: f.sidecarRelativePath,
            name: f.sidecarRelativePath.split("/").pop() ?? f.sidecarRelativePath,
            bytes: f.sidecarBytes ?? 0,
            kind: "other",
            category: "Sidecar",
            destFolders: dest,
            upload: true,
            flag: null,
          });
        }
        // If the clip is NG we drop its sidecar silently (metadata of a take
        // that is not being uploaded); it is not listed as a skipped select.
      }
      continue;
    }

    if (f.kind === "photo") {
      const group = hdr.get(f.relativePath) ?? null;
      // Unflagged "extra" photos file by source (camera vs drone) under Photos.
      // A select does NOT also copy here: selects live only in the flat Photo
      // Selects folder, so Photos and Photo Selects are a clean split (green =
      // select, unflagged = extra raw, skip = not uploaded).
      const photosDest = f.isDrone ? dronePhotosFolder(initials) : cameraPhotosFolder(initials);
      if (pick === "skip") {
        items.push({ ...base, category: "Skipped", destFolders: [], upload: false, skipReason: "Marked skip", flag: "skip", hdrGroup: group });
      } else if (pick === "select") {
        items.push({
          ...base,
          category: "Photo Selects",
          destFolders: [photoSelectsFolder(initials)],
          upload: true,
          flag: "select",
          hdrGroup: group,
        });
      } else {
        items.push({ ...base, category: "Photos", destFolders: [photosDest], upload: true, flag: null, hdrGroup: group });
      }
      continue;
    }

    // Anything else we did not recognise: do not upload, surface it.
    items.push({ ...base, category: "Unrecognized", destFolders: [], upload: false, skipReason: "Unrecognized file type" });
  }

  return summarize(items);
}

// ----------------------------------------------------------------------------
// Summaries
// ----------------------------------------------------------------------------

function summarize(items: PlanItem[]): UploadPlan {
  const folderMap = new Map<string, FolderSummary>();
  const skipped: SkippedItem[] = [];
  const unrecognized: SkippedItem[] = [];
  let uploadFiles = 0;
  let uploadBytes = 0;
  let thumbnailsIgnored = 0;

  for (const it of items) {
    if (it.upload) {
      // A file copied to two folders (a starred keeper -> its folder + Favorites)
      // counts once in totals but shows in both folder summaries.
      uploadFiles += 1;
      uploadBytes += it.bytes;
      for (const folder of it.destFolders) {
        const cur = folderMap.get(folder) ?? { path: folder, fileCount: 0, bytes: 0 };
        cur.fileCount += 1;
        cur.bytes += it.bytes;
        folderMap.set(folder, cur);
      }
    } else if (it.category === "Thumbnail") {
      thumbnailsIgnored += 1;
    } else if (it.category === "Unrecognized") {
      unrecognized.push({ relativePath: it.relativePath, reason: it.skipReason ?? "Unrecognized", bytes: it.bytes });
    } else {
      // NG / Skipped: footage the creator should see is not going up.
      skipped.push({ relativePath: it.relativePath, reason: it.skipReason ?? it.category, bytes: it.bytes });
    }
  }

  const folders = Array.from(folderMap.values()).sort((a, b) => a.path.localeCompare(b.path));
  return {
    items,
    folders,
    skipped,
    unrecognized,
    totals: { uploadFiles, uploadBytes, skippedFiles: skipped.length, thumbnailsIgnored },
  };
}

// ----------------------------------------------------------------------------
// Formatting helpers (pure; handy for the UI and the manifest)
// ----------------------------------------------------------------------------

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = bytes;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v >= 10 || i === 0 ? Math.round(v) : v.toFixed(1)} ${units[i]}`;
}

/** Join a project root path and a destination folder + filename into a Dropbox path. */
export function joinDropbox(projectPath: string, folder: string, name: string): string {
  const root = projectPath.replace(/\/+$/, "");
  const mid = folder.replace(/^\/+|\/+$/g, "");
  return `${root}/${mid}/${name}`.replace(/\/{2,}/g, "/");
}
