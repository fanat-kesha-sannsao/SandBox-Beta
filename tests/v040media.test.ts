/**
 * 0.4.0 movies SandBox decodes itself (ProRes, QuickTime Animation, PNG): frames written here by hand, damaged and cut
 * ones, and, when the end-to-end media are there (tests/e2e/make_media.sh), every frame of real movies against the
 * picture they were made from, transparency and hidden colors included.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { BufferSource, EncodedPacketSink, Input, QTFF } from 'mediabunny';
import { FrameWorker, unwhite, type OwnFormat } from '../src/media/mov/work.ts';
import { AnimationDecoder } from '../src/media/mov/qtrle.ts';
import { decodePng } from '../src/media/mov/png.ts';
import { pictureDescriptions } from '../src/media/mov/boxes.ts';
import { frameAlpha } from '../src/media/mov/decoders.ts';
import { asfStreams, isAsf } from '../src/media/asf.ts';
import { setAssetAlpha, replaceAsset } from '../src/core/edit.ts';
import { parseProjectFile, serializeProject } from '../src/core/projectFile.ts';
import { asset, sampleProject } from './helpers.ts';

const wasm = async () => readFileSync(new URL('../src/media/mov/prores.wasm', import.meta.url));
const worker = () => new FrameWorker(wasm);

/** A ProRes 4:2:2 frame of this size with these pictures. */
function prores(width: number, height: number, interlace: number, pictures: number[][]): Uint8Array {
  const f = [0, 0, 0, 0, ...Buffer.from('icpf'), 0, 20, 0, 0, ...Buffer.from('test'), width >> 8, width & 255, height >> 8, height & 255, 0x80 | (interlace << 2), 0, 0, 0, 0, 0, 0, 0];
  for (const p of pictures) f.push(...p);
  return Uint8Array.from(f);
}
const flat = [0x40, 0, 0, 0, 10, 0, 1, 0x30, 0, 0];

test('a ProRes frame without data is grey; its size and its fields are bounded', async () => {
  const w = worker();
  // A slice of no bytes is left out: a frame where none decodes is refused.
  await assert.rejects(w.decode({ format: 'prores', data: prores(16, 16, 0, [flat]) }), /damaged/);
  // One slice that says its three parts are empty: grey.
  const empty = [0x40, 0, 0, 0, 16, 0, 1, 0x00, 0, 6, 0x30, 1, 0, 0, 0, 0];
  const g = await w.decode({ format: 'prores', data: prores(16, 16, 0, [empty]) });
  assert.deepEqual([g.width, g.height, g.alpha], [16, 16, false]);
  assert.ok(g.rgba.every((v, i) => (i % 4 === 3 ? v === 255 : v === 130)), `${[...g.rgba.slice(0, 4)]}`);
  // One row, two fields: the one without rows is passed over, whichever comes first.
  const none = [0x40, 0, 0, 0, 8, 0, 0, 0x00];
  assert.equal((await w.decode({ format: 'prores', data: prores(16, 1, 2, [none, empty]) })).height, 1);
  assert.equal((await w.decode({ format: 'prores', data: prores(16, 1, 1, [empty, none]) })).height, 1);
  await assert.rejects(w.decode({ format: 'prores', data: prores(65535, 65535, 0, []) }), /too large/);
  await assert.rejects(w.decode({ format: 'prores', data: new Uint8Array(64) }), /Not a ProRes/);
  await assert.rejects(w.decode({ format: 'prores', data: new Uint8Array(0) }), /Not a ProRes/);
});

/** An Animation frame of whole lines: each a run of one pixel and one written out. */
const rle = (lines: number[][], first?: number): Uint8Array => {
  const body = [...(first === undefined ? [0, 0] : [0, 8, first >> 8, first & 255, 0, 0, 0, lines.length, 0, 0]), ...lines.flat()];
  return Uint8Array.from([0, 0, 0, body.length + 4, ...body]);
};

