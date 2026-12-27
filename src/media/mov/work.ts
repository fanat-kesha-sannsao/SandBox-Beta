/** One frame of a movie SandBox decodes itself, wherever it runs: in a worker, or in a test (0.4.0). */

import { AnimationDecoder } from './qtrle.ts';
import { decodePng } from './png.ts';

export type OwnFormat = 'prores' | 'qtrle' | 'png';
export interface FrameRequest {
  format: OwnFormat;
  data: Uint8Array;
  /** Animation only: which picture it changes (one per decoder), its size and depth, and whether it stands on its own. */
  session?: number;
  width?: number;
  height?: number;
  depth?: number;
  key?: boolean;
  /** ProRes only: the H.273 matrix number the file gives, for frames that give none. */
  matrix?: number;
  /** The color was multiplied by the alpha over white: it is made straight. */
  white?: boolean;
}
export interface DecodedFrame { width: number; height: number; rgba: Uint8Array<ArrayBuffer>; alpha: boolean; /** ProRes slices that did not decode. */ damaged?: number }
/** What the worker is asked and answers. */
export type WorkerRequest = { id: number; frame: FrameRequest } | { end: number };
export type WorkerAnswer = { id: number; frame: DecodedFrame } | { id: number; error: string };

interface ProRes { memory: WebAssembly.Memory; room(size: number): number; decode(size: number, matrix: number): number; pixels(): number; width(): number; height(): number; hasAlpha(): number }
const REASONS: Readonly<Record<number, string>> = { [-1]: 'Not a ProRes frame', [-2]: 'A damaged ProRes frame', [-3]: 'The picture is too large', [-4]: 'Not enough memory for the picture', [-5]: 'A newer kind of ProRes' };

export class FrameWorker {
  private readonly wasm: () => Promise<BufferSource>;
  private prores: Promise<ProRes> | null = null;
  private pictures = new Map<number, AnimationDecoder>();

  constructor(wasm: () => Promise<BufferSource>) { this.wasm = wasm; }

  async decode(r: FrameRequest): Promise<DecodedFrame> {
    const out = r.format === 'prores' ? await this.proresFrame(r) : r.format === 'png' ? await this.pngFrame(r) : this.animationFrame(r);
    if (r.white) unwhite(out.rgba);
    return out;
  }

  /** Forgets an Animation decoder's picture. */
  end(session: number): void { this.pictures.delete(session); }

  private async proresFrame(r: FrameRequest): Promise<DecodedFrame> {
    this.prores ??= this.wasm().then((b) => WebAssembly.instantiate(b, {})).then((m) => (m as WebAssembly.WebAssemblyInstantiatedSource).instance.exports as unknown as ProRes);
    let x: ProRes;
    // One failed download is not the last word.
    try { x = await this.prores; } catch (e) { this.prores = null; throw e; }
    const at = x.room(r.data.length);
    if (!at) throw new Error(REASONS[-4]);
    new Uint8Array(x.memory.buffer).set(r.data, at);
    const status = x.decode(r.data.length, r.matrix ?? 0);
    if (status < 0) throw new Error(REASONS[status] ?? REASONS[-2]);
    const width = x.width(), height = x.height();
    return { width, height, alpha: !!x.hasAlpha(), rgba: new Uint8Array(x.memory.buffer).slice(x.pixels(), x.pixels() + width * height * 4), ...(status ? { damaged: status } : {}) };
  }

  private async pngFrame(r: FrameRequest): Promise<DecodedFrame> { const p = await decodePng(r.data); return { ...p, rgba: p.rgba as Uint8Array<ArrayBuffer> }; }

  private animationFrame(r: FrameRequest): DecodedFrame {
    const id = r.session ?? 0;
    let p = this.pictures.get(id);
    if (!p) this.pictures.set(id, (p = new AnimationDecoder(r.width!, r.height!, r.depth!)));
    if (r.key) p.reset();
    p.decode(r.data);
    return { width: r.width!, height: r.height!, alpha: r.depth === 32, rgba: p.rgba.slice() };
  }
}

/** Colors mixed with white by their alpha, as straight ones. */
export function unwhite(rgba: Uint8Array): void {
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a === 255) continue;
    for (let c = 0; c < 3; c++) rgba[i + c] = a ? Math.max(0, Math.min(255, Math.round(((rgba[i + c] - (255 - a)) * 255) / a))) : 0;
  }
}
