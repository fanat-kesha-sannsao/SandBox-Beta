/**
 * 0.4.0's video effects at work, as lists of passes in the form of 0.2.6's (`effects026.ts`, which
 * joins them to its own): `plan040` works the numbers of a pass out, `RUN_040` is each pass's CPU
 * reference, `render/shaders040.ts` its shader. What the arithmetic rests on: `effects040Info.ts`.
 *
 * Pictures are premultiplied RGBA in 0..1; positions are frame pixels from the top left.
 */

import { sampleOver } from './effects025.ts';
import { hash3 } from './effects024.ts';
import type { Pass026 } from './effects026.ts';
import type { Picture, RGBA } from './effects.ts';
import { MAX_SCRATCHES, WARP_SOURCES, type Kind040 } from './effects040Info.ts';
import type { Params } from './params.ts';

/** Readings of one smearing pass; two passes one after the other read its square. */
export const SWEEP = 16;
/** Most specks of dust in a frame. */
const MAX_DUST = 14;

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const vec = (v: unknown, n: number, d: number): number[] => (Array.isArray(v) && v.length >= n ? v.map((x) => num(x)) : new Array(n).fill(d));
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const mod = (a: number, n: number) => a - n * Math.floor(a / n);
const rad = (d: number) => (d * Math.PI) / 180;
const NONE: RGBA = [0, 0, 0, 0];

/** Smooth noise along a line, −1 to 1: a hashed value at every whole place, eased between. */
const line = (x: number, a: number, b: number) => { const i = Math.floor(x); const t = x - i; const u = 2 * hash3(i, a, b) - 1; const v = 2 * hash3(i + 1, a, b) - 1; return u + (v - u) * t * t * (3 - 2 * t); };

/** How strongly an exponent follows the tint: 2 to this power between a channel the tint is full of and one it has none of. */
const TINT_REACH = 1.81;
/** The mean of the grain at full strength, and how far it spreads. */
const GRAIN = [0.5625, 0.144] as const;
/** How far a whole Gate weave moves a frame: ten lines of 1080 to each side. */
const WEAVE = 10 / 1080;

/** Film Look's scratches and dust in a frame: rows of x, y, half width (or radius), kind (1 scratch, 2 speck) and value, strength, two spare. */
function filmMarks040(q: Params, w: number, h: number, time: number, frame: number): number[] {
  const out: number[] = [];
  const n = Math.min(MAX_SCRATCHES, Math.max(0, Math.round(num(q.scratches))));
  const strength = clamp01(num(q.scratchStrength));
  if (strength > 0) for (let i = 0; i < n; i++) {
    // A scratch keeps its place on the film and wanders a little; it is there for a while, then not.
    if (hash3(i, 9, Math.floor(time * 1.3 + 10 * hash3(i, 8, 1))) < 0.3) continue;
    const x = (hash3(i, 11, 1) + 0.006 * line(time * 1.2, i, 12)) * w;
    out.push(x, 0, (h / 1080) * (0.5 + 0.35 * hash3(i, 13, 1)), 1, hash3(i, 14, 1) < 0.65 ? 1 : 0, strength * (0.35 + 0.65 * hash3(i, 15, frame)), 0, 0);
  }
  const dust = clamp01(num(q.dust));
  for (let i = 0; i < Math.round(dust * MAX_DUST); i++) {
    const u = (k: number) => hash3(i * 8 + k, 21, frame);
    out.push(u(0) * w, u(1) * h, (h / 1080) * (1.2 + 7 * u(2) ** 4), 2, u(3) < 0.35 ? 1 : 0, 0.45 + 0.5 * u(4), 0, 0);
  }
  return out;
}

/** Whether Film Look changes any color, apart from its wear. */
function filmNumbers(q: Params): number[] {
  const amount = clamp01(num(q.filterAmount));
  const filter = vec(q.filter, 3, 1).slice(0, 3).map((c) => 1 + (clamp01(c) - 1) * amount);
  const tint = vec(q.tint, 3, 1).slice(0, 3).map(clamp01);
  const reach = TINT_REACH * clamp01(num(q.tintAmount));
  const contrast = Math.max(0.01, num(q.contrast, 1));
  return [...filter, num(q.saturation, 1), num(q.exposure, 1), num(q.lift), ...tint.map((c) => contrast * 2 ** (reach * (1 - c)))];
}

