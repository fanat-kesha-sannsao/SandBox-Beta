/**
 * QuickTime Animation (`rle `) frames (0.4.0), from its public description (QuickTime File Format; the
 * MultimediaWiki's page): a frame changes some lines, a line some runs of pixels, and the rest stay as they were.
 * 16, 24 and 32 bits a pixel, and greys in 8; 32 has alpha first. The picture is kept as RGBA between frames.
 */

/** The depths read: the others are pictures of few colors with a table of them. */
export const ANIMATION_DEPTHS: readonly number[] = [16, 24, 32, 40];

export class AnimationDecoder {
  readonly rgba: Uint8Array;
  private readonly width: number;
  private readonly height: number;
  private readonly depth: number;

  constructor(width: number, height: number, depth: number) {
    if (!ANIMATION_DEPTHS.includes(depth)) throw new Error(`${depth}-bit Animation video is not supported`);
    if (!(width > 0 && height > 0 && width * height <= 8192 * 4320)) throw new Error('The picture is too large');
    this.width = width;
    this.height = height;
    this.depth = depth;
    this.rgba = new Uint8Array(width * height * 4);
    if (depth !== 32) this.clear();
  }

  private clear(): void { for (let i = 3; i < this.rgba.length; i += 4) this.rgba[i] = 255; }

  /** A new start: a frame that stands on its own follows. */
  reset(): void { this.rgba.fill(0); if (this.depth !== 32) this.clear(); }

  /** Changes the picture by one frame; an error where the frame's data do not fit (the lines before it are changed). */
  decode(d: Uint8Array): void {
    // Shorter ones say that nothing changed.
    if (d.length < 8) return;
    const u16 = (at: number) => (d[at] << 8) | d[at + 1];
    const { width, height, rgba, depth } = this;
    let at = 6;
    let first = 0;
    let lines = height;
    if (u16(4) & 8) {
      if (d.length < 14) return;
      first = u16(6); lines = u16(10); at = 14;
      if (first + lines > height) throw new Error('A damaged Animation frame: more lines than the picture has');
    }
    const bytes = depth === 40 ? 4 : depth >> 3;
    // Greys come four pixels at a time.
    const unit = depth === 40 ? 4 : 1;
    const put = (to: number, from: number): void => {
      if (depth === 32) { rgba[to] = d[from + 1]; rgba[to + 1] = d[from + 2]; rgba[to + 2] = d[from + 3]; rgba[to + 3] = d[from]; }
      else if (depth === 24) { rgba[to] = d[from]; rgba[to + 1] = d[from + 1]; rgba[to + 2] = d[from + 2]; }
      else if (depth === 16) { const v = u16(from), r = (v >> 10) & 31, g = (v >> 5) & 31, b = v & 31; rgba[to] = (r << 3) | (r >> 2); rgba[to + 1] = (g << 3) | (g >> 2); rgba[to + 2] = (b << 3) | (b >> 2); }
      else for (let k = 0; k < 4; k++) { const v = 255 - d[from + k]; const o = to + k * 4; if (k < unit) { rgba[o] = v; rgba[o + 1] = v; rgba[o + 2] = v; } }
    };
    for (let y = first; y < first + lines; y++) {
      const row = y * width * 4;
      // Greys of a width that is no multiple of four end past the line, where they are dropped.
      const end = Math.ceil(width / unit) * unit;
      let x = 0;
      const skip = () => { if (at >= d.length) throw new Error('A cut Animation frame'); x += (d[at++] - 1) * unit; };
      skip();
      for (;;) {
        if (at >= d.length) throw new Error('A cut Animation frame');
        const code = (d[at++] << 24) >> 24;
        if (code === -1) break;
        if (code === 0) { skip(); if (x < 0 || x > end) throw new Error('A damaged Animation frame'); continue; }
        const n = Math.abs(code);
        if (x < 0 || x + n * unit > end || at + (code < 0 ? bytes : n * bytes) > d.length) throw new Error('A damaged Animation frame');
        for (let i = 0; i < n; i++, x += unit) {
          if (unit > 1 && x + unit > width) { for (let k = 0; x + k < width; k++) { const v = 255 - d[at + (code < 0 ? 0 : i * bytes) + k]; const o = row + (x + k) * 4; rgba[o] = v; rgba[o + 1] = v; rgba[o + 2] = v; } }
          else put(row + x * 4, at + (code < 0 ? 0 : i * bytes));
        }
        at += code < 0 ? bytes : n * bytes;
      }
    }
  }
}
