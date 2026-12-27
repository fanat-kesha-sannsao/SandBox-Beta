/**
 * 0.4.0's audio effects: Bitcrusher, Vocoder and Formant Filter, for what people used third-party VST
 * plug-ins for (`veg/compat.ts`). They are SandBox's own, made from how such effects work in general;
 * no plug-in was opened or run, none of their controls or presets is copied, and none was compared.
 *
 * As all effects with memory here, they run from silence over a stretch that is long enough
 * (`history040`), and what they count or draw by lot goes by the sample's place in the project, so a
 * sample never depends on how the sound was cut into blocks.
 */

import type { Call026 } from './audioFx026.ts';
import type { ParamDef, Params } from './params.ts';

export const AUDIO_KINDS_040 = ['bitcrusher', 'vocoder', 'formant-filter'] as const;
export type AudioKind040 = (typeof AUDIO_KINDS_040)[number];
export const isAudio040 = (k: string): k is AudioKind040 => (AUDIO_KINDS_040 as readonly string[]).includes(k);

const num = (id: string, label: string, min: number, max: number, digits: number, unit: string, help: string, group?: string): ParamDef =>
  ({ id, label, type: 'number', min, max, step: 10 ** -digits, digits, ...(unit ? { unit } : {}), help, ...(group ? { group } : {}) } as ParamDef);
const share = (id: string, label: string, help: string, group?: string): ParamDef => ({ id, label, type: 'number', min: 0, max: 1, step: 0.001, digits: 1, unit: '%', scale: 100, help, ...(group ? { group } : {}) } as ParamDef);
const choice = (id: string, label: string, options: readonly (readonly [string, string])[], help: string, group?: string): ParamDef => ({ id, label, type: 'choice', options: options.map(([value, l]) => ({ value, label: l })), help, ...(group ? { group } : {}) });

export const CARRIERS = [['saw', 'Sawtooth'], ['pulse', 'Pulse'], ['noise', 'Noise'], ['right', 'The right channel']] as const;
/** The voices the carrier plays: semitones above its note. */
export const CHORDS = [['one', 'One voice'], ['wide', 'Two voices, a little apart'], ['octave', 'With the octave below'], ['fifth', 'With the fifth'], ['major', 'Major chord'], ['minor', 'Minor chord']] as const;
const VOICES: Record<string, readonly number[]> = { one: [0], wide: [-0.08, 0.08], octave: [0, -12], fifth: [0, 7], major: [0, 4, 7], minor: [0, 3, 7] };
export const VOWELS = [['a', 'A (father)'], ['e', 'E (bed)'], ['i', 'I (see)'], ['o', 'O (more)'], ['u', 'U (boot)']] as const;
/** The first four formants of the vowels, Hz, and their levels, dB (a tenor's, rounded; common tables). */
const FORMANTS: Record<string, readonly (readonly [number, number])[]> = {
  a: [[650, 0], [1080, -6], [2650, -7], [2900, -8]], e: [[400, 0], [1700, -14], [2600, -12], [3200, -14]], i: [[290, 0], [1870, -15], [2800, -18], [3250, -20]],
  o: [[400, 0], [800, -10], [2600, -12], [2800, -12]], u: [[350, 0], [600, -20], [2700, -17], [2900, -14]],
};
export const MAX_VOCODER_BANDS = 48;

interface Info { name: string; category: string; description: string; params: ParamDef[]; defaults: Params; presets: { name: string; params: Params }[] }

