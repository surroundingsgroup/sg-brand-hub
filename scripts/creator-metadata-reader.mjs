// Creator metadata reader - Phase 1 verification tool (handoff section 9).
//
// Walks a real card folder and prints, per media file: camera model, fps,
// resolution, gamma, flag (OK/NG/Keep), rating, and WHERE each value was read
// from. The point is to confirm the two UNVERIFIED locations before we build
// the sorter (lib/creator/plan.ts):
//   1. Sony clip flag OK / NG / Keep  -> expected in the sidecar XML
//   2. Photo star rating              -> expected in the image or an XMP sidecar
//
// This script reads only. It never writes, moves, or deletes anything.
//
// If a value cannot be read from the files alone, it is reported as NOT FOUND
// (with the places that were searched) rather than guessed. That is the
// signal, per the handoff, to stop and report instead of inventing a workaround.
//
// Usage:
//   node scripts/creator-metadata-reader.mjs /path/to/card/folder
//   node scripts/creator-metadata-reader.mjs /path/to/folder --full   # dump raw sidecar XML + full tag dumps for the first file of each kind
//   node scripts/creator-metadata-reader.mjs /path/to/folder --json   # machine-readable output
//
// Tools: uses `ffprobe` (ffmpeg) for container metadata when present, and
// `exiftool` when present (authoritative for Sony MakerNotes, Rating, shot
// marks across MP4/ARW/JPEG). Works without either via a built-in parser for
// Sony sidecar XML, EXIF IFD0, and embedded/sidecar XMP. Install exiftool for
// the most reliable read: `brew install exiftool`.

import { readdirSync, statSync, openSync, readSync, closeSync, readFileSync } from "node:fs";
import { join, extname, basename, dirname, relative, sep } from "node:path";
import { execFileSync } from "node:child_process";

// ----------------------------------------------------------------------------
// CLI args
// ----------------------------------------------------------------------------
const args = process.argv.slice(2);
const root = args.find((a) => !a.startsWith("--"));
const FULL = args.includes("--full");
const JSON_OUT = args.includes("--json");

if (!root) {
  console.error("Usage: node scripts/creator-metadata-reader.mjs <folder> [--full] [--json]");
  process.exit(1);
}
try {
  if (!statSync(root).isDirectory()) throw new Error("not a directory");
} catch {
  console.error(`Not a folder: ${root}`);
  process.exit(1);
}

// ----------------------------------------------------------------------------
// Tool detection
// ----------------------------------------------------------------------------
function has(cmd) {
  try {
    execFileSync(cmd, ["-version"], { stdio: "ignore" });
    return true;
  } catch (e) {
    // ENOENT means the binary is not on PATH; any other error (e.g. unknown
    // flag) still means the binary exists.
    return e && e.code !== "ENOENT";
  }
}
const HAS_FFPROBE = has("ffprobe");
const HAS_EXIFTOOL = has("exiftool");

// ----------------------------------------------------------------------------
// File classification
// ----------------------------------------------------------------------------
const VIDEO_EXT = new Set([".mp4", ".mov", ".mxf", ".avi", ".m4v"]);
const PHOTO_EXT = new Set([".jpg", ".jpeg", ".heic", ".heif", ".arw", ".dng", ".raw", ".cr2", ".cr3", ".nef", ".tif", ".tiff", ".png"]);
const AUDIO_EXT = new Set([".wav", ".aac", ".mp3", ".flac", ".aif", ".aiff"]);
const SIDECAR_EXT = new Set([".xml", ".xmp"]);

function kindOf(ext) {
  if (VIDEO_EXT.has(ext)) return "video";
  if (PHOTO_EXT.has(ext)) return "photo";
  if (AUDIO_EXT.has(ext)) return "audio";
  if (SIDECAR_EXT.has(ext)) return "sidecar";
  return "other";
}

// Walk recursively, collecting every file (full paths).
function walk(dir, out = []) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch (e) {
    console.error(`  (could not read dir ${dir}: ${e.message})`);
    return out;
  }
  for (const ent of entries) {
    if (ent.name.startsWith(".")) continue; // skip .DS_Store, resource forks, etc.
    const full = join(dir, ent.name);
    if (ent.isDirectory()) walk(full, out);
    else if (ent.isFile()) out.push(full);
  }
  return out;
}

