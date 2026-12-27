/**
 * 0.4.0 plug-ins: what is read of a picked file (on libraries written here, whole, cut and damaged), what SandBox says
 * of an identity, and an effect of SandBox's put where a kept plug-in was, and taken out again.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readModuleInfo, readPluginFile } from '../src/core/plugins/pe.ts';
import { canStandIn, fingerprintOf, identifyFile, identifyPlugin, knownPlugins, processorName, projectPlugins } from '../src/core/plugins/compat.ts';
import { reevaluateNative, resetStandIns } from '../src/core/veg/recover.ts';
import { currentCompatibility } from '../src/core/veg/current.ts';
import { processingCounts } from '../src/core/veg/summary.ts';
import { parseProjectFile, serializeProject } from '../src/core/projectFile.ts';
import { insertMedia } from '../src/core/edit.ts';
import { createEffect, isEffectKind, isRetired, type Effect } from '../src/core/effects.ts';
import { isAudioEffectKind, isRevisedAudio } from '../src/core/audioEffects.ts';
import { pluginDiagnostics } from '../src/ui/pluginManager.ts';
import type { NativeRecord, Project, VideoEvent } from '../src/core/model.ts';
import { S, sampleProject } from './helpers.ts';

/** A Windows library with these exports and version strings, and no code. */
function library(names: string[], strings: Record<string, string> = {}, wide = true): Uint8Array {
  const out = new Uint8Array(0x4000);
  const d = new DataView(out.buffer);
  const ascii = (at: number, s: string) => { for (let i = 0; i < s.length; i++) out[at + i] = s.charCodeAt(i); };
  d.setUint16(0, 0x5a4d, true); d.setUint32(0x3c, 0x80, true);
  ascii(0x80, 'PE'); d.setUint16(0x84, wide ? 0x8664 : 0x14c, true); d.setUint16(0x86, 1, true);
  const size = wide ? 240 : 224; d.setUint16(0x94, size, true);
  const opt = 0x98; d.setUint16(opt, wide ? 0x20b : 0x10b, true);
  const dir = opt + (wide ? 112 : 96);
  // One section: the address 0x1000 is at 0x400 in the file.
  const sec = opt + size; ascii(sec, '.rdata'); d.setUint32(sec + 8, 0x3000, true); d.setUint32(sec + 12, 0x1000, true); d.setUint32(sec + 16, 0x3000, true); d.setUint32(sec + 20, 0x400, true);
  const at = (rva: number) => rva - 0x1000 + 0x400;
  d.setUint32(dir, 0x1000, true); d.setUint32(dir + 4, 0x200, true);
  d.setUint32(at(0x1000) + 24, names.length, true); d.setUint32(at(0x1000) + 32, 0x1040, true);
  let text = 0x1200;
  names.forEach((n, i) => { d.setUint32(at(0x1040) + i * 4, text, true); ascii(at(text), n); text += n.length + 1; });
  // Resources: type 16 › name 1 › language 0x409 › the version block.
  const rs = 0x2000; d.setUint32(dir + 16, rs, true); d.setUint32(dir + 20, 0x800, true);
  const folder = (o: number, id: number, to: number, sub: boolean) => { d.setUint16(at(rs + o) + 14, 1, true); d.setUint32(at(rs + o) + 16, id, true); d.setUint32(at(rs + o) + 20, (sub ? 0x80000000 : 0) + to, true); };
  folder(0, 16, 0x20, true); folder(0x20, 1, 0x40, true); folder(0x40, 0x409, 0x60, false);
  let v = 0x2100;
  const start = v;
  for (const [k, s] of Object.entries(strings)) {
    const p = at(v);
    let e = 6;
    const utf = (x: string) => { for (const c of x) { d.setUint16(p + e, c.charCodeAt(0), true); e += 2; } e += 2; };
    utf(k); e = (e + 3) & ~3; utf(s);
    d.setUint16(p, e, true); d.setUint16(p + 2, s.length + 1, true); d.setUint16(p + 4, 1, true);
    v += (e + 3) & ~3;
  }
  d.setUint32(at(rs + 0x60), start, true); d.setUint32(at(rs + 0x60) + 4, v - start, true);
  return out;
}
const read = (b: Uint8Array) => { let bytes = 0; return readPluginFile(async (at, n) => { bytes += n; assert.ok(at >= 0 && at + n <= b.length, 'never past the end'); assert.ok(bytes < 1 << 20, 'a bounded amount'); return b.slice(at, at + n); }, b.length); };

