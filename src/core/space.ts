/**
 * 3D Source Alpha (0.4.0): a video track's picture, or a compositing parent's whole group, on a plane in
 * space, moved, sized and turned about three axes, keyframed in project time, seen by one fixed camera.
 *
 * **Space.** Project pixels from the middle of the frame: x to the right, y up, z away from the viewer. A
 * plane at rest lies at z = 0, faces the camera and fills the frame exactly: it is drawn as in 2D. As in 2D
 * (`motion.ts`) the box is stored in parts of the frame, so a project's size may change: x and width of its
 * width; y, z, height and depth of its height.
 *
 * **Camera.** On the z axis in front of the frame, with a vertical field of view of 50°, so it stands
 * 0.5 / tan 25° = 1.0723 frame heights before z = 0. Two readings of VEGAS agree on it: a published script
 * that keeps a track's size on screen while it moves back uses 193/180 = 1.0722 heights, and VEGAS's own
 * Perspective view of a box 36 deep, at half its zoom, shows the front 336 and the back 328 pixels wide
 * where this camera gives 335.5 and 327.8 (docs/veg-format.md, 0.4.0).
 *
 * **The box.** A point of the picture (or of the group) goes through, in this order:
 *
 *   1. its size: across `w`, up `h`, and for a group's children also in depth `d` against `DEFAULT_DEPTH`;
 *   2. `orientation` (ox, oy, oz): how the box stands, about its own middle;
 *   3. `rotation` (rx, ry, rz) about the point (px, py, pz) from its middle;
 *   4. its position.
 *
 * Both turn about x first, then y, then z, by the right hand: x tips the top toward the viewer, y takes the
 * right edge away, z turns counterclockwise. They differ in how they get from one key to the next. An
 * orientation takes the shortest way between two ways of standing. A rotation counts: 0 to 720 turns twice.
 *
 * A picture is flat, so its depth changes nothing of its own; it scales how far a group's children are apart.
 * A negative width, height or depth mirrors.
 *
 * **What meets what.** 3D tracks next to one another in the track list share one space: they are ordered pixel
 * by pixel and cut through each other. A 2D track between them is a barrier: what is below it is finished as a
 * picture first. A parent whose Parent Composite Mode is 3D takes part with its whole group, moved by its Parent
 * Motion, and in it a 2D track lies at depth 0 (`sceneOf`). These are the two rules and the examples of
 * VEGAS's manual ("3D compositing").
 */

import type { KeyBase } from './anim.ts';
import { evaluate, insertKey, updateKeyAt } from './anim.ts';
import { segmentAt } from './motion.ts';
import { wayAt } from './pancrop.ts';
import type { Ticks } from './time.ts';

export interface SpaceBox {
  x: number; y: number; z: number;
  w: number; h: number; d: number;
  ox: number; oy: number; oz: number;
  rx: number; ry: number; rz: number;
  px: number; py: number; pz: number;
}

export interface SpaceKey extends KeyBase, SpaceBox {
  /** 0 to 100: how much the way of the position curves through this key instead of turning a corner. */
  smoothness?: number;
}

/** Sorted by time, at least one; a single key is static. Project time. */
export interface SpaceMotion { keys: SpaceKey[] }

/** VEGAS's untouched box: 36 deep in a frame 720 high. */
export const DEFAULT_DEPTH = 0.05;
export const SPACE_FIELDS = ['x', 'y', 'z', 'w', 'h', 'd', 'ox', 'oy', 'oz', 'rx', 'ry', 'rz', 'px', 'py', 'pz'] as const;
export type SpaceField = (typeof SPACE_FIELDS)[number];
export const IDENTITY_SPACE: SpaceBox = { x: 0, y: 0, z: 0, w: 1, h: 1, d: DEFAULT_DEPTH, ox: 0, oy: 0, oz: 0, rx: 0, ry: 0, rz: 0, px: 0, py: 0, pz: 0 };

