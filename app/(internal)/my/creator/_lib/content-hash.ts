// Dropbox content_hash, computed in the browser with Web Crypto.
//
// Algorithm (https://www.dropbox.com/developers/reference/content-hash):
//   1. Split the file into 4 MB blocks.
//   2. SHA-256 each block.
//   3. Concatenate the block digests and SHA-256 the result.
//   4. Hex-encode.
//
// We hash the same 4 MB blocks we read for upload, so verifying a finished file
// against the hash Dropbox returns costs no extra read. Use `createHasher` to
// feed blocks as they are read; `finalizeHex` returns the hash.

const BLOCK = 4 * 1024 * 1024;

function toHex(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += b.toString(16).padStart(2, "0");
  return s;
}

async function sha256(buf: ArrayBuffer | Uint8Array): Promise<Uint8Array> {
  const d = await crypto.subtle.digest("SHA-256", buf as BufferSource);
  return new Uint8Array(d);
}

export function createHasher() {
  const blockDigests: Uint8Array[] = [];
  let carry = new Uint8Array(0); // bytes not yet aligned to a 4 MB boundary

  async function pushAligned(chunk: Uint8Array) {
    // chunk length is a multiple of BLOCK (except possibly the final push).
    for (let off = 0; off + BLOCK <= chunk.length; off += BLOCK) {
      blockDigests.push(await sha256(chunk.subarray(off, off + BLOCK)));
    }
  }

  return {
    // Feed an arbitrary run of bytes (the upload chunk). Buffers any remainder
    // that does not fill a 4 MB block until the next update or finalize.
    async update(bytes: Uint8Array) {
      let data = bytes;
      if (carry.length) {
        const merged = new Uint8Array(carry.length + bytes.length);
        merged.set(carry, 0);
        merged.set(bytes, carry.length);
        data = merged;
        carry = new Uint8Array(0);
      }
      const whole = Math.floor(data.length / BLOCK) * BLOCK;
      if (whole > 0) await pushAligned(data.subarray(0, whole));
      if (whole < data.length) carry = data.slice(whole);
    },
    async finalizeHex(): Promise<string> {
      if (carry.length) {
        blockDigests.push(await sha256(carry));
        carry = new Uint8Array(0);
      }
      const concat = new Uint8Array(blockDigests.length * 32);
      blockDigests.forEach((d, i) => concat.set(d, i * 32));
      return toHex(await sha256(concat));
    },
  };
}

/** One-shot content hash of a whole Blob (used for small verifications/tests). */
export async function dropboxContentHash(blob: Blob): Promise<string> {
  const hasher = createHasher();
  for (let off = 0; off < blob.size; off += BLOCK) {
    const buf = await blob.slice(off, Math.min(off + BLOCK, blob.size)).arrayBuffer();
    await hasher.update(new Uint8Array(buf));
  }
  return hasher.finalizeHex();
}
