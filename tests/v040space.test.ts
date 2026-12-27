/**
 * 0.4.0: 3D Source Alpha's geometry, keyframes and depth order, against values worked out here by other
 * means: a ray from the camera cut with each plane, and closed-form perspective.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CAMERA, DEFAULT_DEPTH, IDENTITY34, IDENTITY_SPACE, addSpaceKey, anglesOf, apply34, mul34, orderPlanes, planeCorners, project, quatTurn, rotation34, seenPlane, setSpaceAt, spaceAt, spaceMatrix,
  spacePixel, type Mat34, type SpaceBox, type SpaceKey, type SpaceMotion,
} from '../src/core/space.ts';

const F: [number, number] = [1280, 720];
const D = CAMERA * 720;
const box = (b: Partial<SpaceBox>): SpaceBox => ({ ...IDENTITY_SPACE, ...b });
const near = (a: number, b: number, eps = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= eps, `${what} ${a} ≈ ${b}`);
const pts = (a: readonly number[], b: readonly number[], eps = 1e-6) => { assert.equal(a.length, b.length); a.forEach((v, i) => near(v, b[i], eps, `[${i}]`)); };
const onScreen = (m: Mat34) => planeCorners(m, F).map((p) => project(p, F)!);

/** The picture's pixel a camera ray through frame pixel (x, y) meets, and how far along: by cutting the ray with the plane. */
function ray(m: Mat34, x: number, y: number): { u: number; v: number; t: number } | null {
  const o = apply34(m, [0, 0, 0]);
  const e = apply34(m, [1, 0, 0]).map((v, i) => v - o[i]);
  const f = apply34(m, [0, 1, 0]).map((v, i) => v - o[i]);
  const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
  const d = [x - F[0] / 2, F[1] / 2 - y, D];
  const c = [o[0], o[1], o[2] + D];
  const nd = n[0] * d[0] + n[1] * d[1] + n[2] * d[2];
  if (Math.abs(nd) < 1e-12) return null;
  const t = (n[0] * c[0] + n[1] * c[1] + n[2] * c[2]) / nd;
  const q = d.map((v, i) => v * t - c[i]);
  const [ee, ff, ef, qe, qf] = [[e, e], [f, f], [e, f], [q, e], [q, f]].map(([a, b]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]);
  const det = ee * ff - ef * ef;
  return { u: F[0] / 2 + (qe * ff - qf * ef) / det, v: F[1] / 2 - (qf * ee - qe * ef) / det, t };
}

test('the camera: 50° up and down, so a plane at rest is the frame and one twice as far is half as large', () => {
  near(CAMERA, 1.0722534602547, 1e-12);
  // What the published VEGAS script uses, and the owner's screenshot (a 36 deep box, workspace at 50 %).
  near(CAMERA, 193 / 180, 1e-4);
  const view = (z: number) => (1280 * (373 / 2 / Math.tan((25 * Math.PI) / 180))) / (2 * D + z);
  near(view(-18), 336, 0.6); near(view(18), 328, 0.6);
  assert.deepEqual(seenPlane(IDENTITY34, F)!.map((v) => Math.round(v * 1e9) / 1e9 + 0), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const far = onScreen(spaceMatrix(box({ z: CAMERA }), F));
  pts(far.flat(), [320, 180, 960, 180, 960, 540, 320, 540]);
});

test('each axis: X tips the top toward the viewer, Y takes the right edge away, Z turns counterclockwise', () => {
  const at = (b: Partial<SpaceBox>) => planeCorners(spaceMatrix(box(b), F), F);
  const [s, c] = [Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)];
  for (const [k, r] of [['rx', 'ox'], ['ry', 'oy'], ['rz', 'oz']] as const) pts(at({ [k]: 30 }).flat(), at({ [r]: 30 }).flat());
  pts(at({ rx: 30 })[0], [-640, 360 * c, -360 * s]);
  pts(at({ ry: 30 })[1], [640 * c, 360, 640 * s]);
  pts(at({ rz: 30 })[1], [640 * c - 360 * s, 640 * s + 360 * c, 0]);
  // On screen: tipped, the top edge is the longer one.
  const [tl, tr, br, bl] = onScreen(spaceMatrix(box({ rx: 30 }), F));
  assert.ok(tr[0] - tl[0] > 1280 && br[0] - bl[0] < 1280);
  near(tr[0] - tl[0], 1280 / (1 - (360 * s) / D), 1e-6);
});