test('Animation frames change what they name and keep the rest', () => {
  const d = new AnimationDecoder(4, 2, 32);
  // Alpha comes first. Line 1: a run of three clear reds, one written pixel; line 2: skip one, two written, a run.
  d.decode(rle([[1, 0xfd, 0, 200, 0, 0, 1, 128, 1, 2, 3, 0xff], [2, 2, 255, 9, 8, 7, 255, 6, 5, 4, 0xff, 0xff, 7, 7, 7, 0xff].slice(0, 11)]));
  assert.deepEqual([...d.rgba.slice(0, 16)], [200, 0, 0, 0, 200, 0, 0, 0, 200, 0, 0, 0, 1, 2, 3, 128]);
  assert.deepEqual([...d.rgba.slice(16)], [0, 0, 0, 0, 9, 8, 7, 255, 6, 5, 4, 255, 0, 0, 0, 0]);
  d.decode(rle([[4, 1, 10, 20, 30, 40, 0xff]], 1));
  assert.deepEqual([...d.rgba.slice(28)], [20, 30, 40, 10], 'one pixel of the second line');
  assert.deepEqual([...d.rgba.slice(20, 24)], [9, 8, 7, 255], 'the ones beside it stay');
  d.decode(new Uint8Array(4));
  // A zero in a line skips on.
  d.decode(rle([[1, 1, 1, 1, 1, 1, 0, 2, 1, 2, 2, 2, 2, 0xff]], 0));
  assert.deepEqual([...d.rgba.slice(0, 12)], [1, 1, 1, 1, 200, 0, 0, 0, 2, 2, 2, 2]);
  d.reset();
  assert.ok(d.rgba.every((v) => v === 0));
  const s = new AnimationDecoder(2, 1, 16);
  s.decode(rle([[1, 1, 0x7c, 0x1f, 0xff]]));
  assert.deepEqual([...s.rgba], [255, 0, 255, 255, 0, 0, 0, 255]);
  const g = new AnimationDecoder(6, 1, 40);
  g.decode(rle([[1, 2, 255, 254, 253, 252, 0, 1, 2, 3, 0xff]]));
  assert.deepEqual([...g.rgba].filter((_, i) => i % 4 === 0), [0, 1, 2, 3, 255, 254], 'greys, dark ones high');
  for (const depth of [1, 2, 4, 8, 34, 36, 0, 7]) assert.throws(() => new AnimationDecoder(4, 4, depth), /not supported/);
  assert.throws(() => new AnimationDecoder(60000, 60000, 32), /too large/);
});

test('damaged Animation frames end in an error, never outside the picture', () => {
  const good = rle([[1, 0xfd, 0, 200, 0, 0, 1, 128, 1, 2, 3, 0xff], [2, 2, 255, 9, 8, 7, 255, 6, 5, 4, 0xff]]);
  let seed = 3;
  const next = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >> 8) % n; };
  let bad = 0;
  for (let i = 0; i < 20000; i++) {
    const d = new AnimationDecoder(4, 2, 32);
    const b = good.slice(0, next(5) ? good.length : next(good.length + 1));
    for (let k = 0; k < 1 + next(3) && b.length; k++) b[next(b.length)] = next(256);
    try { d.decode(b); } catch (e) { assert.match((e as Error).message, /Animation/); bad++; }
  }
  assert.ok(bad > 1000);
});

/** A PNG of raw lines (each with its filter's number first). */
function png(width: number, height: number, depth: number, color: number, lines: number[], extra: [string, number[]][] = [], interlace = 0): Uint8Array {
  const chunk = (type: string, body: Uint8Array | number[]) => { const b = Buffer.alloc(12 + body.length); b.writeUInt32BE(body.length, 0); b.write(type, 4, 'latin1'); b.set(body, 8); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = depth; head[9] = color; head[12] = interlace;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), ...extra.map(([t, b]) => chunk(t, b)), chunk('IDAT', deflateSync(Uint8Array.from(lines))), chunk('IEND', [])]));
}

