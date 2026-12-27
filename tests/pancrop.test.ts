import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { PanCrop } from '../src/core/model.ts';
import { addKey, defaultPanCrop, defaultPanState, evalPan, fromObject, mapToFrame, mapToSource, moveKey, objectCorners, placement, removeKey, setKeyInterp, setPanAt, showsAt, toObject, type PanState } from '../src/core/pancrop.ts';

const FRAME: [number, number] = [1920, 1080];
const close = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('a source the size of the frame maps by identity at pixel centers', () => {
  const s = defaultPanState(FRAME, FRAME);
  const pl = placement(s, FRAME, FRAME, true);
  for (const [x, y] of [[0.5, 0.5], [960.5, 540.5], [1919.5, 1079.5]]) {
    const [qx, qy] = mapToSource(pl, x, y);
    close(qx, x); close(qy, y);
  }
  assert.deepEqual(pl.clip, [0, 0, 1920, 1080]);
});

test('default box fits a 4:3 source inside a 16:9 frame with side bars', () => {
  const src: [number, number] = [640, 480];
  const s = defaultPanState(src, FRAME);
  close(s.w / s.h, 16 / 9);
  const pl = placement(s, src, FRAME, true);
  close(pl.scale[0], 1080 / 480);
  const [lx] = mapToFrame(pl, 0, 0);
  const [rx] = mapToFrame(pl, 640, 0);
  close(lx, 960 - 320 * 2.25);
  close(rx, 960 + 320 * 2.25);
});

test('a smaller box zooms in on its region', () => {
  const s: PanState = { ...defaultPanState(FRAME, FRAME), x: 480, y: 270, w: 960, h: 540 };
  const pl = placement(s, FRAME, FRAME, true);
  const [qx, qy] = mapToSource(pl, 0, 0);
  close(qx, 0); close(qy, 0);
  const [qx2, qy2] = mapToSource(pl, 1920, 1080);
  close(qx2, 960); close(qy2, 540);
});

test('box aspect differing from the frame letterboxes when aspect is kept, stretches otherwise', () => {
  const s: PanState = { ...defaultPanState(FRAME, FRAME), w: 1080, h: 1080, x: 960, y: 540 };
  assert.deepEqual(placement(s, FRAME, FRAME, true).clip, [420, 0, 1500, 1080]);
  const st = placement(s, FRAME, FRAME, false);
  assert.deepEqual(st.clip, [0, 0, 1920, 1080]);
  close(st.scale[0], 1920 / 1080); close(st.scale[1], 1);
});

test('flips mirror about the frame center and rotation turns content the other way', () => {
  const base = defaultPanState(FRAME, FRAME);
  const h = placement({ ...base, flipH: true }, FRAME, FRAME, true);
  const [qx, qy] = mapToSource(h, 100, 200);
  close(qx, 1820); close(qy, 200);
  const v = placement({ ...base, flipV: true }, FRAME, FRAME, true);
  close(mapToSource(v, 100, 200)[1], 880);
  // Box turned 90° clockwise: the frame's right shows the source's bottom.
  const r = placement({ ...base, rotation: 90 }, FRAME, FRAME, true);
  const [rx, ry] = mapToSource(r, 960 + 100, 540);
  close(rx, 960); close(ry, 640);
});

test('crop limits are fractions of the source', () => {
  const s = { ...defaultPanState(FRAME, FRAME), crop: [0.1, 0.2, 0.25, 0] as [number, number, number, number] };
  assert.deepEqual(placement(s, FRAME, FRAME, true).limits, [192, 216, 1440, 1080]);
});

test('object transform round-trips through the Pan/Crop box', () => {
  const src: [number, number] = [1280, 720];
  const states: PanState[] = [
    defaultPanState(src, FRAME),
    { ...defaultPanState(src, FRAME), x: 300, y: 500, w: 800, h: 450, rotation: 33 },
    { ...defaultPanState(src, FRAME), x: 700, y: 100, w: 2560, h: 1440, rotation: -120, flipH: true },
    { ...defaultPanState(src, FRAME), rotation: 15, flipH: true, flipV: true },
  ];
  for (const keep of [true, false]) for (const s of states) {
    const o = toObject(s, src, FRAME, keep);
    const back = fromObject(o, s, src, FRAME, keep);
    const a = placement(s, src, FRAME, keep);
    const b = placement(back, src, FRAME, keep);
    for (let i = 0; i < 6; i++) close(a.m[i], b.m[i], 1e-9);
  }
});