test('order: size, orientation, rotation about its point, position; negative sizes mirror', () => {
  const m = spaceMatrix(box({ w: 0.5, h: -1, oz: 90, rz: 90, px: 0.5, x: 0.1, y: 0.2, z: 0.3 }), F);
  // The top left corner by hand: (-320, -360) → oriented (360, -320) → about (640, 0) by 90°: (640 + 320, -280) → moved.
  pts(planeCorners(m, F)[0], [960 + 128, -280 + 144, 216]);
  // The rotation's point stays where it is, whatever the angle.
  for (const ry of [0, 77, 720.5]) pts(apply34(spaceMatrix(box({ ry, px: 0.25, pz: 0.5 }), F), [0, 0, 0]).map((v, i) => v - [320, 0, 360][i]).reduce((a, v) => a + v * v, 0) > 0 ? [Math.hypot(...apply34(spaceMatrix(box({ ry, px: 0.25, pz: 0.5 }), F), [0, 0, 0]).map((v, i) => v - [320, 0, 360][i]))] : [0], [Math.hypot(320, 360)]);
  // A group's depth scales how far apart its children are, and nothing of a flat picture.
  const child = spaceMatrix(box({ z: 0.1 }), F);
  near(apply34(mul34(spaceMatrix(box({ d: 3 * DEFAULT_DEPTH }), F), child), [0, 0, 0])[2], 216);
  assert.deepEqual(planeCorners(spaceMatrix(box({ d: 9 }), F), F), planeCorners(IDENTITY34, F));
});

test('what a pixel sees: the ray cut with the plane, for planes of every kind, and its depth', () => {
  const boxes = [box({}), box({ rx: 40, ry: -25, rz: 10 }), box({ ox: 70, z: -0.4, w: 2 }), box({ oy: 120, x: 0.3 }), box({ rx: 15, ry: 60, rz: 300, px: 0.5, py: -0.5, pz: 0.2, y: 0.1, w: -0.7, h: 1.4 })];
  let seen = 0;
  for (const b of boxes) {
    const m = spaceMatrix(b, F);
    const q = seenPlane(m, F)!;
    for (let x = 3; x < 1280; x += 97) for (let y = 5; y < 720; y += 71) {
      const want = ray(m, x, y);
      const k = q[6] * x + q[7] * y + q[8];
      if (!want || want.t <= 0.01 || want.t > 50) continue;
      near(k, 1 / want.t, 1e-6 * Math.max(1, 1 / want.t));
      near((q[0] * x + q[1] * y + q[2]) / k, want.u, 1e-4); near((q[3] * x + q[4] * y + q[5]) / k, want.v, 1e-4);
      seen++;
    }
  }
  assert.ok(seen > 300);
});

test('on edge, without area, behind the camera and past the finite: nothing, never a NaN', () => {
  for (const b of [box({ ry: 90 }), box({ rx: -270 }), box({ w: 0 }), box({ oy: 90, x: 0 }), box({ x: Infinity }), box({ w: NaN })]) assert.equal(seenPlane(spaceMatrix(b, F), F), null, JSON.stringify(b));
  const behind = seenPlane(spaceMatrix(box({ z: -2 }), F), F)!;
  const px = spacePixel([behind], [1], 640, 360, 1, F, () => [1, 1, 1, 1]);
  assert.deepEqual(px, [0, 0, 0, 0]);
  // A plane that passes through the camera shows only the part in front of it.
  const through = seenPlane(spaceMatrix(box({ rx: 80, h: 6 }), F), F)!;
  for (let y = 0; y < 720; y += 20) { const c = spacePixel([through], [1], 640, y + 0.5, 1, F, () => [0.5, 0.5, 0.5, 1]); assert.ok(c.every((v) => Number.isFinite(v) && v >= 0 && v <= 1 + 1e-12)); }
});

