/**
 * PNG pictures as straight RGBA, 8 bits a channel (0.4.0), for the frames of PNG movies: the browser's own decoder
 * gives colors already multiplied by the alpha, which cannot be undone where there is little of it. The format is
 * the W3C's (PNG, third edition); the browser unpacks the data. Interlaced pictures are not read.
 */

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CHANNELS: Readonly<Record<number, number>> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export async function decodePng(d: Uint8Array): Promise<{ width: number; height: number; alpha: boolean; rgba: Uint8Array }> {
  if (d.length < 33 || SIGNATURE.some((v, i) => d[i] !== v)) throw new Error('Not a PNG picture');
  const view = new DataView(d.buffer, d.byteOffset, d.byteLength);
  let head: { width: number; height: number; depth: number; color: number } | null = null;
  let palette: Uint8Array | null = null;
  let clear: Uint8Array | null = null;
  const data: Uint8Array<ArrayBuffer>[] = [];
  for (let at = 8; at + 12 <= d.length;) {
    const size = view.getUint32(at);
    const type = String.fromCharCode(...d.subarray(at + 4, at + 8));
    if (at + 12 + size > d.length) throw new Error('A cut PNG picture');
    const body = d.subarray(at + 8, at + 8 + size);
    if (type === 'IHDR' && size >= 13) {
      head = { width: view.getUint32(at + 8), height: view.getUint32(at + 12), depth: body[8], color: body[9] };
      if (body[12]) throw new Error('Interlaced PNG pictures are not supported in a movie');
    } else if (type === 'PLTE') palette = body;
    else if (type === 'tRNS') clear = body;
    else if (type === 'IDAT') data.push(body.slice());
    else if (type === 'IEND') break;
    at += 12 + size;
  }
  const n = head && CHANNELS[head.color];
  if (!head || !n || ![1, 2, 4, 8, 16].includes(head.depth) || (head.depth < 8 && n > 1) || (head.color === 3 && !palette)) throw new Error('A damaged PNG picture');
  const { width, height, depth, color } = head;
  if (!(width > 0 && height > 0 && width * height <= 8192 * 4320)) throw new Error('The picture is too large');
  const row = Math.ceil((width * n * depth) / 8);
  const px = Math.max(1, (n * depth) >> 3);
  const raw = await inflate(data, (row + 1) * height);
  const rgba = new Uint8Array(width * height * 4);
  const before = new Uint8Array(row);
  const big = depth === 16;
  // The one color that is clear, where a picture without alpha names one.
  const key = clear && color !== 3 && clear.length >= n * 2 ? Array.from({ length: n }, (_, i) => (clear[i * 2] << 8) | clear[i * 2 + 1]) : null;
  for (let y = 0; y < height; y++) {
    const at = y * (row + 1);
    const line = raw.subarray(at + 1, at + 1 + row);
    unfilter(raw[at], line, before, px);
    before.set(line);
    for (let x = 0, o = y * width * 4; x < width; x++, o += 4) {
      const v = (c: number): number => (big ? (line[(x * n + c) * 2] << 8) | line[(x * n + c) * 2 + 1] : depth === 8 ? line[x * n + c] : (line[(x * depth) >> 3] >> (8 - depth - ((x * depth) & 7))) & ((1 << depth) - 1));
      const eight = (s: number): number => (big ? Math.round(s / 257) : depth === 8 ? s : Math.round((s * 255) / ((1 << depth) - 1)));
      if (color === 3) { const i = v(0); rgba[o] = palette![i * 3]; rgba[o + 1] = palette![i * 3 + 1]; rgba[o + 2] = palette![i * 3 + 2]; rgba[o + 3] = clear && i < clear.length ? clear[i] : 255; continue; }
      const s = [v(0), n > 1 ? v(1) : 0, n > 2 ? v(2) : 0, n > 3 ? v(3) : 0];
      if (n > 2) { rgba[o] = eight(s[0]); rgba[o + 1] = eight(s[1]); rgba[o + 2] = eight(s[2]); } else rgba[o] = rgba[o + 1] = rgba[o + 2] = eight(s[0]);
      rgba[o + 3] = n === 4 ? eight(s[3]) : n === 2 ? eight(s[1]) : key && key.every((k, i) => k === s[i]) ? 0 : 255;
    }
  }
  return { width, height, alpha: n === 2 || n === 4 || !!clear, rgba };
}

/** A line's filter undone in place; `up` is the line above as it is. */
function unfilter(kind: number, line: Uint8Array, up: Uint8Array, px: number): void {
  const n = line.length;
  if (kind === 1) for (let i = px; i < n; i++) line[i] += line[i - px];
  else if (kind === 2) for (let i = 0; i < n; i++) line[i] += up[i];
  else if (kind === 3) for (let i = 0; i < n; i++) line[i] += ((i >= px ? line[i - px] : 0) + up[i]) >> 1;
  else if (kind === 4) for (let i = 0; i < n; i++) {
    const a = i >= px ? line[i - px] : 0, b = up[i], c = i >= px ? up[i - px] : 0;
    const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
    line[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
  } else if (kind !== 0) throw new Error('A damaged PNG picture');
}

/** Unpacks zlib data to exactly `size` bytes; stops there, whatever else it would give. */
async function inflate(parts: Uint8Array<ArrayBuffer>[], size: number): Promise<Uint8Array> {
  const out = new Uint8Array(size);
  const reader = new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate')).getReader();
  let at = 0;
  try {
    while (at < size) {
      const { value, done } = await reader.read();
      if (done) break;
      const take = Math.min(value.length, size - at);
      out.set(take === value.length ? value : value.subarray(0, take), at);
      at += take;
    }
  } finally { void reader.cancel().catch(() => {}); }
  if (at < size) throw new Error('A cut PNG picture');
  return out;
}