export const AUDIO_INFO_040: Record<AudioKind040, Info> = {
  bitcrusher: {
    name: 'Bitcrusher', category: 'Distortion', description: 'The sound with fewer bits and fewer samples a second, as old samplers and games had it: rough steps, whistling reflections, a drive into the ceiling before it.',
    params: [
      num('drive', 'Drive', -24, 48, 1, 'dB', 'Gain into the converter; what passes full scale is cut off'), num('bits', 'Bits', 1, 16, 2, '', 'How fine the steps of level are; parts of a bit are possible'),
      num('rate', 'Sample rate', 100, 48000, 0, 'Hz', 'How often the level is taken; it holds in between'), { id: 'filter', label: 'Filter', type: 'bool', help: 'Takes away what the lower rate cannot carry, before and after: dull instead of whistling' },
      share('mix', 'Mix', 'Share of the crushed sound'), num('output', 'Output', -48, 24, 1, 'dB', 'Gain after it'),
    ],
    defaults: { drive: 0, bits: 8, rate: 11025, filter: false, mix: 1, output: 0 },
    presets: [{ name: 'Old sampler, 12 bit', params: { bits: 12, rate: 26040, filter: true } }, { name: 'Telephone', params: { bits: 8, rate: 8000, filter: true, drive: 6 } }, { name: 'Handheld game', params: { bits: 4, rate: 9000, drive: 6, output: -3 } },
      { name: 'One bit', params: { bits: 1, rate: 22050, drive: 24, output: -9 } }, { name: 'Whistling', params: { bits: 16, rate: 2500 } }, { name: 'A touch underneath', params: { bits: 6, rate: 6000, mix: 0.3 } }],
  },
  vocoder: {
    name: 'Vocoder', category: 'Special', description: 'Gives the sound of the event or track (the voice) to a carrier: an oscillator of its own playing a note or a chord, noise, or whatever plays on the right channel. Bands follow the voice\'s levels and open the same bands of the carrier.',
    params: [
      choice('carrier', 'Carrier', CARRIERS, 'What is made to speak. The right channel: the left one is the voice and the right one the carrier, as many vocoders take it', 'Carrier'), num('note', 'Note', 12, 96, 2, '', 'The oscillator\'s note: 60 is middle C (261.6 Hz); parts of a note are cents', 'Carrier'),
      choice('chord', 'Voices', CHORDS, 'What it plays above and below its note', 'Carrier'), share('noise', 'Noise', 'Noise mixed into the carrier: it carries S and T', 'Carrier'),
      num('bands', 'Bands', 4, MAX_VOCODER_BANDS, 0, '', 'More bands are easier to understand and cost more', 'Bands'), num('low', 'From', 50, 1000, 0, 'Hz', 'The lowest band\'s place', 'Bands'), num('high', 'To', 2000, 16000, 0, 'Hz', 'The highest band\'s place', 'Bands'),
      num('width', 'Width', 0.3, 3, 2, '', 'Of each band: 1 meets its neighbours, less rings, more blurs', 'Bands'), num('formant', 'Formant', -24, 24, 1, 'st', 'Moves the carrier\'s bands against the voice\'s: a smaller or larger mouth', 'Bands'),
      num('attack', 'Attack', 0.2, 100, 1, 'ms', 'How fast a band opens', 'Following'), num('release', 'Release', 2, 1000, 1, 'ms', 'How fast it closes', 'Following'),
      share('clear', 'Consonants', 'The voice\'s own sound above 5 kHz let through', 'Result'), share('mix', 'Mix', 'Share of the vocoder in the result', 'Result'), num('output', 'Output', -48, 24, 1, 'dB', 'Gain after it', 'Result'),
    ],
    defaults: { carrier: 'saw', note: 48, chord: 'wide', noise: 0.1, bands: 24, low: 120, high: 8000, width: 1, formant: 0, attack: 3, release: 30, clear: 0.15, mix: 1, output: 0 },
    presets: [{ name: 'Robot', params: { chord: 'one', note: 45, noise: 0.05, release: 15 } }, { name: 'Choir chord', params: { chord: 'major', note: 57, release: 90, width: 1.3 } }, { name: 'Dark lord', params: { note: 33, formant: -6, chord: 'octave' } },
      { name: 'Helium', params: { note: 60, formant: 8 } }, { name: 'Whisper', params: { carrier: 'noise', noise: 0, clear: 0.3 } }, { name: 'Few bands', params: { bands: 8, width: 0.8 } }, { name: 'Left speaks through right', params: { carrier: 'right', noise: 0.05 } }],
  },
  'formant-filter': {
    name: 'Formant Filter', category: 'Filter', description: 'A mouth for any sound: four peaks where a vowel has them, going over from one vowel to another by hand, by keyframes or by themselves.',
    params: [
      choice('from', 'Vowel', VOWELS, 'Where the movement starts'), choice('to', 'To vowel', VOWELS, 'Where it goes'), share('morph', 'Movement', 'How far it is from the first vowel to the second'),
      num('rate', 'Swing', 0, 30, 2, 'Hz', 'It goes there and back this many times a second, from Movement on; 0: it stays'), num('size', 'Size', -24, 24, 1, 'st', 'Moves all peaks: above 0 a smaller head'),
      num('sharpness', 'Sharpness', 1, 40, 1, '', 'How narrow the peaks are'), share('mix', 'Mix', 'Share of the filtered sound'), num('output', 'Output', -48, 24, 1, 'dB', 'Gain after it'),
    ],
    defaults: { from: 'a', to: 'u', morph: 0, rate: 0, size: 0, sharpness: 9, mix: 1, output: 0 },
    presets: [{ name: 'Yoy', params: { from: 'i', to: 'o', rate: 2 } }, { name: 'Wow', params: { from: 'u', to: 'a', rate: 4 } }, { name: 'Little creature', params: { from: 'e', to: 'i', rate: 7, size: 9 } }, { name: 'Giant', params: { from: 'o', size: -9 } }],
  },
};