test('planes that cross change places along the line they cross at; planes that lie in one keep the track order', () => {
  const a = seenPlane(spaceMatrix(box({ ry: 30 }), F), F)!;
  const b = seenPlane(spaceMatrix(box({ ry: -30 }), F), F)!;
  assert.deepEqual(orderPlanes([a, b], F).groups, [[0, 1]]);
  const color = [[1, 0, 0, 1], [0, 0, 1, 1]];
  const at = (x: number) => spacePixel([a, b], [1, 1], x, 360, 1, F, (i) => color[i]);
  // Turned by +30° the right edge is away: right of the middle the other one is in front.
  pts(at(500), [1, 0, 0, 1]); pts(at(780), [0, 0, 1, 1]);
  // On the line itself both, half and half.
  pts(at(640), [0.5, 0, 0.5, 1]);
  const flat = (b: Partial<SpaceBox> = {}) => seenPlane(spaceMatrix(box({ rx: 20, ry: 10, ...b }), F), F)!;
  assert.deepEqual(orderPlanes([flat(), flat(), flat()], F).groups, [[0], [1], [2]]);
  // The same plane by another way (a full turn more, another size) is still the same plane, and the upper track is over the lower.
  const { seen, groups } = orderPlanes([flat({ rx: 380 }), flat({ w: 0.5 }), flat()], F);
  assert.deepEqual(groups, [[0], [1], [2]]);
  assert.deepEqual(seen.map((p) => p.slice(6)), [seen[0], seen[0], seen[0]].map((p) => p.slice(6)));
});

test('the drawing order: who is alone, who crosses whom, whatever the track order says', () => {
  const z = (...d: number[]) => orderPlanes(d.map((v) => seenPlane(spaceMatrix(box({ z: v }), F), F)!), F).groups;
  assert.deepEqual(z(0, 0.5, -0.5), [[1], [0], [2]]);
  const of = (...b: Partial<SpaceBox>[]) => orderPlanes(b.map((v) => seenPlane(spaceMatrix(box(v), F), F)!), F).groups;
  // Two that cross between one far behind and one far in front.
  assert.deepEqual(of({ z: -0.8 }, { ry: 10 }, { ry: -10 }, { z: 3 }), [[3], [1, 2], [0]]);
  assert.deepEqual(of({ ry: 10 }, { z: 0.02 }, { ry: -10 }), [[0, 1, 2]]);
});

test('three half-transparent planes that cross: every pixel is its own order, over what the brute force says', () => {
  const m = [box({ ry: 40 }), box({ ry: -35, z: 0.05 }), box({ rx: 50, z: -0.03 })].map((b) => spaceMatrix(b, F));
  const seen = m.map((x) => seenPlane(x, F)!);
  const color = [[0.6, 0, 0, 0.6], [0, 0.5, 0, 0.5], [0, 0, 0.7, 0.7]];
  let checked = 0;
  for (let x = 41.5; x < 1280; x += 53) for (let y = 31.5; y < 720; y += 47) {
    const hits = m.map((q, i) => ({ i, r: ray(q, x, y) })).filter((h) => h.r && h.r.t > 0 && h.r.u > 3 && h.r.u < 1277 && h.r.v > 3 && h.r.v < 717);
    const all = m.map((q) => ray(q, x, y));
    // Away from the pictures' edges and the crossings, where a pixel is one thing.
    if (all.some((r) => r && ((Math.abs(r.u) < 6 || Math.abs(r.u - 1280) < 6) || (Math.abs(r.v) < 6 || Math.abs(r.v - 720) < 6)))) continue;
    const ts = hits.map((h) => h.r!.t).sort((p, q) => p - q);
    if (ts.some((t, k) => k && t - ts[k - 1] < 0.01)) continue;
    let want = [0, 0, 0, 0];
    for (const h of hits.sort((p, q) => q.r!.t - p.r!.t)) want = want.map((v, k) => color[h.i][k] + v * (1 - color[h.i][3]));
    pts(spacePixel(seen, [1, 1, 1], x, y, 1, F, (i) => color[i]), want, 1e-9);
    checked++;
  }
  assert.ok(checked > 150, `${checked}`);
});

