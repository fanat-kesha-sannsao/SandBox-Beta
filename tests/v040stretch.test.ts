/**
 * 0.4.0: an imported audio event gets the stretch method its native record names. The numbers are those
 * VEGAS's users found in its internal preferences (veg/nativeStretch.ts); these tests hold the reading,
 * the import, saving, and the correction of earlier imports, not the numbers' truth.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readVeg } from '../src/core/veg/read.ts';
import { importVeg } from '../src/core/veg/import.ts';
import { readStretch } from '../src/core/veg/nativeStretch.ts';
import { reviseNative } from '../src/core/veg/revise.ts';
import { parseProject, serializeProject } from '../src/core/projectFile.ts';
import { needsRun } from '../src/audio/pitch.ts';
import type { AudioEvent, Project } from '../src/core/model.ts';
import { TICKS_PER_SECOND } from '../src/core/time.ts';
import { project, U } from './vegWriter.ts';

const mode = (n: number) => [0, 0, n];
const veg = (sounds: { method: number; rest?: number[]; pitch?: number; rate?: number }[]) => project({
  modern: true, media: [{ id: 1, path: 'C:\\sound.wav' }],
  events: sounds.map((s, i) => ({ kind: 2 as const, start: BigInt(i) * 2n * U, length: U, offset: 0n, id: BigInt(i + 1), pitch: s.pitch ?? 3, ...(s.rate ? { rate: s.rate } : {}), sound: { method: s.method, ...(s.rest ? { rest: s.rest } : {}) } })),
});
test('VEGAS 8 and earlier: events of any method stay transposed at their length, as VEGAS plays them', () => {
  const r = importVeg(readVeg(project({ events: [2, 3, 0].map((m, i) => ({ kind: 2 as const, start: BigInt(i) * 2n * U, length: U, offset: 0n, id: BigInt(i + 1), pitch: -3, sound: { method: m } })) })), 'x.veg');
  const e = audio(r.project);
  assert.equal(e.length, 3);
  assert.ok(e.every((x) => x.stretch === undefined && x.pitch === -300 && needsRun(x)));
});
const audio = (p: Project) => p.tracks.flatMap((t) => t.events).filter((e): e is AudioEvent => e.type === 'audio').sort((a, b) => a.start - b.start);

test('the record: methods and modes by number, and an unknown one never taken for a known one', () => {
  const rest = (n: number) => `0000000000000000${n.toString(16).padStart(2, '0')}000000`;
  const name = (method: number, n?: number) => readStretch({ method, flags: 8, lock: 1, ...(n ? { rest: rest(n) } : {}) }).name;
  assert.deepEqual([0, 1, 2, 3].map((n) => name(2, n)), ['élastique Pro', 'élastique Efficient', 'élastique Soloist (Monophonic)', 'élastique Soloist (Speech)']);
  assert.equal(name(3, 1), 'None');
  assert.deepEqual([0, 2, 18].map((n) => name(0, n)), ['Classic, A01', 'Classic, A03', 'Classic, A19']);
  // A mode past the nineteen, a method VEGAS has no name for, and VEGAS 8's record without a mode.
  assert.equal(readStretch({ method: 0, flags: 8, lock: 1, rest: rest(40) }).name, 'Classic');
  assert.equal(readStretch({ method: 1, flags: 8, lock: 1 }).match, 'unknown');
  assert.equal(readStretch({ method: 77, flags: 8, lock: 1 }).settings, undefined);
  // VEGAS 5 to 8's shorter record (no lock word) has numbers of its own: 3 is not None there (scan.veg's render).
  for (const m of [0, 2, 3]) { const old = readStretch({ method: m, flags: 0 }); assert.equal(old.settings, undefined); assert.equal(old.match, 'unknown'); assert.match(old.name, /VEGAS 8 and earlier/); }
  assert.equal(readStretch({ method: 2, flags: 8, lock: 1, rest: rest(9) }).settings, undefined);
});

test('import: every method becomes real processing, and the event\'s place and length are the file\'s', () => {
  const r = importVeg(readVeg(veg([{ method: 0, rest: mode(2) }, { method: 0, rest: mode(17) }, { method: 2, rest: mode(1) }, { method: 2, rest: mode(3) }, { method: 3, rest: mode(1), rate: 1.5 }, { method: 1, rest: mode(1) }])), 'x.veg');
  const e = audio(r.project);
  assert.deepEqual(e.map((x) => x.stretch), [{ method: 'pieces' }, { method: 'pieces', mode: 'a18' }, undefined, { method: 'quick' }, { method: 'none' }, undefined]);
  assert.deepEqual(e.map(needsRun), [true, true, true, true, false, true]);
  assert.ok(e.every((x) => x.pitch === 300 && x.length === e[0].length));
  assert.equal(e[4].rate, 1.5);
  const codes = r.report.items.map((f) => `${f.code}:${f.status}`);
  assert.ok(codes.includes('stretch-method-Classic, A03:inferred'));
  assert.ok(codes.includes('stretch-none:implemented'));
  assert.ok(codes.includes('stretch-method-unknown-1:partial'));
  // No finding calls SandBox's processing élastique.
  for (const f of r.report.items.filter((x) => x.title.includes('élastique'))) assert.match(f.title, /not zplane's élastique/);
  const heard: Project = { ...r.project, assets: Object.fromEntries(Object.entries(r.project.assets).map(([id, a]) => [id, { ...a, kind: 'audio' as const, video: undefined, unresolved: undefined, duration: TICKS_PER_SECOND * 60, audio: { codec: 'pcm-s16', sampleRate: 48000, channels: 2 } }])) };
  const again = parseProject(serializeProject(heard, '0.4.0'));
  assert.deepEqual(audio(again).map((x) => [x.stretch, x.native?.sound]), e.map((x) => [x.stretch, x.native?.sound]));
});

test('earlier imports: the correction gives the method once, and leaves what was chosen here', () => {
  const now = importVeg(readVeg(veg([{ method: 0, rest: mode(4) }, { method: 3 }, { method: 2, rest: mode(1) }, { method: 0, rest: mode(4) }])), 'x.veg').project;
  // As 0.3.4 imported it: the words kept, no method; the last event's method chosen by hand since.
  const old: Project = { ...now, tracks: now.tracks.map((t) => (t.type !== 'audio' ? t : { ...t, events: t.events.map((e, i) => {
    const { stretch: _s, ...rest } = e as AudioEvent;
    const { read: _r, ...sound } = rest.native!.sound!;
    return { ...rest, native: { ...rest.native!, sound }, ...(i === 3 ? { stretch: { method: 'deep' as const } } : {}) };
  }) })) };
  const parts = new Set(['stretch'] as const);
  const r = reviseNative(old, { parts });
  assert.deepEqual(audio(r.project).map((x) => x.stretch), [{ method: 'pieces', mode: 'a05' }, { method: 'none' }, undefined, { method: 'deep' }]);
  assert.deepEqual([...r.changed.get('stretch')!], [['Classic, A05', 1], ['None', 1]]);
  assert.equal(r.edited.get('stretch'), 1);
  assert.equal(audio(r.project)[2], audio(old)[2], 'an event with nothing to change is the same object');
  // Set back to Smooth by hand afterwards: not offered again.
  const back: Project = { ...r.project, tracks: r.project.tracks.map((t) => (t.type !== 'audio' ? t : { ...t, events: t.events.map((e, i) => { const { stretch: _s, ...rest } = e as AudioEvent; return i < 2 ? rest : e; }) })) };
  assert.equal(reviseNative(back, { parts }).changed.get('stretch'), undefined);
  // 0.3.3 and earlier kept no words: from the chosen file.
  const older: Project = { ...old, tracks: old.tracks.map((t) => (t.type !== 'audio' ? t : { ...t, events: t.events.map((e) => { const { stretch: _s, ...rest } = e as AudioEvent; const { sound: _n, ...native } = rest.native!; return { ...rest, native }; }) })) };
  assert.equal(reviseNative(older, { parts }).changed.get('stretch'), undefined);
  assert.equal(audio(reviseNative(older, { parts, original: now }).project)[1].stretch?.method, 'none');
});
