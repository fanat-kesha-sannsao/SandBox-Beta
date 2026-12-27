/**
 * Movies SandBox decodes itself, because browsers do not (0.4.0): ProRes, QuickTime Animation and PNG movies, with
 * their transparency. They take Mediabunny's place for a decoder only (`registerDecoder`): the file is read, seeked
 * and timed as every other, and the frames go the same way through previews, thumbnails and renders. Each frame is
 * decoded in a worker, several at once where they do not depend on each other. Nothing here runs, and no worker is
 * started, until such a file is opened.
 */

import { CustomVideoDecoder, InputVideoTrack, VideoSample, registerDecoder, type EncodedPacket, type VideoCodec } from 'mediabunny';
import type { DecodedFrame, FrameRequest, OwnFormat, WorkerAnswer, WorkerRequest } from './work.ts';
import { ANIMATION_DEPTHS } from './qtrle.ts';
import type { PictureDescription } from './boxes.ts';

/** A worker with nothing to do for this long is closed, and its memory with it. */
const IDLE_MS = 20_000;

interface Hand { worker: Worker; busy: number; idle: ReturnType<typeof setTimeout> | 0; waiting: Map<number, { resolve: (f: DecodedFrame) => void; reject: (e: Error) => void }> }

/** The workers, at most four and one fewer than the computer's processors. */
class Hands {
  private hands: Hand[] = [];
  private ids = 0;
  /** Which worker holds an Animation decoder's picture. */
  private pinned = new Map<number, Hand>();

  readonly limit = Math.max(1, Math.min(4, (globalThis.navigator?.hardwareConcurrency ?? 2) - 1));

  private hire(): Hand {
    const worker = new Worker(new URL('./decodeWorker.ts', import.meta.url), { type: 'module' });
    const hand: Hand = { worker, busy: 0, idle: 0, waiting: new Map() };
    worker.onmessage = ({ data }: MessageEvent<WorkerAnswer>) => {
      const w = hand.waiting.get(data.id);
      hand.waiting.delete(data.id);
      this.rest(hand);
      if ('frame' in data) w?.resolve(data.frame); else w?.reject(new Error(data.error));
    };
    worker.onerror = (e) => { e.preventDefault?.(); this.dismiss(hand, new Error('The frame decoder stopped')); };
    this.hands.push(hand);
    return hand;
  }

  private rest(hand: Hand): void {
    hand.busy = hand.waiting.size;
    if (hand.busy || [...this.pinned.values()].includes(hand)) return;
    if (hand.idle) clearTimeout(hand.idle);
    hand.idle = setTimeout(() => { if (!hand.waiting.size && ![...this.pinned.values()].includes(hand)) this.dismiss(hand, new Error('closed')); }, IDLE_MS);
  }

  private dismiss(hand: Hand, why: Error): void {
    hand.worker.terminate();
    if (hand.idle) clearTimeout(hand.idle);
    this.hands = this.hands.filter((h) => h !== hand);
    for (const [s, h] of this.pinned) if (h === hand) this.pinned.delete(s);
    for (const w of hand.waiting.values()) w.reject(why);
    hand.waiting.clear();
  }

  run(frame: FrameRequest): Promise<DecodedFrame> {
    const pinned = frame.session !== undefined ? this.pinned.get(frame.session) : undefined;
    const free = this.hands.reduce<Hand | null>((a, h) => (!a || h.busy < a.busy ? h : a), null);
    const hand = pinned ?? (free && (free.busy === 0 || this.hands.length >= this.limit) ? free : this.hire());
    if (frame.session !== undefined) this.pinned.set(frame.session, hand);
    if (hand.idle) { clearTimeout(hand.idle); hand.idle = 0; }
    const id = ++this.ids;
    return new Promise((resolve, reject) => {
      hand.waiting.set(id, { resolve, reject });
      hand.busy = hand.waiting.size;
      hand.worker.postMessage({ id, frame } satisfies WorkerRequest, [frame.data.buffer as ArrayBuffer]);
    });
  }

  end(session: number): void {
    const hand = this.pinned.get(session);
    if (!hand) return;
    this.pinned.delete(session);
    hand.worker.postMessage({ end: session } satisfies WorkerRequest);
    this.rest(hand);
  }
}
let hands: Hands | null = null;
const crew = (): Hands => (hands ??= new Hands());

/** The codec strings of tracks SandBox decodes itself; the depth and the matte follow Animation's and PNG's. */
const OWN = /^(?:(ap4[hx]|ap(?:co|cs|cn|ch))|sandbox\.(rle|png)\.(\d+))(\.white)?$/;
const MATRICES: Readonly<Record<string, number>> = { bt709: 1, bt470bg: 5, smpte170m: 6, 'bt2020-ncl': 9 };
let sessions = 0;

class OwnDecoder extends CustomVideoDecoder {
  private session = 0;
  private request: Omit<FrameRequest, 'data'> = { format: 'prores' };
  private pending = 0;
  private emitted: Promise<unknown> = Promise.resolve();
  private freed: (() => void) | null = null;
  private closed = false;
  private failed = false;

  static override supports(codec: VideoCodec, config: VideoDecoderConfig): boolean { return codec === 'prores' && OWN.test(config.codec) && typeof Worker !== 'undefined'; }