test('a plug-in file is told by what it exports, and says its name and version', async () => {
  const a = await read(library(['OfxGetNumberOfPlugins', 'OfxGetPlugin']));
  assert.deepEqual([a.type, a.machine], ['ofx', 'x64 (64 bit)']);
  const v = await read(library(['VSTPluginMain'], { CompanyName: 'Some Maker', FileVersion: '1.2.3.4', ProductName: 'Some Thing' }, false));
  assert.deepEqual([v.type, v.machine, v.version.ProductName, v.version.CompanyName, v.version.FileVersion], ['vst2', 'x86 (32 bit)', 'Some Thing', 'Some Maker', '1.2.3.4']);
  assert.equal((await read(library(['GetPluginFactory', 'InitDll']))).type, 'vst3');
  assert.equal((await read(library(['main']))).type, 'vst2', 'older VST 2 plug-ins export main');
  assert.equal((await read(library(['DllGetClassObject', 'DllRegisterServer']))).type, 'dll');
  assert.equal(identifyFile('x.dll', await read(library(['Other']))).status, 'unknown');
  const hidden = await read(library(['VSTPluginMain'], { ProductName: 'A\u202eB\u0007C\u200b' }));
  assert.equal(hidden.version.ProductName, 'ABC', 'signs that hide or turn text are taken out');
});

test('damaged, cut and foreign files are answered, never walked without end', async () => {
  const good = library(['VSTPluginMain', 'main'], { ProductName: 'X' });
  for (const n of [0, 1, 63, 64, 0x90, 0x98, 0x180, 0x400, 0x410, 0x1500, 0x2000]) await read(good.slice(0, n));
  assert.equal((await read(new TextEncoder().encode('PK\u0003\u0004 not a library at all, and long enough to hold a whole header of one..'))).type, 'none');
  let seed = 5;
  const next = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed % n; };
  for (let i = 0; i < 3000; i++) {
    const b = good.slice();
    for (let k = 0; k < 1 + next(6); k++) { const at = next(4) ? next(0x200) : 0x400 + next(0x1400); b[at] = [0, 255, 128, next(256)][next(4)]; }
    const r = await read(b);
    assert.ok(r.exports.length <= 512 && r.exports.every((s) => s.length <= 128));
  }
  // A resource folder that leads to itself ends.
  const loop = good.slice();
  new DataView(loop.buffer).setUint32(0x400 + 0x1000 + 0x20 + 20, 0x80000020, true);
  assert.deepEqual((await read(loop)).version, {});
});

test('a VST 3 bundle\'s moduleinfo.json is read, with the commas JSON does not allow', () => {
  const m = readModuleInfo('{ "Name": "Thing, ]", "Version": "1.0", "Factory Info": { "Vendor": "Maker", }, "Classes": [ { "CID": "AB", "Category": "Audio Module Class", "Name": "Thing", "Version": "1.0", }, ], }')!;
  assert.deepEqual([m.name, m.vendor, m.classes.length, m.classes[0].category], ['Thing, ]', 'Maker', 1, 'Audio Module Class']);
  for (const bad of ['', '[]', '{}', '{"Classes": 3}', 'null', '{"Classes": [', 'x'.repeat(2 << 20)]) assert.equal(readModuleInfo(bad), null);
  assert.equal(readModuleInfo('{"Classes":[null,3,{"Name":7}]}')!.classes[0].name, '');
  assert.equal(readModuleInfo('{"Name":"a \\",} b","Classes":[ {"Name":"x\\\\" , } , ] , }')!.name, 'a ",} b');
  // A megabyte of what could be a comma to drop takes a moment, not minutes.
  const t = performance.now();
  for (const slow of [`{"Classes":[${', '.repeat(4e5)}`, `{"Classes":["${'\\"'.repeat(4e5)}`, `{"a":1,${' '.repeat(9e5)}x`]) assert.equal(readModuleInfo(slow), null);
  assert.ok(performance.now() - t < 2000);
});