/** The camera's distance from z = 0, in frame heights. */
export const CAMERA = 0.5 / Math.tan((25 * Math.PI) / 180);
/** Nothing nearer the camera than this part of its distance is drawn. */
export const NEAR = 1e-3;

/** The bounds of a box in space, here and in project files: places and sizes in frames, angles in degrees. */
export const SPACE_LIMIT: Readonly<Record<SpaceField, number>> = { x: 1e4, y: 1e4, z: 1e4, w: 1e4, h: 1e4, d: 1e4, ox: 1e6, oy: 1e6, oz: 1e6, rx: 1e6, ry: 1e6, rz: 1e6, px: 1e4, py: 1e4, pz: 1e4 };
/** A box within those bounds: a pointer near the horizon of a turned view, or a typed number, may ask for any. */
const bounded = (b: SpaceBox): SpaceBox => Object.fromEntries(SPACE_FIELDS.map((f) => [f, Number.isFinite(b[f]) ? Math.min(SPACE_LIMIT[f], Math.max(-SPACE_LIMIT[f], b[f])) : IDENTITY_SPACE[f]])) as unknown as SpaceBox;

export const spaceOf = (k: SpaceBox): SpaceBox => Object.fromEntries(SPACE_FIELDS.map((f) => [f, k[f]])) as unknown as SpaceBox;
export const createSpace = (): SpaceMotion => ({ keys: [{ time: 0, interp: 'linear', ...IDENTITY_SPACE }] });
export const isIdentitySpace = (b: SpaceBox): boolean => SPACE_FIELDS.every((f) => b[f] === IDENTITY_SPACE[f]);
export const isNeutralSpace = (m: SpaceMotion | undefined): boolean => !m || m.keys.every(isIdentitySpace);

// Matrices

/** Three rows of four: [x, y, z, 1] → [x, y, z]. */
export type Mat34 = readonly [number, number, number, number, number, number, number, number, number, number, number, number];
export const IDENTITY34: Mat34 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
type V3 = [number, number, number];

/** First `n`, then `m`. */
export function mul34(m: Mat34, n: Mat34): Mat34 {
  const o = new Array(12) as number[];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = m[r * 4] * n[c] + m[r * 4 + 1] * n[4 + c] + m[r * 4 + 2] * n[8 + c] + (c === 3 ? m[r * 4 + 3] : 0);
  return o as unknown as Mat34;
}
export const apply34 = (m: Mat34, [x, y, z]: readonly number[]): V3 => [m[0] * x + m[1] * y + m[2] * z + m[3], m[4] * x + m[5] * y + m[6] * z + m[7], m[8] * x + m[9] * y + m[10] * z + m[11]];
const translation = (x: number, y: number, z: number): Mat34 => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];

/** Sine and cosine of `deg`, exact at the quarter turns, so that a box turned by 90° stands exactly on edge. */
function turnOf(deg: number): [number, number] {
  const q = deg / 90;
  if (Number.isInteger(q)) { const i = ((q % 4) + 4) % 4; return [[0, 1, 0, -1][i], [1, 0, -1, 0][i]]; }
  const a = ((deg % 360) * Math.PI) / 180;
  return [Math.sin(a), Math.cos(a)];
}

/** The turn about x, then y, then z, by the right hand with z toward the viewer (this space's z points away). */
export function rotation34(x: number, y: number, z: number): Mat34 {
  const [sx, cx] = turnOf(x);
  const [sy, cy] = turnOf(y);
  const [sz, cz] = turnOf(z);
  const rx: Mat34 = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0];
  const ry: Mat34 = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0];
  const rz: Mat34 = [cz, -sz, 0, 0, sz, cz, 0, 0, 0, 0, 1, 0];
  return mul34(rz, mul34(ry, rx));
}