test('PNG frames keep the color under what is clear; every filter and kind of pixel', async () => {
  const a = await decodePng(png(2, 5, 8, 6, [0, 10, 20, 30, 0, 40, 50, 60, 128, 1, 5, 5, 5, 5, 1, 1, 1, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 3, 2, 2, 2, 2, 2, 2, 2, 2, 4, 1, 1, 1, 1, 1, 1, 1, 1]));
  assert.deepEqual([...a.rgba.slice(0, 8)], [10, 20, 30, 0, 40, 50, 60, 128]);
  assert.deepEqual([...a.rgba.slice(8, 16)], [5, 5, 5, 5, 6, 6, 6, 6]);
  assert.deepEqual([...a.rgba.slice(16, 24)], [6, 6, 6, 6, 7, 7, 7, 7]);
  assert.deepEqual([...a.rgba.slice(24, 32)], [5, 5, 5, 5, 8, 8, 8, 8]);
  assert.deepEqual([...a.rgba.slice(32, 40)], [6, 6, 6, 6, 9, 9, 9, 9]);
  assert.equal(a.alpha, true);
  assert.deepEqual([...(await decodePng(png(1, 1, 16, 4, [0, 128, 0, 1, 1]))).rgba], [128, 128, 128, 1], 'grey with alpha, 16 bits');
  assert.deepEqual([...(await decodePng(png(4, 1, 1, 0, [0, 0b10100000]))).rgba].filter((_, i) => i % 4 === 0), [255, 0, 255, 0]);
  const p = await decodePng(png(3, 1, 2, 3, [0, 0b00011000], [['PLTE', [1, 2, 3, 4, 5, 6, 7, 8, 9]], ['tRNS', [255, 0]]]));
  assert.deepEqual([...p.rgba], [1, 2, 3, 255, 4, 5, 6, 0, 7, 8, 9, 255]);
  assert.deepEqual([...(await decodePng(png(2, 1, 8, 2, [0, 1, 2, 3, 4, 5, 6], [['tRNS', [0, 1, 0, 2, 0, 3]]]))).rgba], [1, 2, 3, 0, 4, 5, 6, 255]);
  await assert.rejects(decodePng(png(2, 1, 8, 6, [0, 1, 2])), /cut/);
  await assert.rejects(decodePng(png(2, 1, 8, 6, [9, 1, 2, 3, 4, 5, 6, 7, 8])), /damaged/);
  await assert.rejects(decodePng(png(2, 1, 8, 6, [0, 1, 2, 3, 4, 5, 6, 7, 8], [], 1)), /Interlaced/);
  await assert.rejects(decodePng(png(60000, 60000, 8, 6, [0])), /too large/);
  await assert.rejects(decodePng(new Uint8Array(40)), /Not a PNG/);
  // Far more data than the picture needs is not unpacked.
  assert.equal((await decodePng(png(1, 1, 8, 0, new Array(5_000_000).fill(0)))).rgba.length, 4);
});

test('colors over white are made straight', () => {
  const p = Uint8Array.from([155, 205, 255, 128, 255, 255, 255, 0, 9, 9, 9, 255]);
  unwhite(p);
  assert.deepEqual([...p], [56, 155, 255, 128, 0, 0, 0, 0, 9, 9, 9, 255]);
});

test('whether a frame has transparency is in its header, or in colors named clear', () => {
  const png = (color: number, ...chunks: string[]) => { const b = new Uint8Array(33 + chunks.length * 12); b[25] = color; b[11] = 13; chunks.forEach((c, i) => b.set(Buffer.from(c), 37 + i * 12)); return b; };
  for (const [color, chunks, has] of [[6, [], true], [4, [], true], [2, ['IDAT'], false], [3, ['PLTE', 'tRNS', 'IDAT'], true], [3, ['PLTE', 'IDAT', 'tRNS'], false], [2, [], false]] as const) { assert.equal(frameAlpha('png', png(color, ...chunks)), has, `${color} ${chunks}`); }
  const pr = (n: number) => { const b = new Uint8Array(40); b[25] = n; return b; };
  assert.deepEqual([0, 1, 2, 3, 0x12].map((n) => frameAlpha('prores', pr(n))), [false, true, true, false, true]);
  assert.equal(frameAlpha('avc1', pr(1)), false);
  for (let n = 0; n < 26; n++) assert.equal(frameAlpha('png', new Uint8Array(n)), false);
});