const TAU = 2 * Math.PI;
/** Added and taken away again where a sound goes round, so that it ends at 0. */
const DUST = 1e-18;
const n = (v: unknown): number => Number(v);
const db = (v: number): number => 10 ** (v / 20);
const unit = (v: unknown): number => Math.max(0, Math.min(1, Number(v)));
const follow = (ms: number, sr: number): number => Math.exp(-1 / Math.max(1e-3, (sr * ms) / 1000));
const frac = (x: number): number => x - Math.floor(x);

/** A well-mixed number in −1…1 from a sample's number and a stream's. */
function noiseAt(i: number, stream: number): number {
  let x = (i ^ Math.imul(stream + 1, 0x9e3779b9)) >>> 0;
  x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15; x = Math.imul(x, 0x846ca68b); x ^= x >>> 16;
  return (x >>> 0) / 2147483648 - 1;
}

/** A corner rounded off where an oscillator jumps, `t` its phase and `d` its step: takes away most of what would fold back. */
const corner = (t: number, d: number): number => { if (t < d) { const x = t / d; return x + x - x * x - 1; } if (t > 1 - d) { const x = (t - 1) / d; return x * x + x + x + 1; } return 0; };
const sawAt = (t: number, d: number): number => 2 * t - 1 - corner(t, d);

/** Two poles and two zeros: coefficients shared, memory for `lanes` sounds. */
class Biquad {
  b0 = 0; b1 = 0; b2 = 0; a1 = 0; a2 = 0;
  private readonly m: Float64Array;
  constructor(lanes: number) { this.m = new Float64Array(lanes * 2); }
  /** A band-pass, 0 dB at its top, `q` its sharpness. */
  band(hz: number, q: number, sr: number): this {
    const w = TAU * Math.min(0.49, Math.max(1e-4, hz / sr));
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    this.b0 = alpha / a0; this.b1 = 0; this.b2 = -alpha / a0; this.a1 = (-2 * Math.cos(w)) / a0; this.a2 = (1 - alpha) / a0;
    return this;
  }
  pass(hz: number, high: boolean, q: number, sr: number): this {
    const w = TAU * Math.min(0.49, Math.max(1e-4, hz / sr));
    const [c, alpha] = [Math.cos(w), Math.sin(w) / (2 * q)];
    const a0 = 1 + alpha;
    const s = high ? 1 + c : 1 - c;
    this.b0 = s / 2 / a0; this.b1 = (high ? -s : s) / a0; this.b2 = s / 2 / a0; this.a1 = (-2 * c) / a0; this.a2 = (1 - alpha) / a0;
    return this;
  }
  run(x: number, lane: number): number {
    const { m } = this;
    const k = lane * 2;
    const y = this.b0 * x + m[k];
    m[k] = this.b1 * x - this.a1 * y + m[k + 1] + DUST - DUST;
    m[k + 1] = this.b2 * x - this.a2 * y + DUST - DUST;
    return y;
  }
}

/** Butterworth's two halves of a fourth-order filter. */
const HALVES = [0.5412, 1.3066] as const;

type Run = (c: Call026) => void;

const bitcrusher: Run = ({ sr, l, r, step, phase }) => {
  const rateOf = (q: Params) => Math.min(n(q.rate), sr);
  let ph = phase(rateOf);
  const held = [0, 0];
  let first = true;
  const filters = [0, 1, 2, 3].map(() => new Biquad(2));
  step((q, from, to) => {
    const [drive, mix, output] = [db(n(q.drive)), unit(q.mix), db(n(q.output))];
    const levels = 2 ** (Math.max(1, n(q.bits)) - 1);
    const d = rateOf(q) / sr;
    const smooth = q.filter === true && d < 1;
    if (smooth) for (let k = 0; k < 4; k++) filters[k].pass(0.45 * rateOf(q), false, HALVES[k % 2], sr);
    // One bit has two levels, up and down; more have steps on both sides of silence.
    const crush = levels <= 1 ? (x: number) => (x >= 0 ? 1 : -1) : (x: number) => Math.max(-1, Math.min(1, Math.round(Math.max(-1, Math.min(1, x)) * levels) / levels));
    for (let i = from; i < to; i++) {
      const dry = [l[i], r[i]];
      // (A little over: a step that falls on a sample falls there however the phase was rounded.)
      const take = d >= 1 || frac(ph + 1e-7) < d || first;
      for (let ch = 0; ch < 2; ch++) {
        let x = dry[ch] * drive;
        if (smooth) x = filters[1].run(filters[0].run(x, ch), ch);
        if (take) held[ch] = crush(x);
        let y = held[ch];
        if (smooth) y = filters[3].run(filters[2].run(y, ch), ch);
        (ch ? r : l)[i] = (dry[ch] + (y - dry[ch]) * mix) * output;
      }
      first = false;
      ph = frac(ph + d);
    }
  });
};