/** The angles (x, y, z) `rotation34` makes this turn of; y within ±90°. */
export function anglesOf(m: Mat34): V3 {
  const deg = 180 / Math.PI;
  // m = Rz·Ry·Rx: row 2 is [sy, -sx·cy, cx·cy]; column 0 is [cz·cy, sz·cy, sy].
  const sy = Math.max(-1, Math.min(1, m[8]));
  if (Math.abs(sy) > 1 - 1e-12) return [0, Math.sign(sy) * 90, Math.atan2(-m[1], m[5]) * deg];
  return [Math.atan2(-m[9], m[10]) * deg, Math.asin(sy) * deg, Math.atan2(m[4], m[0]) * deg];
}

/**
 * Angles turned by `deg` more about one of the space's axes (0 x, 1 y, 2 z), or with `own` about the box's
 * own. Where one of the three angles is that axis already, it alone counts on, past a full turn too; otherwise
 * the turn is worked out and given as the angles nearest to what they were.
 */
export function turnedBy34(a: readonly [number, number, number], axis: 0 | 1 | 2, deg: number, own = false): V3 {
  // z is turned last and x first: about the space's axes z is always free, about the box's own x is.
  const free = own ? (axis === 0 || (axis === 1 && a[0] === 0) || (a[0] === 0 && a[1] === 0)) : (axis === 2 || (axis === 1 && a[2] === 0) || (a[1] === 0 && a[2] === 0));
  if (free) return a.map((v, i) => (i === axis ? v + deg : v)) as V3;
  const by = rotation34(axis === 0 ? deg : 0, axis === 1 ? deg : 0, axis === 2 ? deg : 0);
  const now = rotation34(...a);
  const [x, y, z] = anglesOf(own ? mul34(now, by) : mul34(by, now));
  const close = (v: number, to: number) => v + 360 * Math.round((to - v) / 360);
  const ways: V3[] = [[x, y, z], [x + 180, 180 - y, z + 180]].map((w) => w.map((v, i) => close(v, a[i])) as V3);
  const far = (w: V3) => w.reduce((n, v, i) => n + Math.abs(v - a[i]), 0);
  return far(ways[0]) <= far(ways[1]) ? ways[0] : ways[1];
}

type Quat = [number, number, number, number];
function quatOf(m: Mat34): Quat {
  const [a, b, c, d, e, f, g, h, i] = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]];
  const t = a + e + i;
  let q: Quat;
  if (t > 0) q = [t + 1, h - f, c - g, d - b];
  else if (a >= e && a >= i) q = [h - f, 1 + a - e - i, b + d, c + g];
  else if (e >= i) q = [c - g, b + d, 1 + e - a - i, f + h];
  else q = [d - b, c + g, f + h, 1 + i - a - e];
  const n = Math.hypot(...q);
  return q.map((v) => v / n) as Quat;
}
/** The turn of a unit quaternion (w, x, y, z). */
export function quatTurn([w, x, y, z]: readonly number[]): Mat34 {
  return [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 0, 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 0, 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y), 0];
}
/** `u` of the shortest way from one way of standing to another. */
function slerp(a: Quat, b: Quat, u: number): Quat {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const s = dot < 0 ? -1 : 1;
  dot = Math.min(1, Math.abs(dot));
  const angle = Math.acos(dot);
  const [p, q] = angle < 1e-6 ? [1 - u, u] : [Math.sin((1 - u) * angle) / Math.sin(angle), Math.sin(u * angle) / Math.sin(angle)];
  const r = a.map((v, i) => p * v + s * q * b[i]) as Quat;
  const n = Math.hypot(...r);
  return r.map((v) => v / n) as Quat;
}