test('how transparency is read is the entry\'s own: saved, kept on Replace, checked when opened', () => {
  let p = sampleProject();
  p = { ...p, assets: { ...p.assets, av: { ...p.assets.av, video: { ...p.assets.av.video!, alpha: true } } } };
  assert.equal(setAssetAlpha(p, 'av', null), p);
  assert.equal(setAssetAlpha(p, 'snd', 'ignore'), p, 'sound has none');
  const q = setAssetAlpha(p, 'av', 'premultiplied');
  const back = parseProjectFile(serializeProject(q, 'test')).project;
  assert.deepEqual([back.assets.av.alpha, back.assets.av.video!.alpha], ['premultiplied', true]);
  assert.equal(replaceAsset(q, 'av', asset('new', 'video', 10), false).assets.av.alpha, 'premultiplied');
  assert.equal(setAssetAlpha(q, 'av', null).assets.av.alpha, undefined);
  const bad = JSON.parse(serializeProject(q, 'test')) as { project?: unknown };
  assert.throws(() => parseProjectFile(JSON.stringify(bad).replace('"premultiplied"', '"sideways"')), /transparency/);
});

const MEDIA = new URL('./e2e/media/mov/', import.meta.url);
const movie = (name: string) => { const url = new URL(name, MEDIA); return existsSync(url) ? new Uint8Array(readFileSync(url)) : null; };
/** The picture frame `n` of the movies was made as (make_media.sh). */
const made = (x: number, y: number, n: number): number[] => {
  if (y < 20) { const v = 255 * (Math.floor(n / 2 ** Math.floor(x / 40)) % 2); return [v, v, v, 255]; }
  return [Math.trunc((x * 255) / 320), Math.trunc((y * 255) / 180), 128, Math.max(0, Math.min(255, (x - 80 - n) * 4))];
};

for (const [name, format, lossless] of [
  ['prores4444.mov', 'prores', 0], ['prores4444xq8.mov', 'prores', 0], ['prores422.mov', 'prores', 0], ['prores422i.mov', 'prores', 0],
  ['animation32.mov', 'qtrle', 1], ['animation24.mov', 'qtrle', 1], ['animation16.mov', 'qtrle', 0], ['png32.mov', 'png', 1], ['png64.mov', 'png', 1],
] as [string, OwnFormat, number][]) {
  const bytes = movie(name);
  test(`${name}: every frame is the one it was made from, at its time`, { skip: !bytes }, async () => {
    const input = new Input({ source: new BufferSource(bytes!), formats: [QTFF] });
    const track = (await input.getPrimaryVideoTrack())!;
    const said = (await pictureDescriptions(async (at, n) => bytes!.slice(at, at + n), bytes!.length)).get(track.id)!;
    const w = worker();
    const sink = new EncodedPacketSink(track);
    let n = 0;
    let far = 0;
    for await (const packet of sink.packets()) {
      assert.ok(Math.abs(packet.timestamp - n / 30) < 1e-6);
      if (!n) assert.equal(format === 'qtrle' ? said.depth === 32 : frameAlpha(format, packet.data), /32|64|4444/.test(name) && !/422/.test(name));
      const f = await w.decode({ format, data: packet.data, session: 1, width: 320, height: 180, depth: said.depth, key: packet.type === 'key', matrix: 0 });
      assert.deepEqual([f.width, f.height], [320, 180]);
      for (let y = 2; y < 180; y += 11) for (let x = 3; x < 320; x += 7) {
        // Lossy pictures are looked at away from the edges of the blocks and of their row.
        if (format === 'prores' && ((y > 12 && y < 32) || (y < 20 && x % 40 > 28) || (y < 20 && x % 40 < 12))) continue;
        const want = made(x, y, n), at = (y * 320 + x) * 4;
        for (let c = 0; c < 4; c++) {
          if (c === 3 && !f.alpha) { assert.equal(f.rgba[at + 3], 255); continue; }
          far = Math.max(far, Math.abs(f.rgba[at + c] - want[c]));
        }
      }
      n++;
    }
    assert.equal(n, 60);
    // 5 bits a color, dithered by the encoder, are up to 16 apart; ProRes and its 10-bit video levels a few.
    assert.ok(far <= (lossless ? 1 : said.depth === 16 ? 16 : 8), `up to ${far} apart`);
    input.dispose();
  });
}

