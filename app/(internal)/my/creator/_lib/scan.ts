// Browser-side card scanner for the Creator tool.
//
// Uses the File System Access API (showDirectoryPicker) so the creator picks
// the card folder once and we can read every file and sidecar without copying
// bytes anywhere. We read only: the small Sony sidecar XML for each clip (for
// camera, fps, resolution, gamma) and each file's size. The big media is never
// loaded here; its handle is kept so the uploader can stream it later.
//
// Output feeds the pure planner (lib/creator/plan.ts). This module is the
// browser-only half; the planner stays import-free so a Mac helper can reuse it.

import type { ScannedFile, SourceKind } from "@/lib/creator/plan";

// Minimal File System Access API shapes (kept local so typecheck does not
// depend on lib.dom including these yet).
interface FsFileHandle {
  kind: "file";
  name: string;
  getFile(): Promise<File>;
}
interface FsDirHandle {
  kind: "directory";
  name: string;
  values(): AsyncIterableIterator<FsFileHandle | FsDirHandle>;
}

export function isFileSystemAccessSupported(): boolean {
  return typeof (window as unknown as { showDirectoryPicker?: unknown }).showDirectoryPicker === "function";
}

export async function pickDirectory(): Promise<FsDirHandle | null> {
  const picker = (window as unknown as { showDirectoryPicker?: (opts?: { id?: string; mode?: string }) => Promise<FsDirHandle> }).showDirectoryPicker;
  if (!picker) return null;
  try {
    return await picker({ id: "creator-card", mode: "read" });
  } catch (e) {
    // AbortError = the creator cancelled the picker; treat as no selection.
    if ((e as DOMException)?.name === "AbortError") return null;
    throw e;
  }
}

type RawEntry = { relativePath: string; name: string; handle: FsFileHandle; size: number; lastModified: number };

const VIDEO_EXT = new Set(["mp4", "mov", "mxf", "m4v", "avi"]);
const PHOTO_EXT = new Set(["jpg", "jpeg", "heic", "heif", "arw", "dng", "raw", "cr2", "cr3", "nef", "tif", "tiff", "png"]);
const AUDIO_EXT = new Set(["wav", "aac", "mp3", "flac", "aif", "aiff"]);
// Camera/drone proxy and system files that are not footage: DJI low-res proxies
// (.lrf), databases (.db), and similar. Skipped silently so they do not clutter
// the plan as "unrecognized".
const IGNORE_EXT = new Set(["lrf", "db", "dat", "idx", "thm", "ctg", "bnp", "inp", "int", "ind"]);

const ext = (name: string) => {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i + 1).toLowerCase();
};
const stem = (name: string) => {
  const i = name.lastIndexOf(".");
  return i < 0 ? name : name.slice(0, i);
};

// Capture time for a file. DJI stamps the full date and time into the name
// (DJI_YYYYMMDDHHMMSS_####_...), which survives copying off the card; use it
// when present, and fall back to the file's modified time for everything else
// (Sony clips, etc.). Drives the "which shoot" date filter.
function captureMs(name: string, lastModified: number): number {
  const m = name.match(/DJI_(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/);
  if (m) {
    const t = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6])).getTime();
    if (!Number.isNaN(t)) return t;
  }
  return lastModified;
}

function isThumbnailPath(relativePath: string, name: string): boolean {
  // Sony per-clip thumbnails: M4ROOT/THMBNL/C####T01.JPG
  return /(^|\/)THMBNL(\/|$)/i.test(relativePath) || /^C\d+T\d+\.(JPG|JPEG)$/i.test(name);
}

function looksDrone(relativePath: string, name: string): boolean {
  return /dji|drone|mavic|(^|\/)air\s?\d|(^|\/)mini\s?\d|hyperlapse/i.test(relativePath) || /^DJI_\d+/i.test(name);
}

function kindFor(name: string, relativePath: string): SourceKind {
  const e = ext(name);
  if (isThumbnailPath(relativePath, name)) return "thumbnail";
  if (VIDEO_EXT.has(e)) return "video";
  if (PHOTO_EXT.has(e)) return "photo";
  if (AUDIO_EXT.has(e)) return "audio";
  return "other"; // includes .xml sidecars, which are attached to their clip
}

