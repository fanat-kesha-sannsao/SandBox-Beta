/**
 * What a QuickTime or MP4 file says of its picture tracks beyond what Mediabunny passes on (0.4.0): the stored
 * format's own code and depth, how its transparency was made, and whether an HEVC picture carries a second layer
 * with it. Only headers are read, a few bytes at a time; every box is kept inside the one that holds it.
 */

export type ReadAt = (at: number, length: number) => Promise<Uint8Array>;

export interface PictureDescription {
  /** The sample description's four characters: "rle ", "png ", "ap4h"… */
  format: string;
  /** Bits a pixel as stored; 32 has alpha in Animation and PNG movies, 33 to 40 are greys. */
  depth: number;
  /** How the color relates to the alpha, where the file states it (QuickTime's graphics modes 256 to 258). */
  alpha?: 'straight' | 'premultiplied' | 'premultiplied-white';
  /** HEVC with a layer of its own for the alpha (a `lhvC` box). */
  alphaLayer?: true;
}

interface Box { type: string; at: number; end: number }
const MAX_BOXES = 4096;

const ascii = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/** The boxes from `at` to `end`: their contents' places. */
async function* boxes(read: ReadAt, at: number, end: number): AsyncGenerator<Box> {
  for (let n = 0; at + 8 <= end && n < MAX_BOXES; n++) {
    const head = await read(at, Math.min(16, end - at));
    const d = new DataView(head.buffer, head.byteOffset, head.byteLength);
    let size = d.getUint32(0);
    let skip = 8;
    if (size === 1) {
      if (head.byteLength < 16) return;
      size = d.getUint32(8) * 2 ** 32 + d.getUint32(12);
      skip = 16;
    } else if (size === 0) size = end - at;
    if (size < skip || at + size > end) return;
    yield { type: ascii(head, 4), at: at + skip, end: at + size };
    at += size;
  }
}

/** The picture tracks' descriptions, by track id. */
export async function pictureDescriptions(read: ReadAt, size: number): Promise<Map<number, PictureDescription>> {
  const out = new Map<number, PictureDescription>();
  const find = async (box: Pick<Box, 'at' | 'end'>, type: string): Promise<Box | null> => { for await (const b of boxes(read, box.at, box.end)) if (b.type === type) return b; return null; };
  const moov = await find({ at: 0, end: size }, 'moov');
  if (!moov) return out;
  let tracks = 0;
  for await (const trak of boxes(read, moov.at, moov.end)) {
    if (trak.type !== 'trak' || ++tracks > 64) continue;
    const tkhd = await find(trak, 'tkhd');
    const mdia = await find(trak, 'mdia');
    const minf = mdia && (await find(mdia, 'minf'));
    const vmhd = minf && (await find(minf, 'vmhd'));
    const stbl = vmhd && (await find(minf, 'stbl'));
    const stsd = stbl && (await find(stbl, 'stsd'));
    if (!tkhd || !stsd || tkhd.end - tkhd.at < 24 || stsd.end - stsd.at < 8 + 86) continue;
    const t = new DataView((await read(tkhd.at, 24)).slice().buffer);
    const id = t.getUint32(t.getUint8(0) === 1 ? 20 : 12);
    const entry = await read(stsd.at + 8, 86);
    const e = new DataView(entry.buffer, entry.byteOffset, entry.byteLength);
    const own = Math.min(e.getUint32(0), stsd.end - stsd.at - 8);
    const d: PictureDescription = { format: ascii(entry, 4), depth: e.getUint16(82) };
    if (vmhd.end - vmhd.at >= 6) {
      const mode = (await read(vmhd.at + 4, 2)).reduce((a, b) => a * 256 + b, 0);
      if (mode === 256) d.alpha = 'straight'; else if (mode === 258) d.alpha = 'premultiplied'; else if (mode === 257) d.alpha = 'premultiplied-white';
    }
    for await (const b of boxes(read, stsd.at + 8 + 86, stsd.at + 8 + own)) if (b.type === 'lhvC') d.alphaLayer = true;
    out.set(id, d);
  }
  return out;
}