const keys = (...k: (Partial<SpaceKey> & { time: number })[]): SpaceMotion => ({ keys: k.map((x) => ({ interp: 'linear' as const, ...IDENTITY_SPACE, ...x })) });

test('keyframes: a rotation counts its turns, an orientation takes the shortest way', () => {
  const m = keys({ time: 0, rx: 0, ox: -170 }, { time: 100, rx: 1080, ox: 170 });
  near(spaceAt(m, 25).rx, 270);
  // −170° to 170° by way of 180°, not through 0.
  const mid = spaceAt(m, 50);
  near(Math.abs(rotation34(mid.ox, mid.oy, mid.oz)[5]), 1, 1e-9);
  // Two axes at once: a constant turn about one line, so half of it done twice is all of it.
  const two = keys({ time: 0 }, { time: 100, ox: 60, oy: 80, oz: -20 });
  const half = spaceAt(two, 50);
  const h = rotation34(half.ox, half.oy, half.oz);
  pts([...mul34(h, h)], [...rotation34(60, 80, -20)], 1e-9);
  for (const [x, y, z] of [[10, 20, 30], [-100, 60, 170], [0, 90, 40], [25, -90, 0], [180, 0, 180]]) { const r = rotation34(x, y, z); pts([...rotation34(...anglesOf(r))], [...r], 1e-9); }
  pts([...quatTurn([1, 0, 0, 0])], [...IDENTITY34]);
  pts([...quatTurn([Math.cos(0.3), Math.sin(0.3), 0, 0])], [1, 0, 0, 0, 0, Math.cos(0.6), -Math.sin(0.6), 0, 0, Math.sin(0.6), Math.cos(0.6), 0]);
});

test('keyframes: smoothness curves the way, and a key added on it holds what was there', () => {
  const m = keys({ time: 0, smoothness: 100 }, { time: 100, x: 0.5, y: 0.5, z: 1, smoothness: 100 }, { time: 200, x: 1, smoothness: 100 });
  const straight = keys({ time: 0 }, { time: 100, x: 0.5, y: 0.5, z: 1 }, { time: 200, x: 1 });
  near(spaceAt(straight, 50).z, 0.5);
  const [on, off] = [spaceAt(m, 50), spaceAt(straight, 50)];
  assert.ok(Math.hypot(on.x - off.x, on.y - off.y, on.z - off.z) > 0.01, 'the way leaves the straight line');
  for (const t of [0, 100, 200]) assert.deepEqual(spaceAt(m, t), spaceAt(straight, t));
  const k = addSpaceKey(m.keys, 60);
  assert.equal(k.length, 4);
  assert.deepEqual(spaceAt({ keys: k }, 60), spaceAt(m, 60));
  const e = setSpaceAt(m, 100, { ...spaceAt(m, 100), z: 2 });
  assert.equal(e.keys.length, 3); assert.equal(spaceAt(e, 100).z, 2); assert.equal(e.keys[1].smoothness, 100);
  assert.equal(setSpaceAt(keys({ time: 0 }), 500, box({ z: 3 })).keys.length, 1, 'a still box stays still');
});