test('an identity is named by its whole id, never by a part of it', () => {
  const at = (scope: 'video' | 'audio', id: string, layout = '') => identifyPlugin(scope, id, layout);
  assert.deepEqual([at('video', 'com.sonycreativesoftware:hsladjust', 'ofx').status, at('video', 'com.sonycreativesoftware:hsladjust', 'ofx').kind], ['verified', 'hsl']);
  assert.equal(at('video', 'com.somebody.else:hsladjust', 'ofx').status, 'unknown', 'another maker\'s plug-in of the same short name');
  const nb = at('video', '{Svfx:com.NewBlue.MEMotionBlur}', 'ofx');
  assert.deepEqual([nb.vendor, nb.format, nb.status, nb.kind, nb.reads], ['NewBlue', 'OFX', 'partial', 'motion-blur', false]);
  assert.equal(at('video', 'com.NewBlue.MEMotionBlurX', 'ofx').status, 'unknown');
  const dx = at('video', '11C9191D-D44C-4FE9-85BB-3FE627BB4661', 'legacy');
  assert.deepEqual([dx.format, dx.reads, dx.kind], ['DirectX', true, 'motion-blur']);
  assert.equal(at('video', '2246E033-7543-42B7-AE6C-AF60237216FA', 'legacy').status, 'unknown');
  const vst = at('audio', '{346F726D-EBEF-644B-0260-0007E95D36FA}');
  assert.deepEqual([vst.name, vst.format, vst.kind, vst.status], ['4ormulator', 'VST2', 'vocoder', 'partial']);
  assert.match(at('audio', '41424344-0000-0000-0260-0007E95D36FA').name, /"ABCD"/);
  assert.equal(at('audio', '346F726D-EBEF-644B-0260-0007E95D36FB').status, 'unknown', 'the same number, not VEGAS\'s form for a VST');
  assert.equal(at('audio', 'ED1B4100-93BE-11D0-AEBC-00A0C9053912').reads, true);
  for (const e of knownPlugins()) {
    assert.ok(e.name && e.basis, e.id);
    assert.ok(e.status !== 'verified', `${e.name}: nothing of another maker is called verified`);
    if (!e.kind) { assert.ok(e.status === 'recognized' || e.status === 'unknown', e.name); assert.ok(e.limits, e.name); continue; }
    assert.ok(e.scope === 'audio' ? isAudioEffectKind(e.kind) && !isRevisedAudio(e.kind) : isEffectKind(e.kind) && !isRetired(e.kind), `${e.name} → ${e.kind}`);
    assert.ok(processorName(e));
  }
});

test('a file is identified by its names, and called what it is', async () => {
  const f = identifyFile('MotionEffects.ofx', await read(library(['OfxGetNumberOfPlugins', 'OfxGetPlugin'])));
  assert.equal(f.entries.length, 10);
  assert.ok(f.entries.some((e) => e.kind === 'zoom-blur') && f.entries.every((e) => e.vendor === 'NewBlue'));
  assert.equal(identifyFile('MotionEffects.ofx', await read(library(['main']))).entries.length, 0, 'the name alone does not make it one');
  const v = identifyFile('IL Vocodex.dll', await read(library(['VSTPluginMain'], { ProductName: 'IL Vocodex' })));
  assert.deepEqual([v.title, v.status, v.entries[0].kind], ['Vocodex', 'partial', 'vocoder']);
  assert.equal(identifyFile('unheard.vst3', await read(library(['GetPluginFactory']))).status, 'unknown');
  assert.equal(fingerprintOf('00'), null);
});

