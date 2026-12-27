/**
 * 0.4.0: what a project of 0.3.4 keeps when it is opened, what an edit in space may write, and the project a pick on
 * the Video Preview reads from a track in 3D.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { insertMedia, setTrack, setTrackMotion, setTrackSpace } from '../src/core/edit.ts';
import { parseProjectFile, serializeProject } from '../src/core/projectFile.ts';
import { reviseNative } from '../src/core/veg/revise.ts';
import { COMPOSITE_MENU, compositeChoices } from '../src/core/compositing.ts';
import { IDENTITY_SPACE, SPACE_LIMIT, addSpaceKey, createSpace, setSpaceAt } from '../src/core/space.ts';
import { IDENTITY_BOX, createHalo, createMotion, setBoxAt, setHaloAt, DEFAULT_GLOW } from '../src/core/motion.ts';
import { trackInput } from '../src/core/pickInput.ts';
import { createEffect } from '../src/core/effects.ts';
import type { Project, VideoEvent } from '../src/core/model.ts';
import { S, sampleProject } from './helpers.ts';

const picture = (p: Project): VideoEvent => p.tracks.flatMap((t) => t.events).find((e): e is VideoEvent => e.type === 'video')!;
/** A picture with flips set, its Stretch to fill frame on or off. */
function flipped(fill: boolean): Project {
  const p = insertMedia(sampleProject(), 'av', 0).project;
  const e = picture(p);
  const key = { ...e.panCrop.keys[0], flipH: true, flipV: true };
  const panCrop = { ...e.panCrop, keys: [key, { ...key, time: S, w: key.w / 2, flipV: false }], ...(fill ? {} : { fill: false as const }) };
  return { ...p, native: { format: 'veg', file: 'x.veg', label: 'VEGAS', version: 18 } as Project['native'], tracks: p.tracks.map((t) => ({ ...t, events: t.events.map((x) => (x.id === e.id ? { ...x, panCrop, native: { id: 'n1' } } : x)) })) } as Project;
}
/** The project as a file of format `version` has it. */
const as = (p: Project, version: number): Project => { const o = JSON.parse(serializeProject(p, 'test')); o.version = version; return parseProjectFile(JSON.stringify(o)).project; };
const flips = (p: Project) => picture(p).panCrop.keys.map((k) => [!!k.flipH, !!k.flipV]);

test('a flip 0.3.4 did not draw stays undrawn in its projects, and comes back when asked for with the .veg', () => {
  const both = [[true, true], [true, false]], none = [[false, false], [false, false]];
  assert.deepEqual(flips(as(flipped(false), 17)), both, 'a project of this version keeps what was set');
  assert.deepEqual(flips(as(flipped(true), 16)), both, 'with the fill on, flips were always drawn');
  const old = as(flipped(false), 16);
  assert.deepEqual(flips(old), none, 'opened as it was seen');
  // Re-evaluate with the original: only the flips come, on the keys the file has.
  const original = flipped(false);
  const parts = new Set(['pancrop'] as const);
  const r = reviseNative(old, { original, parts });
  assert.deepEqual(flips(r.project), both);
  assert.deepEqual(picture(r.project).panCrop.keys.map((k) => k.w), picture(original).panCrop.keys.map((k) => k.w));
  // Where the person has changed the keys since, theirs stay.
  const moved = { ...old, tracks: old.tracks.map((t) => ({ ...t, events: t.events.map((e) => (e.type === 'video' ? { ...e, panCrop: { ...e.panCrop, keys: e.panCrop.keys.map((k) => ({ ...k, x: k.x + 10 })) } } : e)) })) } as Project;
  assert.deepEqual(flips(reviseNative(moved, { original, parts }).project), none);
  // And nothing to do once done.
  assert.equal(reviseNative(r.project, { original, parts }).project, r.project);
});

test('no edit in space writes a project that does not open again', () => {
  const p = insertMedia(sampleProject(), 'av', 0).project;
  const id = p.tracks.find((t) => t.type === 'video')!.id;
  const wild = { ...IDENTITY_SPACE, x: 9e9, z: -Infinity, w: NaN, rx: 1e30, ry: -1e30, oz: 5e8 };
  const one = setSpaceAt(createSpace(), 0, wild);
  const space = setSpaceAt({ keys: addSpaceKey(one.keys, S) }, S / 2, { ...wild, x: -9e9 });
  assert.equal(space.keys.length, 3);
  for (const k of space.keys) for (const [f, limit] of Object.entries(SPACE_LIMIT)) assert.ok(Math.abs(k[f as 'x']) <= limit, `${f} ${k[f as 'x']}`);
  const motion = { ...setBoxAt(createMotion(), 0, { ...IDENTITY_BOX, x: 1e12, y: NaN, rotation: -1e12 }), glow: { ...setHaloAt(createHalo(DEFAULT_GLOW), 0, { ...DEFAULT_GLOW, x: Infinity, sx: 1e9 }), on: true } };
  const q = setTrackSpace(setTrackMotion(setTrack(p, id, { compositeMode: 'source-alpha-3d' }), id, false, motion), id, false, space);
  const back = parseProjectFile(serializeProject(q, 'test')).project.tracks.find((t) => t.id === id)!;
  assert.deepEqual([back.motion, back.motion3d], [motion, space]);
});

test('a pick on a track in 3D reads its picture where it is in space', () => {
  const p = insertMedia(sampleProject(), 'av', 0).project;
  const id = p.tracks.find((t) => t.type === 'video')!.id;
  const fx = createEffect('invert');
  const q = setTrack(p, id, { compositeMode: 'source-alpha-3d', videoEffects: [fx] });
  assert.equal(trackInput(q, id, fx.id)!.tracks[0].compositeMode, 'source-alpha-3d');
  // Any other mode mixes with what is below, which is not the picture's own.
  assert.equal(trackInput(setTrack(q, id, { compositeMode: 'multiply' }), id, fx.id)!.tracks[0].compositeMode, undefined);
});

test('a mode kept for older projects is offered where it is set, and nowhere else', () => {
  assert.equal(COMPOSITE_MENU.includes('difference'), false);
  assert.equal(compositeChoices('source-alpha'), COMPOSITE_MENU);
  assert.deepEqual(compositeChoices('difference'), [...COMPOSITE_MENU, 'difference']);
});
