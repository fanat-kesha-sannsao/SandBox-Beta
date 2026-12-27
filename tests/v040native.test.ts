/**
 * 0.4.0 readings of a `.veg`: NewBlue's DirectX records, the upright handles of Color Curves, and the Difference that
 * earlier versions drew otherwise. On records written here; the owner's project is used where it is there.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { NEWBLUE } from '../src/core/veg/newblue.ts';
import { mapLegacyFx } from '../src/core/veg/legacyFx.ts';
import { decodeColorCurves } from '../src/core/veg/colorCurves.ts';
import type { MapNote, NativeFx } from '../src/core/veg/nativeFx.ts';
import { reviseNative } from '../src/core/veg/revise.ts';
import { EFFECT_INFO, createEffect, type EffectKind } from '../src/core/effects.ts';
import { curveAt, curvePoints } from '../src/core/curves.ts';
import { importVeg } from '../src/core/veg/import.ts';
import { readVeg } from '../src/core/veg/read.ts';
import { currentCompatibility } from '../src/core/veg/current.ts';
import type { Project, VideoEvent } from '../src/core/model.ts';
import { insertMedia } from '../src/core/edit.ts';
import { sampleProject } from './helpers.ts';

const SIZES: Record<string, number> = {
  'A5D0E7A3-E80B-42DC-ABCC-43D7EA0BE402': 224, '0ABA150B-7B80-4FE6-945D-5F7A74D2BC48': 96, '65D82D1B-0629-4A62-8EB5-BBEA16D56FB2': 48, '26367F65-7462-453A-B16F-F3A90E9D5969': 20,
  'ECCD97FA-0799-4982-9EF1-0C0EC7C58A23': 40, '58FA9B1F-2C60-4CDF-B68F-1DA10F18E199': 8, 'C6001E1F-0DBF-456B-A844-E17EFD873B67': 64, 'EF36937C-ED89-4587-A052-A51F966DA593': 32,
  'DBB1EF99-3DEB-4BBA-8461-A4226CACB4C5': 16, '11C9191D-D44C-4FE9-85BB-3FE627BB4661': 20, 'B0BE237A-5B9F-4F9E-8660-0B5B2F0F5039': 28,
};
const native = (plugin: string, data: Uint8Array): NativeFx => ({ plugin, layout: 'legacy', bypass: false, params: {}, keys: {}, nativeKeys: [], data });
/** A record of parts of one: a quarter everywhere, or as `at` says. */
const record = (size: number, at: Record<number, number> = {}, all = 0.25): Uint8Array => { const d = new DataView(new ArrayBuffer(size)); for (let i = 0; i * 4 < size; i++) d.setFloat32(i * 4, at[i] ?? all, true); return new Uint8Array(d.buffer); };

test('NewBlue\'s records are read by their size and what is in them, and every value stays in its control\'s range', () => {
  assert.deepEqual(Object.keys(NEWBLUE).sort(), Object.keys(SIZES).sort());
  for (const [plugin, size] of Object.entries(SIZES)) {
    const n = NEWBLUE[plugin];
    for (const all of [0, 0.25, 1]) {
      const notes: MapNote[] = [];
      const fx = mapLegacyFx(native(plugin, record(size, {}, all)), notes)!;
      assert.ok(fx, `${n.kind} at ${all}`);
      assert.equal(fx.kind, n.kind);
      assert.equal(fx.bypass, !!n.quiet, `${n.kind}: ${n.quiet ? 'switched off, as VEGAS shows nothing of it' : 'on'}`);
      const p = fx.params as Record<string, unknown>;
      assert.deepEqual(createEffect(fx.kind, fx.params as never).params, p, `${n.kind}: nothing out of range`);
      for (const d of EFFECT_INFO[fx.kind].params) if (d.type === 'number') assert.ok(Number.isFinite(p[d.id]), `${n.kind} ${d.id}`);
    }
    // Another size, a number that is none, one that is no part of anything: kept, not guessed.
    for (const bad of [record(size - 4), record(size + 4), new Uint8Array(0)]) assert.equal(mapLegacyFx(native(plugin, bad), []), null, n.kind);
    for (const v of [NaN, Infinity, 7, -3]) assert.equal(mapLegacyFx(native(plugin, record(size, {}, v)), []), null, `${n.kind} of ${v}`);
    assert.ok(n.basis.length > 30);
  }
});

test('what the settings change: a turn, a color, a center, a kind of warp', () => {
  const at = (plugin: string, size: number, v: Record<number, number>, words: Record<number, number> = {}) => { const b = record(size, v); for (const [i, w] of Object.entries(words)) new DataView(b.buffer).setUint32(Number(i) * 4, w, true); const notes: MapNote[] = []; return { p: mapLegacyFx(native(plugin, b), notes)!.params as Record<string, unknown>, notes }; };
  assert.equal(at('11C9191D-D44C-4FE9-85BB-3FE627BB4661', 20, { 2: 0.5 }).p.angle, 180);
  assert.deepEqual(at('DBB1EF99-3DEB-4BBA-8461-A4226CACB4C5', 16, {}, { 0: 0x0000ff00 }).p.color, [0, 1, 0, 1], 'a Windows color: blue, green, red from the top');
  assert.deepEqual(at('B0BE237A-5B9F-4F9E-8660-0B5B2F0F5039', 28, { 2: 0.75, 3: 0.125 }).p.center, [0.75, 0.125]);
  const z = at('26367F65-7462-453A-B16F-F3A90E9D5969', 20, { 2: 0.9 });
  assert.deepEqual(z.p.center, [0, 0.085], 'where VEGAS draws it from');
  assert.ok(z.notes.some((n) => n.code === 'zoom-center'));
  const w = at('ECCD97FA-0799-4982-9EF1-0C0EC7C58A23', 40, {}, { 8: 99 });
  assert.ok(w.notes.some((n) => n.code === 'warp-kind' && n.status === 'partial'), 'a kind not seen says so');
});