const vocoder: Run = ({ sr, start, l, r, step, phase, first }) => {
  const count = Math.max(4, Math.min(MAX_VOCODER_BANDS, Math.round(n(first.bands))));
  const hear = Array.from({ length: count * 2 }, () => new Biquad(2));
  const say = Array.from({ length: count * 2 }, () => new Biquad(2));
  const env = new Float64Array(count * 2);
  const hiss = [new Biquad(2), new Biquad(2)];
  const shifts = VOICES[String(first.chord)] ?? VOICES.one;
  const hzOf = (q: Params, k: number) => 440 * 2 ** ((n(q.note) + shifts[k] - 69) / 12);
  const ph = shifts.map((s, k) => frac(phase((q) => hzOf(q, k), `voice ${k}`) + 0.37 * k + (s ? 0.11 : 0)));
  const wide = shifts.length > 1;
  let key = '';
  let level = 1;
  step((q, from, to) => {
    const [mix, output, clear, noise] = [unit(q.mix), db(n(q.output)), unit(q.clear), unit(q.noise)];
    const [up, down] = [follow(n(q.attack), sr), follow(n(q.release), sr)];
    const carrier = String(q.carrier);
    const now = [q.low, q.high, q.width, q.formant].join();
    if (now !== key) {
      key = now;
      const lo = Math.max(20, Math.min(n(q.low), sr * 0.4));
      const hi = Math.max(lo * 1.5, Math.min(n(q.high), sr * 0.45));
      const apart = Math.log2(hi / lo) / (count - 1);
      const wideness = Math.max(0.02, apart * n(q.width));
      // The sharpness of a band this many octaves wide; two filters one after the other are 0.64 as wide as one.
      const sharp = Math.min(60, 0.64 / (2 * Math.sinh((Math.LN2 / 2) * wideness)));
      const move = 2 ** (n(q.formant) / 12);
      for (let b = 0; b < count; b++) {
        const hz = lo * 2 ** (apart * b);
        for (let k = 0; k < 2; k++) { hear[b * 2 + k].band(hz, sharp, sr); say[b * 2 + k].band(Math.min(hz * move, sr * 0.47), sharp, sr); }
      }
      // Narrow bands let little of a carrier through: made up for, so that more bands are not quieter.
      level = 5 * Math.sqrt(Math.max(1, sharp / 2));
    }
    for (const [k, f] of hiss.entries()) f.pass(5000, true, HALVES[k], sr);
    const steps = shifts.map((_, k) => hzOf(q, k) / sr);
    const voices = 1 / Math.sqrt(shifts.length);
    for (let i = from; i < to; i++) {
      const [x, y] = [l[i], r[i]];
      const outer = carrier === 'right';
      // The carrier: as loud as a full oscillator, with its noise.
      let [ca, cb] = [0, 0];
      if (outer) { ca = y; cb = y; } else if (carrier === 'noise') { ca = 1.5 * noiseAt(start + i, 1); cb = 1.5 * noiseAt(start + i, 2); } else {
        for (let k = 0; k < shifts.length; k++) {
          const t = ph[k];
          const d = steps[k];
          const o = (carrier === 'pulse' ? (sawAt(t, d) - sawAt(frac(t + 0.7), d)) * 0.8 : sawAt(t, d)) * 0.5 * voices;
          // Two voices lie to the sides, more stay in the middle.
          const side = wide && shifts.length === 2 ? (k ? 0.75 : 0.25) : 0.5;
          ca += o * 2 * (1 - side); cb += o * 2 * side;
          ph[k] = frac(t + d);
        }
      }
      if (noise > 0 && carrier !== 'noise') { ca += 0.5 * noise * noiseAt(start + i, 1); cb += 0.5 * noise * noiseAt(start + i, 2); }
      let [oa, ob] = [0, 0];
      for (let b = 0; b < count; b++) {
        const [f0, f1, g0, g1] = [hear[b * 2], hear[b * 2 + 1], say[b * 2], say[b * 2 + 1]];
        const va = Math.abs(f1.run(f0.run(x, 0), 0));
        const ea = (env[b * 2] = va + (env[b * 2] - va) * (va > env[b * 2] ? up : down) + DUST - DUST);
        // With an outer carrier there is one voice, on the left; else each side has its own.
        const vb = outer ? va : Math.abs(f1.run(f0.run(y, 1), 1));
        const eb = (env[b * 2 + 1] = vb + (env[b * 2 + 1] - vb) * (vb > env[b * 2 + 1] ? up : down) + DUST - DUST);
        oa += g1.run(g0.run(ca, 0), 0) * ea;
        ob += g1.run(g0.run(cb, 1), 1) * eb;
      }
      const [ha, hb] = [hiss[1].run(hiss[0].run(x, 0), 0), hiss[1].run(hiss[0].run(outer ? x : y, 1), 1)];
      l[i] = (x + (oa * level + ha * clear - x) * mix) * output;
      r[i] = (y + (ob * level + hb * clear - y) * mix) * output;
    }
  });
};

