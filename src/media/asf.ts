/**
 * What a Windows Media file (.wmv, .wma, .asf) holds, read from its header (0.4.0; Advanced Systems Format, as
 * Microsoft published it): so that a file no browser decodes is refused by the names of what is in it, not as an
 * unknown one. Nothing is played from here.
 */

export interface AsfStreams { video?: string; audio?: string; /** Locked by Windows Media DRM. */ locked?: true }

/** How much of a file is looked at. */
export const ASF_HEAD = 1 << 18;

const guid = (hex: string): number[] => hex.match(/../g)!.map((b) => parseInt(b, 16));
const HEADER = guid('3026b2758e66cf11a6d900aa0062ce6c');
const STREAM = guid('9107dcb7b7a9cf118ee600c00c205365');
const VIDEO = guid('c0ef19bc4d5bcf11a8fd00805f5c442b');
const AUDIO = guid('409e69f84d5bcf11a8fd00805f5c442b');
const ENCRYPTED = [guid('fbb3112223bdd211b4b700a0c955fc6e'), guid('14e68a292226174cb935dae07ee9289c')];

const VIDEO_NAMES: Readonly<Record<string, string>> = {
  WMV1: 'Windows Media Video 7', WMV2: 'Windows Media Video 8', WMV3: 'Windows Media Video 9', WMVA: 'Windows Media Video 9 Advanced Profile', WVC1: 'Windows Media Video 9 Advanced Profile (VC-1)',
  WMVP: 'Windows Media Video 9 Image', WVP2: 'Windows Media Video 9 Image v2', MSS1: 'Windows Media Screen 7', MSS2: 'Windows Media Screen 9', MP43: 'Microsoft MPEG-4 version 3', MP42: 'Microsoft MPEG-4 version 2', MP4S: 'MPEG-4 (Microsoft)', H264: 'H.264 (AVC)',
};
const AUDIO_NAMES: Readonly<Record<number, string>> = { 0x160: 'Windows Media Audio 1', 0x161: 'Windows Media Audio 2', 0x162: 'Windows Media Audio Professional', 0x163: 'Windows Media Audio Lossless', 0xa: 'Windows Media Audio Voice', 0x55: 'MP3', 0xff: 'AAC', 1: 'PCM' };

const at = (b: Uint8Array, i: number, g: readonly number[]): boolean => i >= 0 && i + g.length <= b.length && g.every((v, k) => b[i + k] === v);

export const isAsf = (head: Uint8Array): boolean => at(head, 0, HEADER);

/** The first picture and sound a header describes. `head`: the file's first `ASF_HEAD` bytes, or all of it. */
export function asfStreams(head: Uint8Array): AsfStreams {
  const out: AsfStreams = {};
  if (!isAsf(head) || head.length < 30) return out;
  const d = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const end = Math.min(head.length, d.getUint32(20, true) ? head.length : d.getUint32(16, true));
  // Streams are described in the header itself or inside its extension: looked for by their mark, wherever it is.
  for (let i = 30; i + 16 <= end; i++) {
    if (head[i] === ENCRYPTED[0][0] && at(head, i, ENCRYPTED[0])) out.locked = true;
    if (head[i] === ENCRYPTED[1][0] && at(head, i, ENCRYPTED[1])) out.locked = true;
    if (head[i] !== STREAM[0] || !at(head, i, STREAM)) continue;
    const data = i + 24 + 54;
    if (at(head, i + 24, VIDEO) && data + 31 <= end) {
      const code = String.fromCharCode(...head.subarray(data + 27, data + 31)).replace(/[^ -~]/g, '?');
      out.video ??= VIDEO_NAMES[code.toUpperCase()] ?? `"${code.trim()}" video`;
    } else if (at(head, i + 24, AUDIO) && data + 2 <= end) {
      const tag = d.getUint16(data, true);
      out.audio ??= AUDIO_NAMES[tag] ?? `sound of kind 0x${tag.toString(16)}`;
    }
  }
  return out;
}