test('object rotation is visual clockwise rotation regardless of flips', () => {
  const src: [number, number] = [1920, 1080];
  for (const flipH of [false, true]) {
    const s = fromObject({ x: 960, y: 540, scaleX: 1, scaleY: 1, rotation: 90, flipH, flipV: false }, defaultPanState(src, FRAME), src, FRAME, true);
    const pl = placement(s, src, FRAME, true);
    // A point right of the source center appears below it after a clockwise turn.
    const [x, y] = mapToFrame(pl, 960 + (flipH ? -100 : 100), 540);
    close(x, 960); close(y, 640);
  }
});

test('moving the object keeps its scale; letterboxing becomes crop on the first manipulation', () => {
  const src: [number, number] = [1920, 1080];
  const prev: PanState = { ...defaultPanState(src, FRAME), w: 1080, h: 1080 };
  const o = toObject(prev, src, FRAME, true);
  const moved = fromObject({ ...o, x: o.x + 300 }, prev, src, FRAME, true);
  close(moved.w / moved.h, 16 / 9);
  const a = placement(prev, src, FRAME, true);
  const b = placement(moved, src, FRAME, true);
  close(a.scale[0], b.scale[0]);
  close(moved.crop[0], 420 / 1920); close(moved.crop[2], 420 / 1920);
  // The pixel that was at the frame center is now 300 px to the right.
  const [qx, qy] = mapToSource(a, 960, 540);
  const [fx, fy] = mapToFrame(b, qx, qy);
  close(fx, 1260); close(fy, 540);
});

function pc(): PanCrop {
  return defaultPanCrop(FRAME, FRAME);
}

test('keyframes interpolate linearly, hold, and clamp outside their range', () => {
  let p = addKey(pc(), 100);
  p = setPanAt(p, 100, { ...evalPan(p, 100), x: 1960, rotation: 90, flipH: true });
  assert.equal(p.keys.length, 2);
  const mid = evalPan(p, 50);
  close(mid.x, 1460); close(mid.rotation, 45);
  assert.equal(mid.flipH, false, 'flips switch at their key, never interpolate');
  assert.equal(evalPan(p, 100).flipH, true);
  assert.equal(evalPan(p, -10).x, 960);
  assert.equal(evalPan(p, 1000).x, 1960);
  const held = setKeyInterp(p, 0, 'hold');
  assert.equal(evalPan(held, 99).x, 960);
});

test('single key edits stay static; animated edits create keys at the cursor', () => {
  const s = pc();
  const edited = setPanAt(s, 500, { ...evalPan(s, 500), x: 10 });
  assert.equal(edited.keys.length, 1);
  assert.equal(edited.keys[0].time, 0);
  let p = addKey(s, 100);
  p = setPanAt(p, 50, { ...evalPan(p, 50), y: 1 });
  assert.deepEqual(p.keys.map((k) => k.time), [0, 50, 100]);
  assert.equal(removeKey(removeKey(removeKey(p, 0), 50), 100).keys.length, 1);
  assert.deepEqual(moveKey(p, 50, 100).keys.map((k) => k.time), [0, 50, 100], 'occupied target is refused');
  assert.deepEqual(moveKey(p, 50, 150).keys.map((k) => k.time), [0, 100, 150]);
});

/** The source point frame pixel `p` shows, or null where the frame is transparent. */
function shows(s: PanState, src: [number, number], keep: boolean, p: [number, number]): [number, number] | null {
  const pl = placement(s, src, FRAME, keep);
  if (p[0] < pl.clip[0] || p[0] >= pl.clip[2] || p[1] < pl.clip[1] || p[1] >= pl.clip[3]) return null;
  const q = mapToSource(pl, p[0], p[1]);
  const [l, t, r, b] = pl.limits;
  return q[0] >= l && q[0] < r && q[1] >= t && q[1] < b ? q : null;
}

/** Counts frame pixels (sampled) where `after` at p + shift differs from `before` at p. */
function differences(before: PanState, after: PanState, src: [number, number], shift: [number, number] = [0, 0]): number {
  let n = 0;
  for (let y = 3.5; y < FRAME[1]; y += 23) for (let x = 2.5; x < FRAME[0]; x += 29) {
    const px = x + shift[0];
    const py = y + shift[1];
    if (px < 0 || py < 0 || px >= FRAME[0] || py >= FRAME[1]) continue;
    const a = shows(before, src, true, [x, y]);
    const b = shows(after, src, true, [px, py]);
    if (!a !== !b || (a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-6)) n++;
  }
  return n;
}

