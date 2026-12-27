/**
 * 0.4.0: 3D Track Motion of a `.veg`. Synthetic records with the layout docs/veg-format.md gives (the one real
 * record at hand is a box at rest); the project a VEGAS user would see is worked out from VEGAS's own numbers.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readVeg } from '../src/core/veg/read.ts';
import { importVeg, orientationOf } from '../src/core/veg/import.ts';
import { reviseNative } from '../src/core/veg/revise.ts';
import { parseProject, serializeProject } from '../src/core/projectFile.ts';
import { IDENTITY_SPACE, rotation34, spaceAt } from '../src/core/space.ts';
import { TICKS_PER_SECOND } from '../src/core/time.ts';
import type { Project } from '../src/core/model.ts';
import { project, S, U } from './vegWriter.ts';

interface K { time: bigint; curve?: number; pos?: number[]; half?: number[]; rot?: number[]; pivot?: number[]; stand?: number[]; smooth?: number }
const A = 1280 / 720;
/** A motion record: its header, then the keys of the picture's list; no shadow or glow keys. */
function motion(keys: K[]): Uint8Array {
  const s = new S(0x24).u32(0, 0x24).u32(4, 1).f64(0x14, A).u32(0x1c, 3).u32(0x20, 1);
  s.raw(new S(4).u32(0, keys.length).bytes);
  for (const k of keys) {
    const b = new S(0xdc).u32(0, 0xdc).u32(4, k.curve ?? 0).i64(8, k.time);
    const v4 = (at: number, v: number[]) => v.forEach((x, i) => b.f64(at + 8 * i, x));
    v4(0x10, [...(k.pivot ?? [0, 0, 0]), 1]); v4(0x30, [...(k.pos ?? [0, 0, 0]), 1]); v4(0x50, [...(k.half ?? [A, 1, 0.05]), 1]); v4(0x70, [...(k.rot ?? [0, 0, 0]), 1]); v4(0x90, k.stand ?? [1, 0, 0, 0]);
    s.raw(b.f64(0xb0, k.smooth ?? 0).bytes);
  }
  return s.raw(new S(8).bytes).bytes;
}
const events = [{ kind: 3 as const, start: 0n, length: 4n * U, offset: 0n, id: 5n }];
const RAD = Math.PI / 180;
/** VEGAS's fields (pixels and degrees in a 1280 × 720 project) as the file holds them. */
const file = (f: { x?: number; y?: number; z?: number; w?: number; h?: number; d?: number; r?: number[] }): Partial<K> => ({ pos: [(f.x ?? 0) / 360, (f.y ?? 0) / 360, (f.z ?? 0) / 360], half: [(f.w ?? 1280) / 720, (f.h ?? 720) / 720, (f.d ?? 36) / 720], rot: (f.r ?? [0, 0, 0]).map((v) => v * RAD) });
const near = (a: number, b: number, eps = 1e-9) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`);

test('a 3D track: VEGAS\'s fields arrive as they were typed, over time, and the project keeps them', () => {
  const m = motion([{ time: 0n }, { time: 2n * U, ...file({ x: 100, y: -50, z: 300, w: 640, h: 360, d: 72, r: [-60, 30, 720] }), pivot: [1, 0.5, 2], smooth: 0.5, curve: 4 }]);
  const r = importVeg(readVeg(project({ modern: true, motion: m, videoTrack: { mode: 12 }, events })), 'x.veg');
  const t = r.project.tracks[0];
  assert.equal(t.compositeMode, 'source-alpha-3d');
  const k = t.motion3d!.keys;
  assert.equal(k.length, 2);
  assert.deepEqual({ ...k[0], interp: 0, time: 0 }, { interp: 0, time: 0, ...IDENTITY_SPACE });
  assert.equal(k[1].time, 2 * TICKS_PER_SECOND);
  // In pixels and degrees again.
  const px = [k[1].x * 1280, k[1].y * 720, k[1].z * 720, k[1].w * 1280, k[1].h * 720, k[1].d * 720, k[1].rx, k[1].ry, k[1].rz, k[1].px * 1280, k[1].py * 720, k[1].pz * 720];
  [100, -50, 300, 640, 360, 72, -60, 30, 720, 360, 180, 720].forEach((v, i) => near(px[i], v, 1e-6));
  assert.equal(k[1].smoothness, 50);
  // Halfway round the two turns.
  near(spaceAt({ keys: k.map(({ smoothness: _s, ...x }) => ({ ...x, interp: 'linear' as const })) }, TICKS_PER_SECOND).rz, 360, 1e-6);
  assert.ok(r.report.items.some((i) => i.code === 'track-motion-3d-used' && i.status === 'inferred'));
  const again = parseProject(serializeProject({ ...r.project, assets: Object.fromEntries(Object.entries(r.project.assets).map(([id, a]) => [id, { ...a, unresolved: undefined, duration: 60 * TICKS_PER_SECOND, video: { codec: 'x', width: 64, height: 64, fps: 25, rotation: 0 as const } }])) } as Project, '0.4.0'));
  assert.deepEqual(again.tracks[0].motion3d, t.motion3d);
  assert.equal(again.tracks[0].compositeMode, 'source-alpha-3d');
});

test('the same record on a 2D track: drawn flat, its place in space kept for when 3D is chosen', () => {
  const m = motion([{ time: 0n, ...file({ x: 128, z: 90, r: [45, 0, 10] }) }]);
  const r = importVeg(readVeg(project({ modern: true, motion: m, videoTrack: { mode: 4 }, events })), 'x.veg');
  const t = r.project.tracks[0];
  assert.equal(t.compositeMode, undefined);
  near(t.motion!.keys[0].x, 0.1); near(t.motion!.keys[0].rotation, 10, 1e-9);
  near(t.motion3d!.keys[0].z, 0.125); near(t.motion3d!.keys[0].rx, 45, 1e-9);
  assert.ok(r.report.items.some((i) => i.code === 'track-motion-3d-kept' && i.status === 'preserved'));
  // A 2D record at rest in depth adds nothing.
  const flat = importVeg(readVeg(project({ modern: true, motion: motion([{ time: 0n, ...file({ x: 128 }) }]), videoTrack: { mode: 4 }, events })), 'x.veg');
  assert.equal(flat.project.tracks[0].motion3d, undefined);
});

test('how a box stands: a quaternion or an axis with an angle, told apart by length; anything else is not guessed', () => {
  const [s, c] = [Math.sin(20 * RAD), Math.cos(20 * RAD)];
  const same = (v: number[], x: number, y: number, z: number) => [...rotation34(...orientationOf(v)!)].forEach((n, i) => near(n, rotation34(x, y, z)[i], 1e-9));
  same([1, 0, 0, 0], 0, 0, 0);
  // By the right hand about each axis, as the rotation's angles are read.
  same([c, s, 0, 0], 40, 0, 0); same([c, 0, s, 0], 0, 40, 0); same([c, 0, 0, s], 0, 0, 40);
  same([0, 1, 0, 40 * RAD], 0, 40, 0);
  assert.equal(orientationOf([0.5, 0.2, 0, 3]), null);
  assert.equal(orientationOf([NaN, 0, 0, 0]), null);
  const r = importVeg(readVeg(project({ modern: true, motion: motion([{ time: 0n, stand: [2, 0, 0, 5] }]), videoTrack: { mode: 12 }, events })), 'x.veg');
  assert.ok(r.report.items.some((i) => i.code === 'track-motion-3d-orientation' && i.status === 'partial'));
});

test('earlier imports: 3D comes from the chosen file once, never over a mode or a motion chosen here', () => {
  const now = importVeg(readVeg(project({ modern: true, motion: motion([{ time: 0n, ...file({ z: 100, r: [0, 30, 0] }) }]), videoTrack: { mode: 12, parentMode: 12 }, events })), 'x.veg').project;
  assert.equal(now.tracks[0].parentMode, 'source-alpha-3d');
  const old: Project = { ...now, tracks: now.tracks.map((t) => { const { motion3d: _m, compositeMode: _c, parentMode: _p, ...rest } = t; return rest; }) };
  const parts = new Set(['space'] as const);
  assert.equal(reviseNative(old, { parts }).changed.size, 0, 'the project alone does not say');
  const r = reviseNative(old, { parts, original: now });
  assert.equal(r.project.tracks[0].compositeMode, 'source-alpha-3d');
  assert.deepEqual(r.project.tracks[0].motion3d, now.tracks[0].motion3d);
  assert.equal(r.project.tracks[0].motion, old.tracks[0].motion, 'the 2D motion stays');
  assert.equal(reviseNative(r.project, { parts, original: now }).project, r.project, 'nothing the second time');
  const mine: Project = { ...old, tracks: old.tracks.map((t) => (t.type === 'video' ? { ...t, compositeMode: 'screen' as const } : t)) };
  const q = reviseNative(mine, { parts, original: now });
  assert.equal(q.project.tracks[0].compositeMode, 'screen');
  assert.equal(q.edited.get('space'), 1);
});