// Parse a Sony NonRealTimeMeta sidecar XML for the fields we route/label on.
export function parseSonySidecar(xml: string): { camera: string | null; fps: string | null; resolution: string | null; gamma: string | null } {
  const attr = (re: RegExp) => xml.match(re)?.[1] ?? null;
  const camera = attr(/modelName\s*=\s*"([^"]+)"/i);
  const fps = attr(/formatFps\s*=\s*"([^"]+)"/i) ?? attr(/captureFps\s*=\s*"([^"]+)"/i);
  const px = attr(/pixel\s*=\s*"(\d+)"/i);
  const vl = attr(/numOfVerticalLine\s*=\s*"(\d+)"/i);
  const resolution = px && vl ? `${px}x${vl}` : null;
  const gamma = attr(/CaptureGammaEquation"\s*value\s*=\s*"([^"]+)"/i) ?? attr(/name\s*=\s*"CaptureGammaEquation"[^>]*value\s*=\s*"([^"]+)"/i);
  return { camera, fps, resolution, gamma };
}

export type ScanOutput = {
  files: ScannedFile[]; // for the planner
  handles: Map<string, FsFileHandle>; // every file by relativePath, for lazy upload reads
  totalFiles: number;
  warnings: string[];
};

// Prefix every path in a scan so a second card's files never collide with the
// first's. relativePath is an internal key only (Dropbox destinations use the
// file name, not the path), so prefixing is safe for routing and upload. Used
// when the creator adds another card to the same upload.
export function prefixScan(out: ScanOutput, prefix: string): ScanOutput {
  const pre = (rp: string | null | undefined): string | null => (rp ? `${prefix}/${rp}` : rp ?? null);
  const files: ScannedFile[] = out.files.map((f) => ({
    ...f,
    relativePath: `${prefix}/${f.relativePath}`,
    sidecarRelativePath: pre(f.sidecarRelativePath),
    thumbnailRelativePath: pre(f.thumbnailRelativePath),
    proxyRelativePath: pre(f.proxyRelativePath),
  }));
  const handles = new Map<string, FsFileHandle>();
  for (const [k, v] of out.handles) handles.set(`${prefix}/${k}`, v);
  return { files, handles, totalFiles: out.totalFiles, warnings: out.warnings };
}

// Merge a second scan into the first (files, handles, totals, warnings).
export function mergeScans(a: ScanOutput, b: ScanOutput): ScanOutput {
  const handles = new Map(a.handles);
  for (const [k, v] of b.handles) handles.set(k, v);
  return { files: [...a.files, ...b.files], handles, totalFiles: a.totalFiles + b.totalFiles, warnings: [...a.warnings, ...b.warnings] };
}

async function collect(dir: FsDirHandle, prefix: string, out: RawEntry[]): Promise<void> {
  for await (const entry of dir.values()) {
    if (entry.name.startsWith(".")) continue; // .DS_Store, AppleDouble, etc.
    const relativePath = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.kind === "directory") {
      await collect(entry, relativePath, out);
    } else {
      const file = await entry.getFile();
      out.push({ relativePath, name: entry.name, handle: entry, size: file.size, lastModified: file.lastModified });
    }
  }
}