export function plan040(kind: Kind040, q: Params, w: number, h: number): Pass026[] {
  const time = num(q.time);
  const fps = Math.max(1, num(q.fps, 30));
  const frame = Math.floor(time * fps + 1e-4);
  /** Smearing in two passes (the first fine, the second coarse) and what is mixed into the picture. */
  const sweep = (mode: number, fine: number[], coarse: number[], blend: number): Pass026[] => [{ run: 'sweep', from: [0], p: [mode, 1, ...fine] }, { run: 'sweep', from: [1, 0], p: [mode, clamp01(blend), ...coarse] }];
  const at = vec(q.center, 2, 0.5);
  switch (kind) {
    case 'film-look': {
      const p = filmNumbers(q);
      const grain = clamp01(num(q.grain));
      const weave = Math.max(0, num(q.weave)) * WEAVE * h;
      const marks = filmMarks040(q, w, h, time, frame);
      const light = 1 + clamp01(num(q.flicker)) * 0.5 * (2 * hash3(frame, 31, 1) - 1);
      if (p.slice(0, 5).every((v) => v === 1) && p[5] === 0 && p.slice(6).every((v) => v === 1) && !grain && !weave && !marks.length && light === 1) return [];
      const u = (k: number) => 2 * hash3(frame, k, 1) - 1;
      p[4] *= light;
      return [{ run: 'filmlook', from: [0], p: [...p, weave * u(32), weave * u(33), grain * GRAIN[0], grain * GRAIN[1], Math.max(1, (num(q.grainSize, 2) * h) / 1080), mod(frame, 65536), marks.length / 8], table: Float32Array.from(marks.length ? marks : [0, 0, 0, 0]) }];
    }
    case 'zoom-blur': {
      const [reach, blend] = [Math.min(1, num(q.amount)), num(q.blend, 1)];
      if (!reach || blend <= 0) return [];
      const c = [at[0] * w, at[1] * h];
      return sweep(0, [...c, reach / SWEEP], [...c, reach], blend);
    }
    case 'spin-blur': {
      const [arc, blend] = [rad(num(q.angle)), num(q.blend, 1)];
      if (!arc || blend <= 0) return [];
      const c = [at[0] * w, at[1] * h];
      return sweep(1, [...c, arc / SWEEP], [...c, arc], blend);
    }
    case 'motion-blur': {
      const [l, blend, a] = [num(q.length) * w, num(q.blend, 1), rad(num(q.angle))];
      if (!l || blend <= 0) return [];
      const d = [Math.cos(a) * l, -Math.sin(a) * l];
      return sweep(2, [d[0] / SWEEP, d[1] / SWEEP, 0], [...d, 0], blend);
    }
    case 'dream-glow': {
      const amount = num(q.amount);
      if (amount <= 0) return [];
      const s = Math.max(0.6, clamp01(num(q.softness)) * 0.06 * h);
      return [{ run: 'blur', from: [0], p: [s, s, 1] }, { run: 'softlight', from: [0, 1], p: [...vec(q.color, 3, 1).slice(0, 3).map(clamp01), amount] }];
    }
    case 'warp': {
      const [x, y] = [num(q.amountX) * w, num(q.amountY) * w];
      if (!x && !y) return [];
      const s = clamp01(num(q.smoothness)) ** 2 * 0.05 * w;
      const source = (v: unknown) => Math.max(0, WARP_SOURCES.findIndex(([k]) => k === v));
      const p = [x, y, num(q.neutralX, 0.5), num(q.neutralY, 0.5), source(q.sourceX), source(q.sourceY)];
      return s > 0.6 ? [{ run: 'blur', from: [0], p: [s, s, 1] }, { run: 'selfwarp', from: [0, 1], p }] : [{ run: 'selfwarp', from: [0, 0], p }];
    }
    case 'ripple': {
      const a = num(q.amount) * h;
      return a ? [{ run: 'rings', from: [0], p: [at[0] * w, at[1] * h, a, (2 * Math.PI) / (Math.max(0.01, num(q.length, 0.12)) * h), 2 * Math.PI * mod(num(q.phase) - num(q.speed) * time, 1), num(q.decay) / h] }] : [];
    }
    case 'earthquake': {
      const u = (k: number) => 2 * hash3(frame, k, 5) - 1;
      const thrown = hash3(frame, 40, 5) < num(q.rate, 1) ? 1 : 0;
      const [x, y, a] = [thrown * num(q.horizontal) * 0.1 * w * u(41), thrown * num(q.vertical) * 0.1 * h * u(42), thrown * rad(num(q.turn)) * u(43)];
      const k = 1 / (1 + Math.max(0, num(q.cover)));
      if (!x && !y && !a && k === 1) return [];
      // Output pixels to picture pixels: turned and enlarged about the middle, then moved.
      return [{ run: 'placed', from: [0], p: [Math.cos(a) * k, Math.sin(a) * k, -Math.sin(a) * k, Math.cos(a) * k, w / 2, h / 2, x, y] }];
    }
    case 'shear-energy': {
      const [x, y, blend] = [num(q.across) * 0.25 * w, num(q.down) * 0.25 * h, clamp01(num(q.blend, 1))];
      if ((!x && !y) || !blend) return [];
      const step = time * num(q.speed);
      return [{ run: 'shear', from: [0], p: [x, y, Math.max(1, num(q.size, 0.08) * h), clamp01(num(q.blur)), Math.floor(step), step - Math.floor(step), blend] }];
    }
  }
}