/** The box at project time `t`. */
export function spaceAt(m: SpaceMotion, t: Ticks): SpaceBox {
  const keys = m.keys;
  const box = evaluate(keys, t, spaceOf);
  const { i, u } = segmentAt(keys, t);
  const [a, b] = [keys[i], keys[i + 1]];
  if (!b || u <= 0) return box;
  // One angle that differs by half a turn or less is the shortest way already, and keeps its number.
  const off = (['ox', 'oy', 'oz'] as const).filter((f) => a[f] !== b[f]);
  if (off.length > 1 || (off.length === 1 && Math.abs(a[off[0]] - b[off[0]]) > 180)) {
    [box.ox, box.oy, box.oz] = anglesOf(quatTurn(slerp(quatOf(rotation34(a.ox, a.oy, a.oz)), quatOf(rotation34(b.ox, b.oy, b.oz)), u)));
  }
  if (a.smoothness || b.smoothness) {
    [box.x, box.y, box.z] = wayAt(keys.map((k) => ({ at: [k.x, k.y, k.z], tension: (k.smoothness ?? 0) / 100 })), i, u);
  }
  return box;
}

/** Writes `box` at project time `t`: into the key there (or the only one), else into a new key that splits its segment. */
export function setSpaceAt(m: SpaceMotion, t: Ticks, box: SpaceBox): SpaceMotion {
  const to = bounded(box);
  const edited = updateKeyAt(m.keys, t, (k) => ({ ...k, ...to }));
  return { ...m, keys: edited ?? addSpaceKey(m.keys, t).map((k) => (k.time === t ? { ...k, ...to } : k)) };
}

/** A key at `t` with what is shown there (a curved way or a shortest turn included). */
export function addSpaceKey(keys: readonly SpaceKey[], t: Ticks): SpaceKey[] {
  const here = bounded(spaceAt({ keys: keys as SpaceKey[] }, t));
  return insertKey(keys, t, spaceOf, (base) => ({ ...base, ...here }));
}

/** Where a box takes a point of its picture or group: project pixels from the middle of the frame, y up, z away. */
export function spaceMatrix(b: SpaceBox, frame: readonly [number, number]): Mat34 {
  const [W, H] = frame;
  const [px, py, pz] = [b.px * W, b.py * H, b.pz * H];
  let m: Mat34 = [b.w, 0, 0, 0, 0, b.h, 0, 0, 0, 0, b.d / DEFAULT_DEPTH, 0];
  if (b.ox || b.oy || b.oz) m = mul34(rotation34(b.ox, b.oy, b.oz), m);
  if (b.rx || b.ry || b.rz) m = mul34(mul34(translation(px, py, pz), mul34(rotation34(b.rx, b.ry, b.rz), translation(-px, -py, -pz))), m);
  return mul34(translation(b.x * W, b.y * H, b.z * H), m);
}

// Seen by the camera

/**
 * A plane as the camera sees it, by rows: with p = (x, y, 1), a frame pixel (y down, as everywhere in the
 * renderer), (m[0..2]·p) / (m[6..8]·p) and (m[3..5]·p) / (m[6..8]·p) are the picture's pixel there, and
 * m[6..8]·p is one over the depth, in units of the camera's distance: 1 at z = 0, more in front of it,
 * nothing or less behind the camera. The depth's row is what orders planes: it is flat across the screen,
 * so two planes change places along a straight line.
 */
export type SeenPlane = readonly [number, number, number, number, number, number, number, number, number];