// ----------------------------------------------------------------------------
// Small helpers
// ----------------------------------------------------------------------------
function readHead(path, bytes) {
  // Read the first `bytes` of a file without loading the whole thing.
  const size = statSync(path).size;
  const n = Math.min(bytes, size);
  const buf = Buffer.alloc(n);
  const fd = openSync(path, "r");
  try {
    readSync(fd, buf, 0, n, 0);
  } finally {
    closeSync(fd);
  }
  return buf;
}

function runFfprobe(path) {
  if (!HAS_FFPROBE) return null;
  try {
    const out = execFileSync(
      "ffprobe",
      ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", path],
      { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 }
    );
    return JSON.parse(out);
  } catch {
    return null;
  }
}

function runExiftool(path) {
  if (!HAS_EXIFTOOL) return null;
  try {
    const out = execFileSync("exiftool", ["-j", "-G", "-a", "-s", path], {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    });
    const arr = JSON.parse(out);
    return Array.isArray(arr) ? arr[0] : null;
  } catch {
    return null;
  }
}

// Keywords that might mark a clip flag in Sony metadata. We search broadly and
// print whatever we find, since the exact location is what we are verifying.
const FLAG_KEYWORDS = [
  "OK",
  "NG",
  "KP",
  "KEEP",
  "SHOTMARK",
  "SHOT MARK",
  "GOODSHOT",
  "CLIPFLAG",
  "CLIP FLAG",
  "STATUS",
  "CLASSIFICATION",
  "MARK",
  "FLAG",
  "RATING",
];

// ----------------------------------------------------------------------------
// Sony sidecar XML parsing (C0001M01.XML style)
// ----------------------------------------------------------------------------
function findSidecarXml(videoPath, allFilesInDir) {
  const stem = basename(videoPath, extname(videoPath)); // C0001
  const dir = dirname(videoPath);
  // Sony XAVC S: C0001.MP4  ->  C0001M01.XML (sometimes C0001M02 etc).
  // Also accept C0001.XML.
  const candidates = allFilesInDir.filter((f) => {
    if (dirname(f) !== dir) return false;
    const b = basename(f).toUpperCase();
    const s = stem.toUpperCase();
    return extname(f).toLowerCase() === ".xml" && (b.startsWith(s + "M") || b === s + ".XML");
  });
  return candidates[0] || null;
}