interface Ctx { in: Picture[]; p: number[]; t: Float32Array; w: number; h: number; img: Picture }
type Fn = (c: Ctx, x: number, y: number) => ArrayLike<number>;

const own = (c: Ctx, x: number, y: number, k = 0): RGBA => { const i = (Math.floor(y) * c.w + Math.floor(x)) * 4; const p = c.in[k].px; return [p[i], p[i + 1], p[i + 2], p[i + 3]]; };
const luma = (c: ArrayLike<number>) => 0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2];

/** Two rows of bands, each at a smooth random pull that changes with time: 0.7 of wide ones and 0.3 of narrow ones. */
const pull = (v: number, p: ArrayLike<number>, axis: number) => {
  const a = 0.7 * line(v / p[2], axis, p[4]) + 0.3 * line((3.1 * v) / p[2], axis + 2, p[4]);
  const b = 0.7 * line(v / p[2], axis, p[4] + 1) + 0.3 * line((3.1 * v) / p[2], axis + 2, p[4] + 1);
  return a + (b - a) * p[5] * p[5] * (3 - 2 * p[5]);
};

export const RUN_040: Record<string, Fn> = {
  filmlook: (c, x, y) => {
    const { p, t } = c;
    const s = sampleOver(c.in[0], x + p[9], y + p[10], NONE);
    if (s[3] <= 1e-6) return NONE;
    const v = [0, 1, 2].map((i) => (s[i] / s[3]) * p[i]);
    const g = luma(v);
    // The grain is light laid over the picture: it shows most in the dark parts.
    const [gx, gy] = [x / p[13], y / p[13]];
    const [i, j] = [Math.floor(gx), Math.floor(gy)];
    const [fx, fy] = [gx - i, gy - j];
    const cell = (a: number, b: number) => hash3(i + a, j + b, p[14]) + hash3(i + a, j + b, p[14] + 65536) + hash3(i + a, j + b, p[14] + 131072) - 1.5;
    let n = 0;
    if (p[11] > 0) {
      const top = cell(0, 0) + (cell(1, 0) - cell(0, 0)) * fx;
      const low = cell(0, 1) + (cell(1, 1) - cell(0, 1)) * fx;
      // Three even numbers spread 0.5, and what is mixed between four cells two thirds of that.
      n = clamp01(p[11] + p[12] * 3 * (top + (low - top) * fy));
    }
    let o = v.map((a, k) => { const e = clamp01((g + (a - g) * p[3]) * p[4] + p[5]) ** p[6 + k]; return 1 - (1 - e) * (1 - n); });
    for (let k = 0; k < p[15]; k++) {
      const m = t.subarray(k * 8, k * 8 + 8);
      const d = m[3] === 1 ? Math.abs(x - m[0]) : Math.hypot(x - m[0], y - m[1]);
      const cover = clamp01(m[2] + 0.5 - d) * m[5];
      o = o.map((a) => a + (m[4] - a) * cover);
    }
    return [clamp01(o[0]) * s[3], clamp01(o[1]) * s[3], clamp01(o[2]) * s[3], s[3]];
  },
  sweep: (c, x, y) => {
    const { p } = c;
    const a = [0, 0, 0, 0];
    for (let k = 0; k < SWEEP; k++) {
      const t = (k + 0.5) / SWEEP;
      let q: [number, number];
      if (p[0] === 0) { const s = 1 - p[4] * t; q = [p[2] + (x - p[2]) * s, p[3] + (y - p[3]) * s]; } else if (p[0] === 1) {
        const r = p[4] * (t - 0.5);
        const [dx, dy] = [x - p[2], y - p[3]];
        q = [p[2] + Math.cos(r) * dx - Math.sin(r) * dy, p[3] + Math.sin(r) * dx + Math.cos(r) * dy];
      } else q = [x + p[2] * (t - 0.5), y + p[3] * (t - 0.5)];
      const s = sampleOver(c.in[0], q[0], q[1], NONE);
      for (let i = 0; i < 4; i++) a[i] += s[i] / SWEEP;
    }
    if (p[1] >= 1) return a;
    const o = own(c, x, y, 1);
    return a.map((v, i) => o[i] + (v - o[i]) * p[1]);
  },
  softlight: (c, x, y) => {
    const { p } = c;
    const o = own(c, x, y);
    const b = own(c, x, y, 1);
    return [0, 1, 2].map((i) => { const l = b[i] * p[i]; const lit = o[3] > 0 ? o[i] + l - (o[i] * l) / o[3] : 0; return Math.min(o[3], Math.max(0, o[i] + (lit - o[i]) * p[3])); }).concat(o[3]);
  },
  selfwarp: (c, x, y) => {
    const { p } = c;
    const m = own(c, x, y, 1);
    const value = (k: number) => (k === 3 ? luma(m) : m[k]);
    return sampleOver(c.in[0], x + p[0] * (value(p[4]) - p[2]), y + p[1] * (value(p[5]) - p[3]), NONE);
  },
  rings: (c, x, y) => {
    const { p } = c;
    const [dx, dy] = [x - p[0], y - p[1]];
    const r = Math.hypot(dx, dy);
    if (r < 1e-3) return sampleOver(c.in[0], x, y, NONE);
    const d = (p[2] * Math.sin(p[3] * r + p[4]) * Math.exp(-p[5] * r)) / r;
    return sampleOver(c.in[0], x + dx * d, y + dy * d, NONE);
  },
  placed: (c, x, y) => {
    const { p } = c;
    const [dx, dy] = [x - p[4] - p[6], y - p[5] - p[7]];
    return sampleOver(c.in[0], p[4] + p[0] * dx + p[1] * dy, p[5] + p[2] * dx + p[3] * dy, NONE);
  },
  shear: (c, x, y) => {
    const { p } = c;
    const [dx, dy] = [p[0] * pull(y, p, 50), p[1] * pull(x, p, 51)];
    const a = [0, 0, 0, 0];
    for (let k = 0; k < SWEEP; k++) {
      const t = 1 - p[3] * ((k + 0.5) / SWEEP);
      const s = sampleOver(c.in[0], x + dx * t, y, NONE);
      const u = sampleOver(c.in[0], x, y + dy * t, NONE);
      for (let i = 0; i < 4; i++) a[i] += (s[i] + u[i]) / (2 * SWEEP);
    }
    const o = own(c, x, y);
    return a.map((v, i) => o[i] + (v - o[i]) * p[6]);
  },
};