/** Null where nothing is to be seen: a box of no area, or exactly on edge. */
export function seenPlane(m: Mat34, frame: readonly [number, number]): SeenPlane | null {
  const [W, H] = frame;
  const D = CAMERA * H;
  // Picture (a, b from its middle, y up) → screen from the middle, times the depth over D.
  const h = [m[0], m[1], m[3], m[4], m[5], m[7], m[8] / D, m[9] / D, m[11] / D + 1];
  const c = [h[4] * h[8] - h[5] * h[7], h[2] * h[7] - h[1] * h[8], h[1] * h[5] - h[2] * h[4], h[5] * h[6] - h[3] * h[8], h[0] * h[8] - h[2] * h[6], h[2] * h[3] - h[0] * h[5], h[3] * h[7] - h[4] * h[6], h[1] * h[6] - h[0] * h[7], h[0] * h[4] - h[1] * h[3]];
  const det = h[0] * c[0] + h[1] * c[3] + h[2] * c[6];
  // Thinner on screen than a thousandth of a pixel over the frame.
  if (!Number.isFinite(det) || Math.abs(det) < 1e-6 / Math.max(W, H)) return null;
  const q = c.map((v) => v / det);
  // The screen's middle and its y down, then the picture's.
  const row = (r: number): V3 => [q[r], -q[r + 1], q[r + 2] - (q[r] * W) / 2 + (q[r + 1] * H) / 2];
  const [a, b, k] = [row(0), row(3), row(6)];
  return [a[0] + (k[0] * W) / 2, a[1] + (k[1] * W) / 2, a[2] + (k[2] * W) / 2, (k[0] * H) / 2 - b[0], (k[1] * H) / 2 - b[1], (k[2] * H) / 2 - b[2], k[0], k[1], k[2]];
}

/** A point of space on the frame (pixels from its top left corner); null at or behind the camera. */
export function project(p: readonly number[], frame: readonly [number, number]): [number, number] | null {
  const depth = p[2] / (CAMERA * frame[1]) + 1;
  return depth > NEAR ? [frame[0] / 2 + p[0] / depth, frame[1] / 2 - p[1] / depth] : null;
}

/** The corners of a picture on its plane: top left, top right, bottom right, bottom left. */
export const planeCorners = (m: Mat34, [W, H]: readonly [number, number]): V3[] => [[-W / 2, H / 2, 0], [W / 2, H / 2, 0], [W / 2, -H / 2, 0], [-W / 2, -H / 2, 0]].map((p) => apply34(m, p));

/**
 * How plane `i` lies against plane `j` (its place in the drawing order, bottom first, decides where they are
 * one): the row whose value at a pixel is above 0 where `i` is the nearer.
 */
export function nearerRow(planes: readonly SeenPlane[], i: number, j: number, frame: readonly [number, number]): V3 {
  const [a, b] = [planes[i], planes[j]];
  const d: V3 = [a[6] - b[6], a[7] - b[7], a[8] - b[8]];
  const most = Math.max(...corners(frame).map(([x, y]) => Math.abs(d[0] * x + d[1] * y + d[2])));
  const size = Math.max(...corners(frame).flatMap(([x, y]) => [a, b].map((p) => Math.abs(p[6] * x + p[7] * y + p[8]))));
  return most <= 1e-7 * Math.max(1, size) ? [0, 0, i > j ? 1 : -1] : d;
}
const corners = ([W, H]: readonly [number, number]): [number, number][] => [[0, 0], [W, 0], [W, H], [0, H]];

/**
 * The planes of a scene (bottom track first) in the order they are drawn, from the back: one alone where it is
 * wholly before or behind all others on the frame, several together where they change places somewhere on it.
 * `seen` has the depth rows made the same for planes that lie in one, so equal is equal.
 */
export function orderPlanes(given: readonly SeenPlane[], frame: readonly [number, number]): { seen: SeenPlane[]; groups: number[][] } {
  const seen = given.map((p) => p);
  const meets: number[][] = seen.map(() => []);
  const behind = seen.map(() => 0);
  for (let i = 0; i < seen.length; i++) for (let j = 0; j < i; j++) {
    const r = nearerRow(seen, i, j, frame);
    if (r[0] === 0 && r[1] === 0 && Math.abs(r[2]) === 1) { seen[i] = [...seen[i].slice(0, 6), ...seen[j].slice(6)] as unknown as SeenPlane; behind[i]++; continue; }
    const at = corners(frame).map(([x, y]) => r[0] * x + r[1] * y + r[2]);
    if (at.every((v) => v > 0)) behind[i]++;
    else if (at.every((v) => v <= 0)) behind[j]++;
    else { meets[i].push(j); meets[j].push(i); }
  }
  // Each plane's places from the back: those surely behind it, up to those too that it changes places with.
  const span = seen.map((_, i) => ({ i, from: behind[i], to: behind[i] + meets[i].length })).sort((p, q) => p.from - q.from || p.to - q.to || p.i - q.i);
  const groups: number[][] = [];
  let reach = -1;
  for (const p of span) {
    if (p.from > reach) groups.push([p.i]);
    else groups[groups.length - 1].push(p.i);
    reach = Math.max(reach, p.to);
  }
  return { seen, groups: groups.map((g) => g.sort((p, q) => p - q)) };
}