test('direct manipulation of a rotated, letterboxed box keeps its letterbox', () => {
  const src: [number, number] = [1280, 720];
  // A square box zoomed into the source at 33°: the bars hide source content.
  const prev: PanState = { ...defaultPanState(src, FRAME), x: 600, y: 380, w: 400, h: 400, rotation: 33 };
  const o = toObject(prev, src, FRAME, true);
  assert.equal(differences(prev, fromObject(o, prev, src, FRAME, true), src), 0, 'starting a drag changes nothing');
  const moved = fromObject({ ...o, x: o.x + 210, y: o.y - 90, scaleX: o.scaleX * 1.3, scaleY: o.scaleY * 1.3 }, prev, src, FRAME, true);
  const a = placement(prev, src, FRAME, true);
  const b = placement(moved, src, FRAME, true);
  assert.deepEqual(b.clip.map((v) => Math.round(v * 1e6)), a.clip.map((v) => Math.round(v * 1e6)), 'the letterbox window stays');
  // Inside the window the picture follows the requested transform: source center moved and scaled.
  const [cx, cy] = mapToFrame(b, src[0] / 2, src[1] / 2);
  close(cx, o.x + 210); close(cy, o.y - 90);
  close(b.scale[0], a.scale[0] * 1.3);
});

test('quarter-turn letterboxed boxes move as a whole, their footprint kept as crop', () => {
  const src: [number, number] = [1280, 720];
  for (const rotation of [90, 180, -90, 270]) {
    const prev: PanState = { ...defaultPanState(src, FRAME), x: 640, y: 360, w: 500, h: 300, rotation };
    const o = toObject(prev, src, FRAME, true);
    assert.equal(differences(prev, fromObject(o, prev, src, FRAME, true), src), 0, `identity at ${rotation}°`);
    const moved = fromObject({ ...o, x: o.x + 150, y: o.y + 40 }, prev, src, FRAME, true);
    assert.equal(differences(prev, moved, src, [150, 40]), 0, `moved at ${rotation}°`);
  }
});

test('a rotated letterbox that hides nothing (box covers the source) is dropped without visible change', () => {
  const src: [number, number] = [1280, 720];
  // After switching the project to 4:3, a 16:9 box covering the source is letterboxed but hides no content.
  const prev: PanState = { ...defaultPanState(src, FRAME), w: 2400, h: 2400, rotation: 20 };
  const o = toObject(prev, src, FRAME, true);
  const moved = fromObject({ ...o, x: o.x - 120, y: o.y + 60 }, prev, src, FRAME, true);
  close(moved.w / moved.h, 16 / 9);
  assert.equal(differences(prev, moved, src, [-120, 60]), 0);
});

test('replaced media: the same aspect ratio frames identically, another aspect fits inside the old picture', async () => {
  const { fromRef, toRef, panAt, writePanAt } = await import('../src/core/pancrop.ts');
  const old: [number, number] = [624, 352];
  const s: PanState = { ...defaultPanState(old, FRAME), x: 200, y: 100, w: 300, h: 200, rotation: 33, flipH: true, crop: [0.1, 0, 0.2, 0.05] };
  // Same aspect, three times the size: the frame shows the same part of the picture.
  const big: [number, number] = [1872, 1056];
  const m = fromRef(s, old, big);
  const a = placement(s, old, FRAME, true);
  const b = placement(m, big, FRAME, true);
  for (const [x, y] of [[0, 0], [960, 540], [1919, 1079]]) {
    const [qa, ra] = mapToSource(a, x, y);
    const [qb, rb] = mapToSource(b, x, y);
    close(qb / big[0], qa / old[0]); close(rb / big[1], ra / old[1]);
  }
  assert.deepEqual(m.crop.map((v) => Math.round(v * 1e9) / 1e9), s.crop);
  // Another aspect: the whole new picture lands inside the old picture's area, centered, unstretched.
  const tall: [number, number] = [480, 640];
  const d = defaultPanState(old, FRAME);
  const md = fromRef(d, old, tall);
  const pl = placement(md, tall, FRAME, true);
  const [lx, ty] = mapToFrame(pl, 0, 0);
  const [rx, by] = mapToFrame(pl, tall[0], tall[1]);
  close((rx - lx) / (by - ty), 480 / 640);
  close(by - ty, 1080 * (352 / d.h), 1e-6);
  close((lx + rx) / 2, 960); close((ty + by) / 2, 540);
  // Mapping back is exact, so edits made against the new picture land in the keys' own coordinates.
  const back = toRef(fromRef(s, old, tall), old, tall);
  for (const k of ['x', 'y', 'w', 'h', 'rotation'] as const) close(back[k], s[k]);
  const pc = { keepAspect: true, keys: [{ time: 0, interp: 'linear' as const, ...s }], ref: old };
  const edited = writePanAt(pc, 0, { ...panAt(pc, 0, tall), x: 10 }, tall);
  close(panAt(edited, 0, tall).x, 10);
  close(edited.keys[0].y, s.y);
});

