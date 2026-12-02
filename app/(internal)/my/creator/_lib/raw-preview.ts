// Extract a preview image from a photo file in the browser, for the selection
// grid. Browsers cannot decode Sony ARW (or other camera raws), but raws are
// TIFF containers with one or more embedded JPEGs (a small EXIF thumbnail and a
// larger preview). We parse the TIFF IFD chain to find the offsets, then slice
// just those bytes out of the file. We never read or decode the whole raw.
//
// JPEG/PNG/WebP are returned as-is (the browser renders them). HEIC and unknown
// types return null and the grid falls back to a filename tile.

const RAW_EXT = new Set(["arw", "dng", "nef", "cr2", "cr3", "tif", "tiff", "raf", "rw2", "orf", "sr2"]);
const DIRECT_EXT = new Set(["jpg", "jpeg", "png", "webp", "gif", "avif"]);

function ext(name: string): string {
  const i = name.lastIndexOf(".");
  return i < 0 ? "" : name.slice(i + 1).toLowerCase();
}

// Walk the TIFF IFD chain in the file header and collect every embedded JPEG
// (offset,length) pointed to by JPEGInterchangeFormat (0x0201) /
// JPEGInterchangeFormatLength (0x0202). Returns the largest, which is the best
// preview. The IFD structures live near the start; the JPEG bytes they point to
// are sliced straight from the file, wherever they are.
async function extractEmbeddedJpeg(file: File): Promise<Blob | null> {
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

  const walk = (ifdOff: number, depth: number) => {
    if (depth > 5 || ifdOff <= 0 || visited.has(ifdOff) || ifdOff + 2 > headSize) return;
    visited.add(ifdOff);
    const count = u16(ifdOff);
    let jpegOff = 0;
    let jpegLen = 0;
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
      else if (tag === 0x014a) {
        for (let k = 0; k < num; k++) subIfds.push(u32(ptr + k * 4));
      } else if (tag === 0x8769) {
        exifIfd = u32(valOff);
      }
    }
    if (jpegOff > 0 && jpegLen > 0) candidates.push({ offset: jpegOff, length: jpegLen });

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
    if (sig[0] === 0xff && sig[1] === 0xd8) return new Blob([blob], { type: "image/jpeg" });
  }
  return null;
}

/**
 * An object URL for a photo preview, or null if we cannot make one. The caller
 * revokes it. For raws we extract the embedded JPEG; for JPEG/PNG we use the
 * file directly.
 */
export async function photoPreviewUrl(file: File): Promise<string | null> {
  const e = ext(file.name);
  try {
    if (DIRECT_EXT.has(e)) return URL.createObjectURL(file);
    if (RAW_EXT.has(e)) {
      const jpeg = await extractEmbeddedJpeg(file);
      return jpeg ? URL.createObjectURL(jpeg) : null;
    }
    // Unknown (e.g. HEIC): try the embedded-JPEG path in case it is TIFF-based.
    const jpeg = await extractEmbeddedJpeg(file);
    return jpeg ? URL.createObjectURL(jpeg) : null;
  } catch {
    return null;
  }
}
