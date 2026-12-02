// Extract a preview image from a photo file in the browser, for the selection
// grid. Browsers cannot decode Sony ARW (or other camera raws), but raws are
// TIFF containers with one or more embedded JPEGs (a small EXIF thumbnail and a
// larger preview). We parse the TIFF IFD chain to find the offsets, then slice
// just those bytes out of the file. We never read or decode the whole raw.
//
// We also read the EXIF orientation (IFD0 tag 0x0112) so the grid can rotate
// portrait shots upright (the embedded preview is stored in sensor/landscape
// orientation and carries no rotation of its own).
//
// JPEG/PNG/WebP are returned as-is (the browser applies their own orientation).
// HEIC and unknown types return null and the grid falls back to a filename tile.

const RAW_EXT = new Set(["arw", "dng", "nef", "cr2", "cr3", "tif", "tiff", "raf", "rw2", "orf", "sr2"]);
const DIRECT_EXT = new Set(["jpg", "jpeg", "png", "webp", "gif", "avif"]);

function ext(name: string): string {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i + 1).toLowerCase();
}

// Walk the TIFF IFD chain in the file header and collect every embedded JPEG,
// then return the largest (best preview). Two storage styles are handled:
//   - thumbnail tags: JPEGInterchangeFormat 0x0201 / length 0x0202 (Sony ARW).
//   - strip tags: StripOffsets 0x0111 / StripByteCounts 0x0117 on an IFD whose
//     Compression (0x0103) is JPEG and PhotometricInterpretation (0x0106) is a
//     colour space (RGB/YCbCr), not the raw CFA mosaic. This is where DNG
//     (DJI drone photos) keeps its preview, so skipping it left those blank.
// Also reads IFD0 orientation (0x0112). IFD structures live near the start; the
// JPEG bytes they point to are sliced straight from the file, wherever they are.
async function extractEmbeddedJpeg(file: File): Promise<{ blob: Blob; orientation: number } | null> {
  const headSize = Math.min(file.size, 1024 * 1024);
  const head = new DataView(await file.slice(0, headSize).arrayBuffer());
  if (headSize < 8) return null;

  const b0 = head.getUint8(0);
  const b1 = head.getUint8(1);
  let le: boolean;
  if (b0 === 0x49 && b1 === 0x49) le = true;
  else if (b0 === 0x4d && b1 === 0x4d) le = false;
  else return null;

  const u16 = (o: number) => (o + 2 <= headSize ? head.getUint16(o, le) : 0);
  const u32 = (o: number) => (o + 4 <= headSize ? head.getUint32(o, le) : 0);
  if (u16(2) !== 0x2a) return null;

  const typeSize: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };
  const candidates: { offset: number; length: number }[] = [];
  const visited = new Set<number>();
  let orientation = 1; // EXIF orientation from IFD0 (0x0112): 1 normal, 6/8 rotated 90

  const walk = (ifdOff: number, depth: number) => {
    if (depth > 5 || ifdOff <= 0 || visited.has(ifdOff) || ifdOff + 2 > headSize) return;
    visited.add(ifdOff);
    const count = u16(ifdOff);
    let jpegOff = 0;
    let jpegLen = 0;
    let compression = 0;
    let photometric = 0;
    let stripOff = 0;
    let stripLen = 0;
    let stripCount = 0;
    const subIfds: number[] = [];
    let exifIfd = 0;

    for (let i = 0; i < count; i++) {
      const e = ifdOff + 2 + i * 12;
      if (e + 12 > headSize) break;
      const tag = u16(e);
      const type = u16(e + 2);
      const num = u32(e + 4);
      const valOff = e + 8;
      const size = (typeSize[type] ?? 1) * num;
      const ptr = size <= 4 ? valOff : u32(valOff);
      const asLong = () => (type === 3 ? u16(ptr) : u32(ptr));

      if (tag === 0x0201) jpegOff = asLong();
      else if (tag === 0x0202) jpegLen = asLong();
      else if (tag === 0x0103) compression = asLong();
      else if (tag === 0x0106) photometric = asLong();
      else if (tag === 0x0111) {
        stripOff = asLong();
        stripCount = num;
      } else if (tag === 0x0117) stripLen = asLong();
      else if (tag === 0x014a) {
        for (let k = 0; k < num; k++) subIfds.push(u32(ptr + k * 4));
      } else if (tag === 0x8769) {
        exifIfd = u32(valOff);
      } else if (tag === 0x0112 && depth === 0) {
        orientation = asLong() || 1;
      }
    }
    // Thumbnail-style embedded JPEG (Sony ARW and some DNGs).
    if (jpegOff > 0 && jpegLen > 0) candidates.push({ offset: jpegOff, length: jpegLen });
    // Strip-style JPEG preview (DNG): one JPEG strip in a colour IFD (RGB 2 or
    // YCbCr 6), never the raw CFA mosaic (photometric 32803). DJI stores its
    // preview this way, so without this drone-photo tiles came up blank.
    if ((compression === 7 || compression === 6) && (photometric === 2 || photometric === 6) && stripCount === 1 && stripOff > 0 && stripLen > 0) {
      candidates.push({ offset: stripOff, length: stripLen });
    }

    const nextOff = ifdOff + 2 + count * 12;
    walk(u32(nextOff), depth + 1); // next IFD (IFD1 holds the thumbnail)
    for (const s of subIfds) walk(s, depth + 1);
    if (exifIfd) walk(exifIfd, depth + 1);
  };

  walk(u32(4), 0);
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => b.length - a.length);
  for (const c of candidates) {
    if (c.length < 1000 || c.offset + c.length > file.size) continue;
    const blob = file.slice(c.offset, c.offset + c.length);
    const sig = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
    if (sig[0] === 0xff && sig[1] === 0xd8) return { blob: new Blob([blob], { type: "image/jpeg" }), orientation };
  }
  return null;
}

export type PhotoPreview = { url: string; orientation: number };

/**
 * An object URL for a photo preview plus its EXIF orientation (1 normal, 3/6/8
 * rotated), or null if we cannot make one. The caller revokes the url. For raws
 * we extract the embedded JPEG and read orientation from the raw; for JPEG/PNG
 * we use the file directly (orientation 1; the browser applies its own).
 */
export async function photoPreviewUrl(file: File): Promise<PhotoPreview | null> {
  const e = ext(file.name);
  try {
    if (DIRECT_EXT.has(e)) return { url: URL.createObjectURL(file), orientation: 1 };
    // RAW and unknown (e.g. HEIC) both go through the embedded-JPEG path.
    const res = await extractEmbeddedJpeg(file);
    return res ? { url: URL.createObjectURL(res.blob), orientation: res.orientation } : null;
  } catch {
    return null;
  }
}

/** CSS transform to display an image upright for an EXIF orientation value. */
export function orientationTransform(orientation: number): string {
  switch (orientation) {
    case 2:
      return "scaleX(-1)";
    case 3:
      return "rotate(180deg)";
    case 4:
      return "scaleX(-1) rotate(180deg)";
    case 5:
      return "scaleX(-1) rotate(90deg)";
    case 6:
      return "rotate(90deg)";
    case 7:
      return "scaleX(-1) rotate(270deg)";
    case 8:
      return "rotate(270deg)";
    default:
      return "";
  }
}

/** Portrait when the orientation rotates the sensor's landscape frame 90 degrees. */
export function isPortrait(orientation: number): boolean {
  return orientation >= 5 && orientation <= 8;
}