const formantFilter: Run = ({ sr, start, l, r, step, phase }) => {
  const peaks = [0, 1, 2, 3].map(() => new Biquad(2));
  const gains = [0, 0, 0, 0];
  let ph = phase((q) => n(q.rate));
  /** How often the peaks are moved, on the project's sample grid. */
  const GRID = 16;
  step((q, from, to) => {
    const a = FORMANTS[String(q.from)] ?? FORMANTS.a;
    const b = FORMANTS[String(q.to)] ?? FORMANTS.u;
    const [mix, output, rate, morph] = [unit(q.mix), 3 * db(n(q.output)), n(q.rate), unit(q.morph)];
    const move = 2 ** (n(q.size) / 12);
    for (let i = from; i < to; i++) {
      if (i === 0 || (start + i) % GRID === 0) {
        const t = rate > 0 ? 0.5 - 0.5 * Math.cos(TAU * (ph + morph / 2)) : morph;
        for (let k = 0; k < 4; k++) {
          const hz = a[k][0] * (b[k][0] / a[k][0]) ** t * move;
          peaks[k].band(Math.min(hz, sr * 0.45), n(q.sharpness), sr);
          gains[k] = db(a[k][1] + (b[k][1] - a[k][1]) * t);
        }
      }
      for (let ch = 0; ch < 2; ch++) {
        const buf = ch ? r : l;
        const x = buf[i];
        let y = 0;
        for (let k = 0; k < 4; k++) y += peaks[k].run(x, ch) * gains[k];
        buf[i] = x + (y * output - x) * mix;
      }
      ph = frac(ph + rate / sr);
    }
  });
};

const RUNS: Record<AudioKind040, Run> = { bitcrusher, vocoder, 'formant-filter': formantFilter };
export const run040 = (kind: AudioKind040, c: Call026): void => RUNS[kind](c);

/** Seconds of earlier sound an effect needs with settings `q`: until its filters, followers and the value it holds have forgotten it. */
export function history040(kind: AudioKind040, q: Params): number {
  switch (kind) {
    case 'bitcrusher': return 2 / Math.max(100, n(q.rate)) + (q.filter === true ? 12 / (0.45 * Math.max(100, n(q.rate))) : 0) + 0.002;
    case 'vocoder': {
      const apart = Math.log2(Math.max(1.5, n(q.high) / Math.max(20, n(q.low)))) / (Math.max(4, n(q.bands)) - 1);
      const sharp = Math.min(60, 0.64 / (2 * Math.sinh((Math.LN2 / 2) * Math.max(0.02, apart * n(q.width)))));
      const lowest = Math.max(20, n(q.low)) * Math.min(1, 2 ** (n(q.formant) / 12));
      return (11 * n(q.release)) / 1000 + (11 * sharp) / (Math.PI * lowest) + 0.05;
    }
    case 'formant-filter': return (11 * n(q.sharpness)) / (Math.PI * 290 * 2 ** (n(q.size) / 12)) + 0.02;
  }
}

/** Settings at which an effect changes nothing, and the parameters that decide it. */
export const NEUTRAL_040: Record<AudioKind040, { ids: string[]; at: (q: Params) => boolean }> = {
  bitcrusher: { ids: ['mix', 'output'], at: (q) => q.mix === 0 && q.output === 0 },
  vocoder: { ids: ['mix', 'output'], at: (q) => q.mix === 0 && q.output === 0 },
  'formant-filter': { ids: ['mix'], at: (q) => q.mix === 0 },
};