export async function scanCard(
  dir: FsDirHandle,
  onProgress?: (seen: number) => void
): Promise<ScanOutput> {
  const raw: RawEntry[] = [];
  await collect(dir, "", raw);
  onProgress?.(raw.length);

  const handles = new Map<string, FsFileHandle>();
  for (const e of raw) handles.set(e.relativePath, e.handle);

  // Index sidecars and thumbnails per directory for pairing to their clip.
  const byDir = new Map<string, RawEntry[]>();
  for (const e of raw) {
    const d = e.relativePath.includes("/") ? e.relativePath.slice(0, e.relativePath.lastIndexOf("/")) : "";
    const list = byDir.get(d) ?? [];
    list.push(e);
    byDir.set(d, list);
  }
  const dirOf = (p: string) => (p.includes("/") ? p.slice(0, p.lastIndexOf("/")) : "");

  // DJI low-res proxies (.LRF) sit next to their .MP4 with the same stem. Index
  // them by folder + stem so a drone clip can draw a poster thumbnail from its
  // proxy (the 4K originals are 10-bit and do not decode in the browser). The
  // proxy itself is never emitted or uploaded.
  const proxyByKey = new Map<string, string>();
  for (const e of raw) {
    if (ext(e.name) === "lrf") proxyByKey.set(`${dirOf(e.relativePath)}::${stem(e.name).toUpperCase()}`, e.relativePath);
  }

  // Which sidecars/thumbnails are attached to a clip (so we don't list them twice).
  const attached = new Set<string>();
  const warnings: string[] = [];
  const files: ScannedFile[] = [];

  for (const e of raw) {
    if (IGNORE_EXT.has(ext(e.name))) continue; // DJI proxy (.lrf), db, and similar non-footage files
    const kind = kindFor(e.name, e.relativePath);

    if (kind === "video") {
      const siblings = byDir.get(dirOf(e.relativePath)) ?? [];
      const s = stem(e.name).toUpperCase();
      // Sony sidecar: C0001M01.XML next to C0001.MP4 (also accept C0001.XML).
      const sidecar = siblings.find((x) => ext(x.name) === "xml" && (x.name.toUpperCase().startsWith(s + "M") || x.name.toUpperCase() === s + ".XML"));
      // Thumbnail: M4ROOT/THMBNL/C0001T01.JPG (different folder, match by stem).
      const thumb = raw.find((x) => isThumbnailPath(x.relativePath, x.name) && stem(x.name).toUpperCase().startsWith(s + "T"));

      let meta: { camera: string | null; fps: string | null; resolution: string | null; gamma: string | null } = { camera: null, fps: null, resolution: null, gamma: null };
      if (sidecar) {
        attached.add(sidecar.relativePath);
        try {
          meta = parseSonySidecar(await sidecar.handle.getFile().then((f) => f.text()));
        } catch {
          warnings.push(`Could not read sidecar ${sidecar.name}`);
        }
      }
      if (thumb) attached.add(thumb.relativePath);

      files.push({
        relativePath: e.relativePath,
        name: e.name,
        sizeBytes: e.size,
        kind: "video",
        isDrone: looksDrone(e.relativePath, e.name),
        camera: meta.camera,
        fps: meta.fps,
        resolution: meta.resolution,
        gamma: meta.gamma,
        sidecarRelativePath: sidecar?.relativePath ?? null,
        sidecarBytes: sidecar?.size ?? null,
        thumbnailRelativePath: thumb?.relativePath ?? null,
        proxyRelativePath: proxyByKey.get(`${dirOf(e.relativePath)}::${stem(e.name).toUpperCase()}`) ?? null,
        capturedAtMs: captureMs(e.name, e.lastModified),
      });
      continue;
    }

    if (kind === "thumbnail") {
      // Emitted so the plan can report "N thumbnails ignored"; skip if already
      // attached to a clip (it still gets ignored, just not double-counted).
      if (attached.has(e.relativePath)) continue;
      files.push({ relativePath: e.relativePath, name: e.name, sizeBytes: e.size, kind: "thumbnail" });
      continue;
    }

    if (kind === "photo") {
      files.push({
        relativePath: e.relativePath,
        name: e.name,
        sizeBytes: e.size,
        kind: "photo",
        isDrone: looksDrone(e.relativePath, e.name),
        // DJI filename stamp when present, else lastModified (the camera stamps
        // the file at capture). Groups HDR bursts and drives the date filter.
        capturedAtMs: captureMs(e.name, e.lastModified),
      });
      continue;
    }

    if (kind === "audio") {
      files.push({ relativePath: e.relativePath, name: e.name, sizeBytes: e.size, kind: "audio", capturedAtMs: captureMs(e.name, e.lastModified) });
      continue;
    }

    // other: skip sidecars already attached to a clip; surface the rest.
    if (attached.has(e.relativePath)) continue;
    files.push({ relativePath: e.relativePath, name: e.name, sizeBytes: e.size, kind: "other" });
  }

  return { files, handles, totalFiles: raw.length, warnings };
}

/** Read a thumbnail file into an object URL for the selection grid. Caller revokes. */
export async function thumbnailUrl(handles: Map<string, FsFileHandle>, relativePath: string | null | undefined): Promise<string | null> {
  if (!relativePath) return null;
  const h = handles.get(relativePath);
  if (!h) return null;
  try {
    const file = await h.getFile();
    return URL.createObjectURL(file);
  } catch {
    return null;
  }
}

export type { FsFileHandle, FsDirHandle };
