/**
 * 0.4.0's Bitcrusher, Vocoder and Formant Filter: identities and formats, then the sound: finite,
 * independent of how it is cut into blocks, neutral where it should be, and what each control says.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AUDIO_EFFECT_INFO, applyAudioChain, createAudioEffect, effectHistory, neutralEffect, type AudioEffect, type AudioEffectKind } from '../src/core/audioEffects.ts';
import { AUDIO_INFO_040, AUDIO_KINDS_040 } from '../src/core/audioFx040.ts';
import { componentById } from '../src/core/components.ts';
import { createProject } from '../src/core/model.ts';
import { addTrack } from '../src/core/edit.ts';
import type { Params } from '../src/core/params.ts';
import { parseProjectFile, serializeProject } from '../src/core/projectFile.ts';
import { sampleTicks } from '../src/core/time.ts';

const fx = (kind: string, params: Params = {}) => createAudioEffect(kind as AudioEffectKind, params);
type Sound = (from: number, n: number, sr: number) => [Float32Array, Float32Array];
const both = (f: (t: number, sr: number) => number): Sound => (from, n, sr) => { const b = Float32Array.from({ length: n }, (_, i) => (from + i < 0 ? 0 : f(from + i, sr))); return [b, b.slice()]; };
const tone = (hz: number, level = 0.5) => both((t, sr) => level * Math.sin((2 * Math.PI * hz * t) / sr));
/** Syllables: a buzzing note that comes and goes, with some hiss. */
const speech = both((t, sr) => { const on = Math.max(0, Math.sin((2 * Math.PI * 3 * t) / sr)); let v = 0; for (let k = 1; k <= 12; k++) v += Math.sin((2 * Math.PI * 140 * k * t) / sr) / k; return 0.25 * on * v + 0.02 * (((Math.sin(t * 12.9898) * 43758.5453) % 1)); });
const run = (chain: AudioEffect[], from: number, n: number, input: Sound, sr = 48000) => { const [l, r] = input(from, n, sr); applyAudioChain(chain, from, n, sampleTicks(sr), l, r); return [l, r] as const; };
const rms = (b: Float32Array, a = 0, z = b.length) => { let s = 0; for (let i = a; i < z; i++) s += b[i] * b[i]; return Math.sqrt(s / (z - a)); };
/** The level of one frequency in a stretch (Hann window). */
const at = (b: Float32Array, hz: number, sr = 48000) => { let [re, im, w] = [0, 0, 0]; for (let i = 0; i < b.length; i++) { const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / b.length); re += h * b[i] * Math.cos((2 * Math.PI * hz * i) / sr); im += h * b[i] * Math.sin((2 * Math.PI * hz * i) / sr); w += h; } return (2 * Math.hypot(re, im)) / w; };
const near = (a: number, b: number, e: number, what = '') => assert.ok(Math.abs(a - b) <= e, `${what}: ${a} against ${b}`);

test('the three effects: a place in the catalogue, presets in range, saved in format 17 and refused before', () => {
  const base = addTrack(createProject(), 'audio').project;
  for (const kind of AUDIO_KINDS_040) {
    const c = componentById(kind, 'audio-fx')!;
    assert.ok(c.description.length > 40 && c.presets.length > 3, kind);
    assert.deepEqual(fx(kind).params, AUDIO_EFFECT_INFO[kind].defaults);
    for (const p of c.presets) for (const [id, v] of Object.entries(p.params)) assert.deepEqual((fx(kind, p.params).params as Params)[id], v, `${kind}, ${p.name}, ${id}`);
    const p = { ...base, tracks: base.tracks.map((t) => (t.type === 'audio' ? { ...t, audioEffects: [fx(kind, c.presets[1].params)] } : t)) };
    const text = serializeProject(p, 'test');
    assert.deepEqual(parseProjectFile(text).project, p);
    assert.throws(() => parseProjectFile(JSON.stringify({ ...JSON.parse(text), version: 16 })), /kind/);
  }
});