function parseSonyXml(xmlText) {
  const out = {
    camera: null,
    cameraSrc: null,
    fps: null,
    fpsSrc: null,
    resolution: null,
    resolutionSrc: null,
    gamma: null,
    gammaSrc: null,
    flag: null,
    flagSrc: null,
    flagCandidates: [],
  };

  // Device model: <Device ... modelName="ILME-FX3" ...>
  let m = xmlText.match(/modelName\s*=\s*"([^"]+)"/i);
  if (m) {
    out.camera = m[1];
    out.cameraSrc = `sidecar XML <Device modelName>`;
  }

  // VideoFormat frame rate: captureFps / formatFps on <VideoFrame>
  m = xmlText.match(/formatFps\s*=\s*"([^"]+)"/i) || xmlText.match(/captureFps\s*=\s*"([^"]+)"/i);
  if (m) {
    out.fps = m[1];
    out.fpsSrc = `sidecar XML <VideoFrame ${/formatFps/i.test(m[0]) ? "formatFps" : "captureFps"}>`;
  }

  // Resolution: <VideoLayout pixel="3840" numOfVerticalLine="2160"/>
  const px = xmlText.match(/pixel\s*=\s*"(\d+)"/i);
  const vl = xmlText.match(/numOfVerticalLine\s*=\s*"(\d+)"/i);
  if (px && vl) {
    out.resolution = `${px[1]}x${vl[1]}`;
    out.resolutionSrc = `sidecar XML <VideoLayout pixel x numOfVerticalLine>`;
  }

  // Gamma: <Item name="CaptureGammaEquation" value="s-log3"/>
  m = xmlText.match(/CaptureGammaEquation"\s*value\s*=\s*"([^"]+)"/i) || xmlText.match(/name\s*=\s*"CaptureGammaEquation"[^>]*value\s*=\s*"([^"]+)"/i);
  if (m) {
    out.gamma = m[1];
    out.gammaSrc = `sidecar XML CaptureGammaEquation`;
  }

  // Flag OK/NG/Keep: unknown location. Scan every element/attribute for the
  // flag keywords and record context so a human can confirm.
  const lines = xmlText.split(/>\s*</).map((s) => s.replace(/^</, "").replace(/>$/, ""));
  for (const raw of lines) {
    const upper = raw.toUpperCase();
    for (const kw of FLAG_KEYWORDS) {
      // whole-ish word or attribute-value match
      if (upper.includes(kw)) {
        const snippet = raw.trim().slice(0, 160);
        if (!out.flagCandidates.includes(snippet)) out.flagCandidates.push(snippet);
        break;
      }
    }
  }
  // Specific known Sony shapes we will recognise if present:
  //   <Status ...>OK</Status> or status="ok"  or <Clip ... status="ok">
  m = xmlText.match(/<Status[^>]*>\s*(OK|NG|KP|KEEP)\s*<\/Status>/i) || xmlText.match(/\bstatus\s*=\s*"(ok|ng|kp|keep)"/i);
  if (m) {
    out.flag = m[1].toUpperCase();
    out.flagSrc = `sidecar XML Status/status`;
  }

  return out;
}

// ----------------------------------------------------------------------------
// EXIF IFD0 parsing (minimal: Make, Model, Rating, RatingPercent)
// ----------------------------------------------------------------------------
function findExifTiffOffset(buf) {
  // JPEG: find APP1 "Exif\0\0" then TIFF header. TIFF/ARW/DNG: starts with II/MM.
  if (buf[0] === 0x49 && buf[1] === 0x49) return 0; // II TIFF (ARW/DNG/TIFF)
  if (buf[0] === 0x4d && buf[1] === 0x4d) return 0; // MM TIFF
  if (buf[0] !== 0xff || buf[1] !== 0xd8) return -1; // not JPEG
  let i = 2;
  while (i + 4 < buf.length) {
    if (buf[i] !== 0xff) break;
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    if (marker === 0xe1) {
      // APP1
      const sig = buf.slice(i + 4, i + 10).toString("latin1");
      if (sig === "Exif\x00\x00") return i + 10;
    }
    if (marker === 0xda) break; // start of scan; no more headers
    i += 2 + len;
  }
  return -1;
}

const EXIF_TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

function parseExifIfd0(buf) {
  const t0 = findExifTiffOffset(buf);
  if (t0 < 0 || t0 + 8 > buf.length) return null;
  const le = buf[t0] === 0x49; // II = little endian
  const u16 = (o) => (le ? buf.readUInt16LE(o) : buf.readUInt16BE(o));
  const u32 = (o) => (le ? buf.readUInt32LE(o) : buf.readUInt32BE(o));
  const magic = u16(t0 + 2);
  if (magic !== 0x2a) return null;
  const ifd0 = t0 + u32(t0 + 4);
  if (ifd0 + 2 > buf.length) return null;
  const count = u16(ifd0);
  const out = {};
  for (let k = 0; k < count; k++) {
    const e = ifd0 + 2 + k * 12;
    if (e + 12 > buf.length) break;
    const tag = u16(e);
    const type = u16(e + 2);
    const num = u32(e + 4);
    const size = (EXIF_TYPE_SIZE[type] || 1) * num;
    let valOff = e + 8;
    if (size > 4) valOff = t0 + u32(e + 8);
    const readVal = () => {
      if (type === 2) {
        // ASCII
        if (valOff + size > buf.length) return null;
        return buf.slice(valOff, valOff + size).toString("latin1").replace(/\0.*$/, "").trim();
      }
      if (type === 3) return valOff + 2 <= buf.length ? u16(valOff) : null; // SHORT
      if (type === 4) return valOff + 4 <= buf.length ? u32(valOff) : null; // LONG
      return null;
    };
    if (tag === 0x010f) out.Make = readVal();
    else if (tag === 0x0110) out.Model = readVal();
    else if (tag === 0x4746) out.Rating = readVal(); // Windows / XP star rating 0-5
    else if (tag === 0x4749) out.RatingPercent = readVal();
  }
  return out;
}

// ----------------------------------------------------------------------------
// XMP parsing (embedded packet or .xmp sidecar): xmp:Rating
// ----------------------------------------------------------------------------
function extractXmpRating(text) {
  // Attribute form: xmp:Rating="4"  or  attribute without prefix Rating="4"
  let m = text.match(/xmp:Rating\s*=\s*"(-?\d+)"/i);
  if (m) return { rating: Number(m[1]), src: "XMP xmp:Rating (attribute)" };
  // Element form: <xmp:Rating>4</xmp:Rating>
  m = text.match(/<xmp:Rating>\s*(-?\d+)\s*<\/xmp:Rating>/i);
  if (m) return { rating: Number(m[1]), src: "XMP xmp:Rating (element)" };
  // MicrosoftPhoto rating (0-99) as a fallback signal
  m = text.match(/MicrosoftPhoto:Rating\s*=\s*"(\d+)"/i) || text.match(/<MicrosoftPhoto:Rating>\s*(\d+)\s*</i);
  if (m) return { rating: Number(m[1]), src: "XMP MicrosoftPhoto:Rating (0-99)" };
  return null;
}

function findEmbeddedXmp(buf) {
  const s = buf.toString("latin1");
  const start = s.indexOf("<x:xmpmeta");
  if (start < 0) return null;
  const end = s.indexOf("</x:xmpmeta>", start);
  if (end < 0) return null;
  return s.slice(start, end + "</x:xmpmeta>".length);
}

function findXmpSidecar(photoPath, allFiles) {
  const stem = basename(photoPath, extname(photoPath)).toUpperCase();
  const dir = dirname(photoPath);
  // DSC00001.ARW -> DSC00001.XMP  (Lightroom style) ; also DSC00001.ARW.xmp
  return (
    allFiles.find((f) => {
      if (dirname(f) !== dir) return false;
      if (extname(f).toLowerCase() !== ".xmp") return false;
      const b = basename(f).toUpperCase();
      return b === stem + ".XMP" || b === basename(photoPath).toUpperCase() + ".XMP";
    }) || null
  );
}

// ----------------------------------------------------------------------------
// Per-file analysis
// ----------------------------------------------------------------------------
function exiftoolFlagCandidates(tags) {
  // Surface any exiftool tag whose NAME or VALUE looks flag/rating/shot-mark related.
  const hits = [];
  for (const [k, v] of Object.entries(tags)) {
    const key = k.toUpperCase();
    const val = String(v).toUpperCase();
    if (/RATING|SHOTMARK|SHOT MARK|OK|NG|KEEP|GOODSHOT|CLIPFLAG|MARK|STATUS|CLASSIFY|CLASSIFICATION/.test(key) || /\b(OK|NG|KEEP|SHOT ?MARK)\b/.test(val)) {
      hits.push(`${k} = ${String(v).slice(0, 80)}`);
    }
  }
  return hits;
}

function analyzeVideo(path, allFiles) {
  const rec = { file: path, camera: null, cameraSrc: null, fps: null, fpsSrc: null, resolution: null, resolutionSrc: null, gamma: null, gammaSrc: null, flag: null, flagSrc: null, flagCandidates: [], sidecar: null };

  const sidecar = findSidecarXml(path, allFiles);
  rec.sidecar = sidecar ? relative(root, sidecar) : null;
  if (sidecar) {
    let xmlText = "";
    try {
      xmlText = readFileSync(sidecar, "utf8");
    } catch {}
    if (xmlText) {
      const x = parseSonyXml(xmlText);
      for (const key of ["camera", "fps", "resolution", "gamma", "flag"]) {
        if (x[key] != null) {
          rec[key] = x[key];
          rec[key + "Src"] = x[key + "Src"];
        }
      }
      rec.flagCandidates.push(...x.flagCandidates.map((c) => `[${basename(sidecar)}] ${c}`));
      rec._xmlText = FULL ? xmlText : undefined;
    }
  }

  // ffprobe cross-check / fallback for fps + resolution + gamma hints + tags.
  const ff = runFfprobe(path);
  if (ff) {
    const v = (ff.streams || []).find((s) => s.codec_type === "video");
    if (v) {
      if (!rec.resolution && v.width && v.height) {
        rec.resolution = `${v.width}x${v.height}`;
        rec.resolutionSrc = "ffprobe stream width/height";
      }
      if (!rec.fps && (v.avg_frame_rate || v.r_frame_rate)) {
        const r = v.avg_frame_rate && v.avg_frame_rate !== "0/0" ? v.avg_frame_rate : v.r_frame_rate;
        const [n, d] = r.split("/").map(Number);
        rec.fps = d ? (n / d).toFixed(3).replace(/\.?0+$/, "") : r;
        rec.fpsSrc = "ffprobe avg_frame_rate";
      }
      if (!rec.gamma && v.color_transfer) {
        rec.gamma = v.color_transfer; // bt709, arib-std-b67 (HLG), smpte2084 (PQ) - NOT S-Log3
        rec.gammaSrc = "ffprobe color_transfer (container; does not reveal S-Log3)";
      }
    }
    // Container tags sometimes carry camera + shot marks.
    const tags = { ...(ff.format?.tags || {}) };
    for (const s of ff.streams || []) Object.assign(tags, s.tags || {});
    for (const [k, val] of Object.entries(tags)) {
      const up = (k + " " + val).toUpperCase();
      if (!rec.camera && /MODEL|MAKE|HANDLER|ENCODER/.test(k.toUpperCase()) && /FX3|A7S|ILME|ILCE|SONY/i.test(String(val))) {
        rec.camera = String(val);
        rec.cameraSrc = `ffprobe tag ${k}`;
      }
      if (FLAG_KEYWORDS.some((kw) => up.includes(kw))) {
        rec.flagCandidates.push(`[ffprobe tag] ${k} = ${String(val).slice(0, 80)}`);
      }
    }
  }

  // exiftool (authoritative) - fills gaps and surfaces flag/shot-mark candidates.
  const ex = runExiftool(path);
  if (ex) {
    if (!rec.camera && (ex["EXIF:Model"] || ex["QuickTime:Model"] || ex.Model)) {
      rec.camera = ex["EXIF:Model"] || ex["QuickTime:Model"] || ex.Model;
      rec.cameraSrc = "exiftool Model";
    }
    const cands = exiftoolFlagCandidates(ex);
    rec.flagCandidates.push(...cands.map((c) => `[exiftool] ${c}`));
    if (FULL) rec._exiftool = ex;
  }

  return rec;
}

function analyzePhoto(path, allFiles) {
  const rec = { file: path, camera: null, cameraSrc: null, rating: null, ratingSrc: null, searched: [], xmpSidecar: null };

  // Read a generous head for EXIF + embedded XMP.
  let head;
  try {
    head = readHead(path, 3 * 1024 * 1024);
  } catch {
    head = Buffer.alloc(0);
  }

  // EXIF IFD0: Model + Windows Rating tag.
  const exif = parseExifIfd0(head);
  rec.searched.push("EXIF IFD0 (Model/Rating/RatingPercent)");
  if (exif) {
    if (exif.Model) {
      rec.camera = exif.Model;
      rec.cameraSrc = "EXIF Model (0x0110)";
    }
    if (typeof exif.Rating === "number") {
      rec.rating = exif.Rating;
      rec.ratingSrc = "EXIF Rating (0x4746)";
    } else if (typeof exif.RatingPercent === "number") {
      rec.rating = Math.round((exif.RatingPercent / 100) * 5);
      rec.ratingSrc = `EXIF RatingPercent (0x4749=${exif.RatingPercent})`;
    }
  }

  // Embedded XMP packet.
  if (rec.rating == null) {
    const xmp = findEmbeddedXmp(head);
    rec.searched.push("embedded XMP packet");
    if (xmp) {
      const r = extractXmpRating(xmp);
      if (r) {
        rec.rating = r.rating;
        rec.ratingSrc = "embedded " + r.src;
      }
    }
  }

  // .xmp sidecar.
  const side = findXmpSidecar(path, allFiles);
  rec.xmpSidecar = side ? relative(root, side) : null;
  if (side) {
    rec.searched.push(`XMP sidecar ${basename(side)}`);
    if (rec.rating == null) {
      let t = "";
      try {
        t = readFileSync(side, "utf8");
      } catch {}
      const r = extractXmpRating(t);
      if (r) {
        rec.rating = r.rating;
        rec.ratingSrc = "sidecar " + r.src;
      }
    }
  }

  // exiftool (authoritative for ARW MakerNotes + Rating).
  const ex = runExiftool(path);
  if (ex) {
    rec.searched.push("exiftool full tag set");
    if (!rec.camera && (ex["EXIF:Model"] || ex.Model)) {
      rec.camera = ex["EXIF:Model"] || ex.Model;
      rec.cameraSrc = "exiftool Model";
    }
    if (rec.rating == null) {
      const r = ex["XMP:Rating"] ?? ex["EXIF:Rating"] ?? ex.Rating;
      if (r != null) {
        rec.rating = Number(r);
        rec.ratingSrc = "exiftool Rating";
      }
    }
    rec._exiftoolRatingTags = Object.entries(ex)
      .filter(([k]) => /RATING|STAR|PICK|REJECT/i.test(k))
      .map(([k, v]) => `${k} = ${v}`);
    if (FULL) rec._exiftool = ex;
  }

  return rec;
}

// ----------------------------------------------------------------------------
// Run
// ----------------------------------------------------------------------------
const allFiles = walk(root);
const byKind = { video: [], photo: [], audio: [], sidecar: [], other: [] };
for (const f of allFiles) byKind[kindOf(extname(f).toLowerCase())].push(f);

// Card structure hints.
const rels = allFiles.map((f) => relative(root, f));
const structure = [];
if (rels.some((r) => /PRIVATE\b.*M4ROOT.*CLIP/i.test(r.split(sep).join("/")))) structure.push("Sony (PRIVATE/M4ROOT/CLIP)");
if (rels.some((r) => /(^|\/)DCIM(\/|$)/i.test(r.split(sep).join("/")))) structure.push("DCIM (phone / DJI / generic)");
if (rels.some((r) => /M4ROOT/i.test(r))) structure.push("Sony M4ROOT present");

const videoRecs = byKind.video.map((f) => analyzeVideo(f, allFiles));
const photoRecs = byKind.photo.map((f) => analyzePhoto(f, allFiles));

// ---- JSON mode ----
if (JSON_OUT) {
  console.log(
    JSON.stringify(
      {
        root,
        tools: { ffprobe: HAS_FFPROBE, exiftool: HAS_EXIFTOOL },
        structure,
        counts: { video: byKind.video.length, photo: byKind.photo.length, audio: byKind.audio.length, sidecar: byKind.sidecar.length, other: byKind.other.length },
        videos: videoRecs,
        photos: photoRecs,
      },
      null,
      2
    )
  );
  process.exit(0);
}

// ---- Human-readable mode ----
const line = (s = "") => console.log(s);
line("=".repeat(72));
line("CREATOR METADATA READER  (Phase 1 verification - section 9)");
line("=".repeat(72));
line(`Folder:      ${root}`);
line(`Tools:       ffprobe ${HAS_FFPROBE ? "yes" : "NO"} | exiftool ${HAS_EXIFTOOL ? "yes" : "NO (brew install exiftool for the most reliable read)"}`);
line(`Structure:   ${structure.length ? structure.join(", ") : "not recognised (no Sony M4ROOT or DCIM)"}`);
line(`Files:       ${byKind.video.length} video, ${byKind.photo.length} photo, ${byKind.audio.length} audio, ${byKind.sidecar.length} sidecar, ${byKind.other.length} other`);
line("");

const field = (label, val, src) => line(`    ${label.padEnd(12)}${val == null || val === "" ? "NOT FOUND" : val}${src ? `   [${src}]` : ""}`);

line("-".repeat(72));
line(`VIDEO CLIPS (${videoRecs.length})`);
line("-".repeat(72));
for (const r of videoRecs) {
  line(`  ${relative(root, r.file)}${r.sidecar ? `   (sidecar: ${basename(r.sidecar)})` : "   (NO sidecar XML found)"}`);
  field("camera", r.camera, r.cameraSrc);
  field("fps", r.fps, r.fpsSrc);
  field("resolution", r.resolution, r.resolutionSrc);
  field("gamma", r.gamma, r.gammaSrc);
  field("flag", r.flag, r.flagSrc);
  if (!r.flag && r.flagCandidates.length) {
    line(`    flag candidates (unconfirmed - these contain a flag keyword):`);
    for (const c of r.flagCandidates.slice(0, 12)) line(`      - ${c}`);
  } else if (!r.flag) {
    line(`    flag candidates: none (no OK/NG/Keep/ShotMark keyword anywhere in sidecar, container, or exiftool tags)`);
  }
  if (FULL && r._xmlText) {
    line(`    --- full sidecar XML (${basename(r.sidecar)}) ---`);
    for (const l of r._xmlText.split(/\r?\n/)) line(`      ${l}`);
  }
  line("");
}

line("-".repeat(72));
line(`PHOTOS (${photoRecs.length})`);
line("-".repeat(72));
for (const r of photoRecs) {
  line(`  ${relative(root, r.file)}${r.xmpSidecar ? `   (xmp sidecar: ${basename(r.xmpSidecar)})` : ""}`);
  field("camera", r.camera, r.cameraSrc);
  field("rating", r.rating, r.ratingSrc);
  if (r.rating == null) line(`    searched: ${r.searched.join("; ")}`);
  if (r._exiftoolRatingTags && r._exiftoolRatingTags.length) {
    line(`    exiftool rating-like tags:`);
    for (const t of r._exiftoolRatingTags) line(`      - ${t}`);
  }
  line("");
}

// ---- Summary / verdict ----
line("=".repeat(72));
line("SUMMARY");
line("=".repeat(72));

const videoFlagConfirmed = videoRecs.some((r) => r.flag != null);
const anyFlagCandidates = videoRecs.some((r) => r.flagCandidates.length);
line("Sony clip flag (OK / NG / Keep):");
if (videoFlagConfirmed) {
  const ex = videoRecs.find((r) => r.flag != null);
  line(`  CONFIRMED - read as "${ex.flag}" from: ${ex.flagSrc}`);
} else if (anyFlagCandidates) {
  line(`  NOT CONFIRMED - no parsed flag, but keyword candidates were found above.`);
  line(`  ACTION: inspect the candidates (run with --full) and confirm the exact field before building the sorter.`);
} else {
  line(`  NOT FOUND in files - no OK/NG/Keep/ShotMark signal in sidecar, container, or exiftool tags.`);
  line(`  ACTION: stop and report. The flag may not be written to the card by the FX3/A7S III,`);
  line(`  or exiftool is needed. Do not invent a mapping. (handoff section 9)`);
}
line("");

const photoRatingConfirmed = photoRecs.some((r) => r.rating != null);
line("Photo star rating:");
if (photoRatingConfirmed) {
  const ex = photoRecs.find((r) => r.rating != null);
  line(`  CONFIRMED - read as "${ex.rating}" from: ${ex.ratingSrc}`);
} else {
  line(`  NOT FOUND in files - no rating in EXIF, embedded XMP, or XMP sidecar${HAS_EXIFTOOL ? " (exiftool checked too)" : " (exiftool NOT installed - install it and re-run before concluding)"}.`);
  line(`  ACTION: if ratings were set in camera, confirm where they are written before building the sorter. (handoff section 9)`);
}
line("");
line("Reminder: this tool is read-only. Nothing on the card was modified.");