// 0.4.0: flips with Stretch to fill frame off (a user's report: Flip Horizontal did nothing there).
const windowed = (s: Partial<PanState>, src: [number, number], keep = true) => {
  const state = { ...defaultPanState(src, FRAME), w: src[0], h: src[1], ...s } as PanState;
  return { state, pl: placement(state, src, FRAME, keep, false) };
};

test('fill off: a flip mirrors the whole picture in place, on either axis and both', () => {
  for (const src of [[1280, 720], [640, 480], [720, 1280]] as [number, number][]) for (const keep of [true, false]) {
    const { pl: plain } = windowed({}, src, keep);
    for (const [flipH, flipV] of [[true, false], [false, true], [true, true]]) {
      const { pl } = windowed({ flipH, flipV }, src, keep);
      plain.clip.forEach((v, i) => close(pl.clip[i], v));
      for (const [u, v] of [[0.1, 0.2], [0.5, 0.5], [0.93, 0.71]]) {
        const [x, y] = [plain.clip[0] + u * (plain.clip[2] - plain.clip[0]), plain.clip[1] + v * (plain.clip[3] - plain.clip[1])];
        const [qx, qy] = mapToSource(pl, x, y);
        close(qx, (flipH ? 1 - u : u) * src[0]); close(qy, (flipV ? 1 - v : v) * src[1]);
      }
      // No footprint of an upright picture: the pixel-edge mapping (projects placed as VEGAS's) must not be used on it.
      assert.equal(pl.rect, undefined);
    }
  }
});

test('fill off: an off-center or turned box keeps its place and mirrors what it shows about its center', () => {
  const src: [number, number] = [1280, 720];
  for (const rotation of [0, 90, 180, 30, -115.5]) {
    const box = { x: 400, y: 250, w: 320, h: 200, rotation };
    const { pl: a } = windowed(box, src);
    const { pl: b } = windowed({ ...box, flipH: true }, src);
    const { pl: c } = windowed({ ...box, flipV: true }, src);
    assert.deepEqual(b.box, a.box);
    const inside = (pl: typeof a, x: number, y: number) => showsAt(pl, x, y);
    for (let x = 5; x < 1920; x += 37) for (let y = 5; y < 1080; y += 31) {
      const [qx, qy] = mapToSource(a, x, y);
      assert.equal(inside(b, x, y), inside(a, x, y), `${rotation}° ${x},${y}`);
      assert.equal(inside(c, x, y), inside(a, x, y));
      const [fx, fy] = mapToSource(b, x, y);
      close(fx, 800 - qx); close(fy, qy);
      close(mapToSource(c, x, y)[1], 500 - qy);
    }
  }
});

test('fill off: an edge crop is taken off the source, so a flip carries it to the other side', () => {
  const src: [number, number] = [1920, 1080];
  const { pl } = windowed({ flipH: true, crop: [0.25, 0, 0, 0] }, src);
  assert.ok(showsAt(pl, 100, 500));
  assert.ok(!showsAt(pl, 1920 - 100, 500));
  const [qx] = mapToSource(pl, 100, 500);
  close(qx, 1820);
});

test('fill off: the preview handles hold the window, and give the same state back', () => {
  const src: [number, number] = [640, 480];
  const s: PanState = { ...defaultPanState(src, FRAME), x: 200, y: 210, w: 180, h: 90, rotation: 25, flipH: true };
  const o = toObject(s, src, FRAME, true, false);
  const back = fromObject(o, s, src, FRAME, true, false);
  for (const k of ['x', 'y', 'w', 'h', 'rotation'] as const) close(back[k], s[k]);
  assert.equal(back.flipH, true);
  const pl = placement(s, src, FRAME, true, false);
  const [cx, cy] = [o.x, o.y];
  for (const [x, y] of objectCorners(s, src, FRAME, true, false)) {
    assert.ok(showsAt(pl, cx + (x - cx) * 0.98, cy + (y - cy) * 0.98));
    assert.ok(!showsAt(pl, cx + (x - cx) * 1.02, cy + (y - cy) * 1.02));
  }
});