/** Places within a pixel at which planes that cross are ordered, so that the line they cross at is not a staircase. */
export const CROSSING_SAMPLES: readonly (readonly [number, number])[] = [[-0.125, -0.375], [0.375, -0.125], [-0.375, 0.125], [0.125, 0.375]];
/** A picture drawn smaller is read at up to this many places across each pixel. */
export const MAX_TAPS = 8;

/**
 * The CPU reference of the SPACE shader: the pixel at (x, y) of planes `seen`, bottom track first,
 * premultiplied. `read` gives picture `i` at a place in its pixels (its edges clamped); `scale` is render
 * pixels per frame pixel. Where planes may cross, their order is found at `CROSSING_SAMPLES` and what each
 * order gives is averaged.
 */
export function spacePixel(seen: readonly SeenPlane[], alpha: readonly number[], x: number, y: number, scale: number, frame: readonly [number, number], read: (i: number, u: number, v: number) => readonly number[]): number[] {
  const shown = seen.map((m, i) => {
    const near = (px: number, py: number) => m[6] * px + m[7] * py + m[8];
    const q = near(x, y);
    if (!(q > NEAR && q < 1 / NEAR)) return null;
    const [u, v] = [(m[0] * x + m[1] * y + m[2]) / q, (m[3] * x + m[4] * y + m[5]) / q];
    // How the picture's place changes from one render pixel to the next.
    const du = [(m[0] - u * m[6]) / q / scale, (m[1] - u * m[7]) / q / scale];
    const dv = [(m[3] - v * m[6]) / q / scale, (m[4] - v * m[7]) / q / scale];
    const inside = (d: number, g: number) => Math.min(1, Math.max(0, d / Math.max(g, 1e-9) + 0.5));
    const cover = alpha[i] * inside(Math.min(u, frame[0] - u), Math.hypot(du[0], du[1])) * inside(Math.min(v, frame[1] - v), Math.hypot(dv[0], dv[1]));
    if (cover <= 0) return null;
    const taps = (a: number, b: number) => Math.min(MAX_TAPS, Math.max(1, Math.ceil(Math.hypot(a, b) * scale - 0.01)));
    const [nx, ny] = [taps(du[0], dv[0]), taps(du[1], dv[1])];
    const c = [0, 0, 0, 0];
    for (let b = 0; b < ny; b++) for (let a = 0; a < nx; a++) {
      const [ox, oy] = [(a + 0.5) / nx - 0.5, (b + 0.5) / ny - 0.5];
      const s = read(i, u + du[0] * ox + du[1] * oy, v + dv[0] * ox + dv[1] * oy);
      for (let k = 0; k < 4; k++) c[k] += (s[k] * cover) / (nx * ny);
    }
    return { c, near };
  });
  const out = [0, 0, 0, 0];
  for (const [sx, sy] of CROSSING_SAMPLES) {
    let o = [0, 0, 0, 0];
    const at = shown.flatMap((s, i) => (s ? [{ i, c: s.c, d: s.near(x + sx / scale, y + sy / scale) }] : [])).sort((p, q) => p.d - q.d || p.i - q.i);
    for (const { c } of at) o = o.map((v, k) => c[k] + v * (1 - c[3]));
    for (let k = 0; k < 4; k++) out[k] += o[k] / CROSSING_SAMPLES.length;
  }
  return out;
}