test('ProRes frames damaged in every way give a picture or a reason', { skip: !movie('prores4444.mov') }, async () => {
  const bytes = movie('prores4444.mov')!;
  const input = new Input({ source: new BufferSource(bytes), formats: [QTFF] });
  const first = (await new EncodedPacketSink((await input.getPrimaryVideoTrack())!).getFirstPacket())!.data;
  const w = worker();
  let seed = 9, bad = 0, part = 0;
  const next = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >> 8) % n; };
  for (let i = 0; i < 1500; i++) {
    const b = first.slice(0, next(6) ? first.length : next(first.length));
    for (let k = 0; k < 1 + next(8) && b.length; k++) b[next(3) ? next(Math.min(400, b.length)) : next(b.length)] = next(256);
    // A larger picture than the frame has data for costs memory, not a crash; keep the sizes small here.
    if (b.length > 20) { b[16] = 1; b[18] = 0; }
    try { const f = await w.decode({ format: 'prores', data: b }); if (f.damaged) part++; assert.equal(f.rgba.length, f.width * f.height * 4); } catch (e) { assert.ok(!(e instanceof WebAssembly.RuntimeError), String(e)); bad++; }
  }
  assert.ok(bad > 20 && part > 20, `${bad} ${part}`);
  // After all that the same decoder still decodes a whole one.
  assert.equal((await w.decode({ format: 'prores', data: first })).damaged, undefined);
  input.dispose();
});

test('what a file states of its transparency is read, and headers that lie are answered', { skip: !movie('straight-stated.mov') }, async () => {
  const say = async (b: Uint8Array) => [...(await pictureDescriptions(async (at, n) => b.slice(at, at + n), b.length)).values()];
  assert.equal((await say(movie('straight-stated.mov')!))[0].alpha, 'straight');
  assert.equal((await say(movie('premultiplied-stated.mov')!))[0].alpha, 'premultiplied');
  assert.equal((await say(movie('animation32.mov')!))[0].alpha, undefined);
  const b = movie('animation32.mov')!;
  const moov = Buffer.from(b).lastIndexOf('moov') - 4;
  const head = Buffer.concat([Buffer.from([0, 0, 0, 8]), Buffer.from('free'), b.slice(moov)]);
  assert.equal((await say(new Uint8Array(head)))[0].format, 'rle ');
  let seed = 7;
  const next = (n: number) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >> 8) % n; };
  for (let i = 0; i < 2000; i++) { const x = new Uint8Array(head).slice(0, next(4) ? head.length : next(head.length)); for (let k = 0; k < 1 + next(4) && x.length; k++) x[next(Math.min(700, x.length))] = next(256); await say(x); }
});

test('a Windows Media file is named by what it holds', { skip: !movie('wmv2.wmv') }, () => {
  const b = movie('wmv2.wmv')!;
  assert.ok(isAsf(b));
  assert.deepEqual(asfStreams(b.slice(0, 1 << 18)), { video: 'Windows Media Video 8', audio: 'Windows Media Audio 2' });
  for (let n = 0; n < 900; n += 7) asfStreams(b.slice(0, n));
  assert.equal(isAsf(new Uint8Array(40)), false);
});