const VST = '346F726D-EBEF-644B-0260-0007E95D36FA';
const NB = '{Svfx:com.NewBlue.MEMotionBlur}';
const rec = (r: Partial<NativeRecord> & { plugin: string; kind: string }): NativeRecord => ({ name: r.plugin, layout: r.kind === 'video-fx' ? 'ofx' : 'legacy', data: 'AAAA', ...r });
/** An event with an effect before Pan/Crop, a kept plug-in between it and Pan/Crop, and one after; an audio event with a VST. */
function kept(): Project {
  let p = insertMedia(sampleProject(), 'av', 0).project;
  const a = createEffect('invert'), b = createEffect('sepia');
  p = { ...p, native: { format: 'veg', file: 'x.veg', label: 'VEGAS', version: 18 } as Project['native'], tracks: p.tracks.map((t) => ({ ...t, events: t.events.map((e) => e.type === 'video'
    ? { ...e, effects: [a, b], panCropIndex: 1, native: { id: 'n1', records: [rec({ kind: 'video-fx', plugin: 'com.sonycreativesoftware:invert', position: 0, mapped: a.id, beforePanCrop: true }), rec({ kind: 'video-fx', plugin: NB, position: 1, beforePanCrop: true, bypass: true }), rec({ kind: 'video-fx', plugin: 'com.sonycreativesoftware:sepia', position: 3, mapped: b.id }), rec({ kind: 'video-fx', plugin: NB, position: 4 })] } }
    : { ...e, native: { id: 'n2', records: [rec({ kind: 'audio-fx', plugin: VST, position: 0 })] } }) })) } as Project;
  return p;
}

test('SandBox\'s effect goes where the plug-in was, off where it was off, and comes out again', () => {
  const p = kept();
  const list = projectPlugins(p);
  const nb = list.find((e) => e.id === NB)!;
  assert.deepEqual(nb.count, { runs: 0, off: 0, standIn: 0, kept: 2, removed: 0 });
  assert.ok(canStandIn(nb) && nb.places.length === 2);
  assert.equal(processingCounts(p).kept, 3);
  assert.equal(reevaluateNative(p).added.size, 0, 'nothing is put in by itself');
  const r = reevaluateNative(p, { standIns: new Map([[NB, 'motion-blur']]) });
  assert.equal([...r.added.values()][0], 2);
  const e = r.project.tracks.flatMap((t) => t.events).find((x): x is VideoEvent => x.type === 'video')!;
  assert.deepEqual(e.effects.map((x) => x.kind), ['invert', 'motion-blur', 'sepia', 'motion-blur']);
  assert.deepEqual([e.panCropIndex, e.effects[1].bypass, e.effects[3].bypass], [2, true, false]);
  assert.deepEqual(projectPlugins(r.project).find((x) => x.id === NB)!.count, { runs: 0, off: 0, standIn: 2, kept: 0, removed: 0 });
  assert.equal(processingCounts(r.project).partial, 2);
  assert.ok(currentCompatibility(r.project)!.items.some((i) => i.code === 'fx-stand-in' && i.count === 2));
  assert.equal(reevaluateNative(r.project, { standIns: new Map([[NB, 'motion-blur']]) }).added.size, 0, 'once');
  // Saved, opened, changed by the person: still taken out whole, with what is around it untouched.
  const again = parseProjectFile(serializeProject(r.project, 'test')).project;
  const back = resetStandIns(again, NB);
  assert.equal(back.taken, 2);
  const was = p.tracks.flatMap((t) => t.events).find((x): x is VideoEvent => x.type === 'video')!;
  const now = back.project.tracks.flatMap((t) => t.events).find((x): x is VideoEvent => x.type === 'video')!;
  assert.deepEqual(now.effects.map((x: Effect) => x.id), was.effects.map((x) => x.id));
  assert.equal(now.panCropIndex, 1);
  assert.deepEqual(now.native!.records!.map((x) => [x.plugin, x.position, x.mapped, x.data]), was.native!.records!.map((x) => [x.plugin, x.position, x.mapped, x.data]));
  assert.equal(resetStandIns(p, NB).taken, 0);
});