test('an upright handle makes a step at the middle of its two points', () => {
  const point = (x: number, y: number, out: number, up: boolean) => {
    const b = new Uint8Array(104), d = new DataView(b.buffer);
    d.setFloat64(0, x, true); d.setFloat64(8, y, true);
    d.setFloat64(40, -50, true); d.setFloat64(48, up ? -out : 0, true); d.setFloat64(80, 50, true); d.setFloat64(88, out, true);
    if (up) { b[57] = 1; b[97] = 1; }
    return b;
  };
  const make = (up: boolean) => {
    const head = new Uint8Array(20);
    [1, 2, 2, 2, 2].forEach((v, i) => new DataView(head.buffer).setUint32(i * 4, v, true));
    // From black to white with handles that both leave upward: over to the top, then down from below.
    const curve = [point(0, 0, 1, up), point(255, 255, 1, up)];
    return decodeColorCurves(Buffer.concat([head, ...curve, ...curve, ...curve, ...curve]).toString('base64'))!;
  };
  const params = { ...createEffect('color-curves').params } as Record<string, unknown>;
  const [key] = Object.entries(params).find(([, v]) => Array.isArray(v) && (v as number[]).length % 6 === 0 && (v as number[]).length >= 12)!;
  const up = createEffect('color-curves', { [key]: make(true).curves[0] } as never).params as unknown as Record<string, number[]>;
  const flat = createEffect('color-curves', { [key]: make(false).curves[0] } as never).params as unknown as Record<string, number[]>;
  const y = (c: number[], x: number) => Math.min(1, Math.max(0, curveAt(curvePoints(c, 6), x, true)));
  assert.ok(y(up[key], 0.1) > 0.99 && y(up[key], 0.4) > 0.99, 'at the top before the middle');
  assert.ok(y(up[key], 0.6) < 0.01 && y(up[key], 0.9) < 0.01, 'at the bottom after it');
  assert.ok(Math.abs(y(flat[key], 0.5) - 0.5) < 0.02, 'without the mark, the curve it says');
});

test('the Difference of earlier versions stays until it is asked for, and a mode chosen since stays anyway', () => {
  const base = insertMedia(sampleProject(), 'av', 0).project;
  const rec = { kind: 'compositor', plugin: 'C8C5F00A-EA00-429D-8611-9B07E90692D1', name: 'Difference', mapped: 'difference' };
  const with_ = (mode: string): Project => ({ ...base, tracks: base.tracks.map((t) => (t.type === 'video' ? { ...t, compositeMode: mode, native: { records: [rec] } } : t)) } as Project);
  const only = new Set(['modes'] as const);
  const r = reviseNative(with_('difference'), { parts: only });
  assert.equal(r.project.tracks[0].compositeMode, 'difference-2');
  assert.equal(r.project.tracks[0].native!.records![0].mapped, 'difference-2');
  assert.equal(reviseNative(r.project, { parts: only }).project.tracks[0].compositeMode, 'difference-2');
  assert.equal(reviseNative(with_('screen'), { parts: only }).project.tracks[0].compositeMode, 'screen');
  assert.equal(reviseNative(with_('difference'), { parts: new Set() }).project.tracks[0].compositeMode, 'difference');
});

const FLIPPY = new URL('./e2e/media/veg/THE%20EPICNESS%20OF%20FLIPPY%20VEG%20FILE.veg', import.meta.url);
test('THE EPICNESS OF FLIPPY: every NewBlue effect but Wiggle\'s kin is in its chain, the unseen ones off', { skip: !existsSync(FLIPPY) && 'private fixture not present' }, () => {
  const p = importVeg(readVeg(new Uint8Array(readFileSync(FLIPPY))), 'f.veg').project;
  const count = new Map<string, [number, number]>();
  for (const t of p.tracks) for (const e of t.events) if (e.type === 'video') for (const r of e.native?.records ?? []) {
    const n = NEWBLUE[r.plugin.toUpperCase()];
    if (r.kind !== 'video-fx' || !n) continue;
    const fx = (e as VideoEvent).effects.find((x) => x.id === r.mapped)!;
    assert.ok(fx, `${r.name} is in the chain`);
    const c = count.get(n.kind) ?? [0, 0];
    c[fx.bypass ? 1 : 0]++;
    count.set(n.kind, c);
  }
  assert.deepEqual(Object.fromEntries([...count].sort()), { 'dream-glow': [0, 19], earthquake: [2, 0], 'film-look': [7, 0], 'motion-blur': [0, 20], ripple: [1, 0], 'shear-energy': [0, 1], 'spin-blur': [0, 3], warp: [3, 0], 'zoom-blur': [10, 0] } satisfies Partial<Record<EffectKind, [number, number]>>);
  const items = currentCompatibility(p)!.items.filter((i) => i.code === 'fx-quiet');
  assert.equal(items.reduce((n, i) => n + i.count, 0), 43);
});