test('every preset is finite and as loud as it should be, at 44.1 and 48 kHz', () => {
  for (const sr of [44100, 48000]) for (const kind of AUDIO_KINDS_040) for (const preset of AUDIO_INFO_040[kind].presets) {
    const [l, r] = run([fx(kind, preset.params)], 0, sr, speech, sr);
    for (const b of [l, r]) {
      assert.ok(b.every(Number.isFinite), `${kind}, ${preset.name}`);
      const level = 20 * Math.log10(rms(b) / rms(speech(0, sr, sr)[0]));
      assert.ok(level > -20 && level < 16, `${kind}, ${preset.name}: ${level.toFixed(1)} dB against what went in`);
    }
  }
});

test('a sample does not depend on where a run starts, once its history has passed; nor do keyframes make it', () => {
  const list: [string, AudioEffect][] = AUDIO_KINDS_040.flatMap((kind) => [{ name: 'default', params: {} as Params }, ...AUDIO_INFO_040[kind].presets].map((p): [string, AudioEffect] => [`${kind}, ${p.name}`, fx(kind, p.params)]));
  const S = 48000;
  const key = (s: number, value: number) => ({ time: s * S * sampleTicks(S), interp: 'linear' as const, value });
  list.push(['vocoder with a gliding note', { ...fx('vocoder'), anim: { note: [key(0, 40), key(8, 64)], formant: [key(1, 0), key(6, 7)] } } as AudioEffect]);
  list.push(['bitcrusher with a falling rate', { ...fx('bitcrusher', { filter: true }), anim: { rate: [key(0, 30000), key(8, 4000)] } } as AudioEffect]);
  list.push(['formant filter swinging faster', { ...fx('formant-filter', { rate: 1 }), anim: { rate: [key(0, 1), key(6, 9)] } } as AudioEffect]);
  for (const [name, e] of list) {
    const pre = Math.ceil((effectHistory(e) + 0.02) * S);
    const [from, n] = [240000, 4800];
    const a = run([e], from - pre, pre + n, speech);
    const b = run([e], from - pre - 31234, pre + 31234 + n, speech);
    let off = 0;
    for (let i = 0; i < n; i++) off = Math.max(off, Math.abs(a[0][pre + i] - b[0][pre + 31234 + i]), Math.abs(a[1][pre + i] - b[1][pre + 31234 + i]));
    assert.ok(off < 0.002, `${name}: ${off.toFixed(5)} with ${(pre / S).toFixed(2)} s of history`);
  }
});

test('neutral settings leave the sound alone and are skipped; a silence stays one', () => {
  for (const kind of AUDIO_KINDS_040) {
    const e = fx(kind, { mix: 0 });
    assert.ok(neutralEffect(e), kind);
    assert.deepEqual(run([e], 0, 3000, speech)[0], speech(0, 3000, 48000)[0]);
  }
  for (const [kind, q] of [['bitcrusher', {}], ['vocoder', { carrier: 'saw' }], ['formant-filter', {}]] as const) assert.equal(rms(run([fx(kind, q)], 0, 48000, both(() => 0))[0]), 0, kind);
});

test('Bitcrusher: its bits are its steps, its rate how long it holds, its filter takes the reflections away', () => {
  const crushed = run([fx('bitcrusher', { bits: 3, rate: 48000 })], 0, 9600, tone(440, 0.9))[0];
  const steps = new Set([...crushed].map((v) => Math.round(v * 1e6)));
  assert.deepEqual([...steps].sort((a, b) => a - b), [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1].map((v) => v * 1e6 + 0));
  const held = run([fx('bitcrusher', { bits: 16, rate: 6000 })], 0, 9600, tone(730, 0.8))[0];
  let same = 0;
  for (let i = 1; i < held.length; i++) if (held[i] === held[i - 1]) same++;
  near(same / held.length, 7 / 8, 0.002, 'seven of eight samples hold');
  // 2 kHz read 6000 times a second also stands at 4 and 8 kHz.
  const whistle = run([fx('bitcrusher', { bits: 16, rate: 6000 })], 0, 24000, tone(2000))[0];
  const dull = run([fx('bitcrusher', { bits: 16, rate: 6000, filter: true })], 0, 24000, tone(2000))[0];
  assert.ok(at(whistle, 4000) > 0.15 && at(dull, 4000) < 0.05 && at(dull, 2000) > 0.3, `${at(whistle, 4000)} ${at(dull, 4000)} ${at(dull, 2000)}`);
});