test('a plug-in from past Composite gets its effect past Composite, and one read since is told from one put in', () => {
  let p = kept();
  const own = createEffect('sepia'), late = createEffect('invert');
  p = { ...p, tracks: p.tracks.map((t) => (t.type === 'video' ? { ...t, videoEffects: [own], postEffects: [late], native: { ...t.native, records: [rec({ kind: 'video-fx', plugin: 'com.sonycreativesoftware:sepia', position: 0, mapped: own.id }), rec({ kind: 'video-fx', plugin: NB, position: 1 }), rec({ kind: 'video-fx', plugin: NB, position: 2, afterComposite: true }), rec({ kind: 'video-fx', plugin: 'com.sonycreativesoftware:invert', position: 3, mapped: late.id, afterComposite: true })] } } : t)) } as Project;
  const r = reevaluateNative(p, { standIns: new Map([[NB, 'motion-blur']]) });
  const t = r.project.tracks.find((x) => x.type === 'video')!;
  assert.deepEqual([t.videoEffects!.map((x) => x.kind), t.postEffects!.map((x) => x.kind)], [['sepia', 'motion-blur'], ['motion-blur', 'invert']]);
  assert.deepEqual(t.native!.records!.map((x) => [!!x.standIn, x.read]), [[false, undefined], [true, undefined], [true, undefined], [false, undefined]]);
  const again = parseProjectFile(serializeProject(r.project, 'test')).project;
  const back = resetStandIns(again, NB).project.tracks.find((x) => x.type === 'video')!;
  assert.deepEqual([back.videoEffects!.map((x) => x.id), back.postEffects!.map((x) => x.id)], [[own.id], [late.id]]);
  assert.deepEqual(back.native!.records!.map((x) => [x.mapped, x.standIn, x.recovered]), [[own.id, undefined, undefined], [undefined, undefined, undefined], [undefined, undefined, undefined], [late.id, undefined, undefined]]);
});

test('names that every object has are only names', async () => {
  for (const n of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    for (const id of [n, `{Svfx:com.vegascreativesoftware:${n}}`, `{Svfx:com.sonycreativesoftware:${n}}`, `{Svfx:com.NewBlue.${n}}`]) assert.ok(['recognized', 'unknown'].includes(identifyPlugin('video', id, 'ofx', n).status), id);
    assert.equal(identifyFile(`${n}.dll`, await read(library(['VSTPluginMain']))).status, 'unknown', n);
    assert.equal(fingerprintOf(n), null);
    const p = kept();
    const q = { ...p, tracks: p.tracks.map((t) => ({ ...t, events: t.events.map((e) => ({ ...e, native: { id: 'n', records: [rec({ kind: 'video-fx', plugin: `{Svfx:com.vegascreativesoftware:${n}}`, position: 0 })] } })) })) } as Project;
    assert.equal(projectPlugins(q).length, 1);
  }
});

test('an audio effect stands in for a VST, and only of its kind of chain', () => {
  const p = kept();
  const r = reevaluateNative(p, { standIns: new Map([[VST, 'vocoder']]) });
  const e = r.project.tracks.flatMap((t) => t.events).find((x) => x.type === 'audio')!;
  assert.deepEqual((e.effects ?? []).map((x) => x.kind), ['vocoder']);
  assert.equal(reevaluateNative(p, { standIns: new Map([[VST, 'motion-blur']]) }).added.size, 0, 'a video effect is not put on sound');
  assert.equal(reevaluateNative(p, { standIns: new Map([[NB, 'nothing']]) }).added.size, 0);
  assert.equal(resetStandIns(r.project, VST).taken, 1);
});

test('the details for a report hold ids and counts, no settings, names of media or paths', () => {
  const p = kept();
  const text = pluginDiagnostics(projectPlugins(p));
  assert.ok(JSON.parse(text).plugins.length === 4);
  assert.ok(!text.includes('AAAA') && !text.includes('av.bin') && !text.includes('x.veg'));
  assert.ok(S > 0);
});