  init(): void {
    const m = OWN.exec(this.config.codec)!;
    const format: OwnFormat = m[1] ? 'prores' : m[2] === 'png' ? 'png' : 'qtrle';
    this.request = { format, ...(m[4] ? { white: true } : {}) };
    if (format === 'prores') this.request.matrix = MATRICES[this.config.colorSpace?.matrix ?? ''] ?? 0;
    if (format === 'qtrle') { this.session = ++sessions; Object.assign(this.request, { session: this.session, width: this.config.codedWidth, height: this.config.codedHeight, depth: Number(m[3]) }); }
  }

  async decode(packet: EncodedPacket): Promise<void> {
    if (this.closed || this.failed) return;
    this.pending++;
    const work = crew().run({ ...this.request, data: packet.data.slice(), ...(this.session ? { key: packet.type === 'key' } : {}) });
    work.catch(() => {});
    this.emitted = this.emitted.then(async () => {
      try {
        const f = await work;
        if (this.closed || this.failed) return;
        // A picture with parts missing is none: a render stops and names the time, the preview goes on without it.
        if (f.damaged) throw new Error(`a damaged ProRes frame: ${f.damaged} of its parts do not decode`);
        const { displayAspectWidth: w, displayAspectHeight: h } = this.config;
        this.onSample(new VideoSample(f.rgba, { format: 'RGBA', codedWidth: f.width, codedHeight: f.height, timestamp: packet.timestamp, duration: packet.duration, ...(w && h ? { displayWidth: w, displayHeight: h } : {}) }));
      } catch (e) {
        if (!this.closed && !this.failed) { this.failed = true; this.onError(e); }
      } finally {
        this.pending--;
        this.freed?.();
      }
    });
    // The next packet is taken once a worker can take it.
    const most = this.session ? 2 : crew().limit;
    while (this.pending >= most && !this.closed && !this.failed) await new Promise<void>((r) => { this.freed = r; });
  }

  async flush(): Promise<void> { await this.emitted; }

  close(): void {
    this.closed = true;
    this.freed?.();
    if (this.session) crew().end(this.session);
  }
}
let registered = false;
function register(): void { if (!registered) { registered = true; registerDecoder(OwnDecoder); } }

/** A track Mediabunny reads and names no codec for, given one of SandBox's. */
class OwnTrack extends InputVideoTrack {
  constructor(of: InputVideoTrack, codec: string) {
    // Mediabunny keeps the reading of a track in its `_backing`; everything not said here is asked of it.
    const backing = Object.create((of as unknown as { _backing: object })._backing) as Record<string, unknown>;
    backing.getCodec = () => 'prores';
    backing.getHasOnlyKeyPackets = async () => codec.startsWith('sandbox.png');
    const config = (async (): Promise<VideoDecoderConfig> => {
      const [codedWidth, codedHeight, w, h] = await Promise.all([of.getCodedWidth(), of.getCodedHeight(), of.getSquarePixelWidth(), of.getSquarePixelHeight()]);
      return { codec, codedWidth, codedHeight, colorSpace: { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'rgb', fullRange: true }, ...(w !== codedWidth || h !== codedHeight ? { displayAspectWidth: w, displayAspectHeight: h } : {}) };
    })();
    config.catch(() => {});
    backing.getDecoderConfig = () => config;
    // @ts-expect-error The constructor is Mediabunny's own.
    super(of.input, backing);
  }
  override async determinePacketType(packet: EncodedPacket) { return packet.type; }
}

export interface OwnPicture {
  track: InputVideoTrack;
  /** The codec's name for the project file. */
  codec: string;
  /** It has transparency by its depth; for ProRes and PNG the first frame says (`frameAlpha`). */
  alpha: boolean;
}

/** The track as SandBox decodes it, for a description it can; null for the others, with why where that helps. */
export function ownPicture(track: InputVideoTrack, d: PictureDescription | undefined): OwnPicture | { problem: string } | null {
  if (track.codec === 'prores') { register(); return { track, codec: 'prores', alpha: false }; }
  if (track.codec || !d) return null;
  const white = d.alpha === 'premultiplied-white' && d.depth === 32 ? '.white' : '';
  if (d.format === 'rle ') {
    if (!ANIMATION_DEPTHS.includes(d.depth)) return { problem: `QuickTime Animation with ${d.depth > 32 ? `${2 ** (d.depth - 32)} greys` : `${2 ** d.depth} colors`}` };
    register();
    return { track: new OwnTrack(track, `sandbox.rle.${d.depth}${white}`), codec: 'qtrle', alpha: d.depth === 32 };
  }
  if (d.format === 'png ') { register(); return { track: new OwnTrack(track, `sandbox.png.${d.depth}${white}`), codec: 'png', alpha: false }; }
  return null;
}

/** Whether a ProRes or PNG frame has alpha, as its header says: a 4444 movie may have none, and a PNG movie's stated depth is not to be relied on. */
export function frameAlpha(codec: string, frame: Uint8Array): boolean {
  if (frame.length <= 25) return false;
  if (codec === 'prores') return (frame[25] & 15) === 1 || (frame[25] & 15) === 2;
  if (codec !== 'png') return false;
  if (frame[25] === 4 || frame[25] === 6) return true;
  // Pictures without an alpha channel may name clear colors, before their data.
  const d = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
  for (let at = 8; at + 12 <= frame.length;) {
    const type = String.fromCharCode(frame[at + 4], frame[at + 5], frame[at + 6], frame[at + 7]);
    if (type === 'tRNS') return true;
    if (type === 'IDAT') return false;
    at += 12 + d.getUint32(at);
  }
  return false;
}