test('Vocoder: the carrier\'s note with the voice\'s bands and times; Formant moves the bands, the right channel can carry', () => {
  // A voice of one tone near 1 kHz: a 200 Hz carrier comes through where the voice is, and nowhere else.
  const q = { carrier: 'saw', chord: 'one', note: 69 + 12 * Math.log2(200 / 440), noise: 0, clear: 0, bands: 24, formant: 0 };
  const [out] = run([fx('vocoder', q)], 0, 48000, tone(1000));
  const body = out.subarray(24000);
  assert.ok(at(body, 1000) > 6 * at(body, 200) && at(body, 1000) > 20 * at(body, 3000), `${at(body, 1000)} against ${at(body, 200)} and ${at(body, 3000)}`);
  assert.ok(at(body, 1000) > 0.02);
  const up = run([fx('vocoder', { ...q, formant: 12, width: 0.5 })], 0, 48000, tone(1000))[0].subarray(24000);
  assert.ok(at(up, 2000) > 3 * at(up, 1000) && at(up, 2000) > 3 * at(up, 4000), `an octave up: ${at(up, 1000)} ${at(up, 2000)} ${at(up, 4000)}`);
  // It closes within its release.
  const burst = both((t, sr) => (t < 24000 ? 0.5 * Math.sin((2 * Math.PI * 1000 * t) / sr) : 0));
  const tail = run([fx('vocoder', { ...q, release: 20 })], 0, 48000, burst)[0];
  assert.ok(rms(tail, 12000, 24000) > 100 * rms(tail, 36000, 48000));
  // The right channel's 440 Hz speaks when the left one does.
  const pair: Sound = (from, n, sr) => [tone(440)(from, n, sr)[0], tone(440, 0.6)(from, n, sr)[0]];
  const outer = run([fx('vocoder', { ...q, carrier: 'right' })], 0, 48000, pair)[1].subarray(24000);
  assert.ok(at(outer, 440) > 0.05, `${at(outer, 440)}`);
  const silent: Sound = (from, n, sr) => [new Float32Array(n), tone(440, 0.6)(from, n, sr)[0]];
  assert.ok(rms(run([fx('vocoder', { ...q, carrier: 'right' })], 0, 48000, silent)[1]) < 1e-6, 'no voice, no sound');
});

test('Formant Filter: a vowel\'s peaks, moved by its size, swinging at its rate', () => {
  const hiss = both((t) => 0.4 * (((Math.sin(t * 78.233) * 43758.5453) % 1)));
  const band = (b: Float32Array, hz: number) => { let s = 0; for (let k = -6; k <= 6; k++) s += at(b, hz * 2 ** (k / 60)) ** 2; return Math.sqrt(s / 13); };
  const a = run([fx('formant-filter', { from: 'a', morph: 0 })], 0, 48000, hiss)[0].subarray(8000);
  assert.ok(band(a, 650) > 3 * band(a, 300) && band(a, 1080) > 2 * band(a, 1700), `${band(a, 650)} ${band(a, 300)} ${band(a, 1080)} ${band(a, 1700)}`);
  const i = run([fx('formant-filter', { from: 'i', morph: 0 })], 0, 48000, hiss)[0].subarray(8000);
  assert.ok(band(i, 290) > 3 * band(i, 650));
  const small = run([fx('formant-filter', { from: 'a', morph: 0, size: 12 })], 0, 48000, hiss)[0].subarray(8000);
  assert.ok(band(small, 1300) > 3 * band(small, 650));
  const swing = run([fx('formant-filter', { from: 'a', to: 'i', rate: 2 })], 0, 48000, hiss)[0];
  assert.ok(band(swing.subarray(0, 2400), 650) > 2 * band(swing.subarray(10800, 13200), 650), 'after a quarter of a second it is at the other vowel');
});
