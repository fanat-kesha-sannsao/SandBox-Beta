/**
 * NewBlue's old DirectX video effects, which VEGAS releases once came with: what their settings records
 * hold and which of SandBox's effects stands for each (0.4.0).
 *
 * The records are small runs of 32-bit numbers. What a number means was found by comparing the picture
 * before the effect with the owner's VEGAS render after it, for the events of THE EPICNESS OF FLIPPY that
 * have one (docs/veg-format.md, "Research notes (0.4.0)"); no plug-in was opened. Where a preset occurs only
 * twice, the line through the two is all there is. `quiet` marks the classes VEGAS's own render shows no
 * trace of: 19 events of Dream Glow, 20 of Motion Blur and 3 of Spin Blur in two renders. Their effect is put
 * in the chain switched off, so that the picture is VEGAS's and what the project asked for is one click away.
 *
 * What moves by chance (scratches, the shaking gate, jolts) differs between VEGAS's own two renders of
 * the project, so it agrees in kind and size only.
 */

import type { Params } from '../params.ts';
import type { Kind040 } from '../effects040Info.ts';
import type { MapNote } from './nativeFx.ts';

export interface NewBlueLayout {
  kind: Kind040;
  read: (d: DataView, note: (code: string, title: string, status?: MapNote['status']) => void) => Params | null;
  basis: string;
  /** VEGAS's render shows nothing of it: why it is switched off. */
  quiet?: string;
  /** How the reading and the drawing compare with VEGAS's render, for the report. */
  near: 'close' | 'alike' | 'loose';
}

const f32 = (d: DataView, i: number) => (i * 4 + 4 <= d.byteLength ? d.getFloat32(i * 4, true) : NaN);
const u32 = (d: DataView, i: number) => (i * 4 + 4 <= d.byteLength ? d.getUint32(i * 4, true) : NaN);
const part = (v: number) => Number.isFinite(v) && v >= -1e-6 && v <= 1 + 1e-6;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round = (v: number, digits = 4) => Math.round(v * 10 ** digits) / 10 ** digits;
/** A Windows color, 0x00BBGGRR. */
const colorref = (v: number): number[] => [(v & 255) / 255, ((v >> 8) & 255) / 255, ((v >> 16) & 255) / 255, 1];
/** The numbers at `at`, all 0 to 1; null when one is not. */
const parts = (d: DataView, at: number[]) => { const v = at.map((i) => f32(d, i)); return v.every(part) ? v.map((x) => clamp(x, 0, 1)) : null; };
const line = (x: number, a: [number, number], b: [number, number]) => a[1] + ((b[1] - a[1]) * (x - a[0])) / (b[0] - a[0]);

/** Warp's kinds of movement as three presets show them: which channel moves what, how far in frame widths, and the value at rest. */
const WARPS: Readonly<Record<number, Params>> = {
  0: { sourceX: 'green', amountX: 0, neutralX: 0.5, sourceY: 'green', amountY: -0.127, neutralY: 0.513 },
  3: { sourceX: 'blue', amountX: -0.08, neutralX: 0.258, sourceY: 'red', amountY: -0.081, neutralY: 0.53 },
  5: { sourceX: 'blue', amountX: -0.151, neutralX: 0.253, sourceY: 'red', amountY: 0.035, neutralY: 0.694 },
};

const BLUR_QUIET = 'VEGAS\'s own render of the project it was read from shows no trace of it';

export const NEWBLUE: Readonly<Record<string, NewBlueLayout>> = {
  'A5D0E7A3-E80B-42DC-ABCC-43D7EA0BE402': {
    kind: 'film-look', near: 'close',
    basis: 'its color fits VEGAS\'s render of the preset "Blue" to 30.8 dB (filter, exposure, contrast, tint), of "Ultraviolet" to 15.5 dB through the two effects after it; between the two presets a straight line is assumed. Scratches and the shaking gate agree in number and size, not frame by frame',
    read: (d) => {
      if (d.byteLength !== 224) return null;
      const v = parts(d, [4, 6, 18, 20, 22, 24, 26, 28, 34, 44, 46]);
      if (!v) return null;
      const [shakeX, shakeY, tintAmount, saturation, r, g, b, contrast, grain, marks, strength] = v;
      const filter = [r, g, b].map((c) => 1 + (c - 1) * strength);
      const light = 0.299 * filter[0] + 0.587 * filter[1] + 0.114 * filter[2];
      return {
        filter: [r, g, b, 1], filterAmount: round(strength), saturation: round(saturation), exposure: round(clamp(line(contrast, [0.445, 1.428], [1, 1.197]) / Math.max(0.05, light), 0, 8)),
        lift: round(line(contrast, [0.445, 0.084], [1, 0.056])), contrast: round(clamp(line(contrast, [0.445, 1.09], [1, 1.874]), 0.1, 8)), tint: colorref(u32(d, 16)), tintAmount: round(tintAmount * tintAmount),
        grain: round(grain * 0.3), grainSize: 2, scratches: Math.round(marks * 15), scratchStrength: 0.7, dust: 0, flicker: 0, weave: round((shakeX + shakeY) / 2),
      };
    },
  },
  '0ABA150B-7B80-4FE6-945D-5F7A74D2BC48': {
    kind: 'film-look', near: 'close',
    basis: 'its fogged blacks and grain fit VEGAS\'s render of the preset "Bleached" to 41.9 dB (single specks aside)',
    read: (d) => {
      const v = d.byteLength === 96 ? parts(d, [2, 12, 14]) : null;
      return v && { grain: round(v[0]), grainSize: 2, scratches: Math.round(v[1] * 8), scratchStrength: 0.6, dust: 0, flicker: 0, weave: 0, filterAmount: 0, tintAmount: 0, saturation: 1, exposure: 1, lift: 0, contrast: 1 };
    },
  },
  '65D82D1B-0629-4A62-8EB5-BBEA16D56FB2': {
    kind: 'film-look', near: 'alike',
    basis: 'VEGAS\'s render of the preset "Train Ride" shows every frame moved by up to ten lines of 1080 each way, others in each of its two renders, and nothing else',
    read: (d) => {
      const v = d.byteLength === 48 ? parts(d, [2, 4, 10]) : null;
      return v && { grain: 0, scratches: 0, dust: 0, flicker: 0, weave: round(v[0]), filterAmount: 0, tintAmount: 0, saturation: 1, exposure: 1, lift: 0, contrast: 1 };
    },
  },
  '26367F65-7462-453A-B16F-F3A90E9D5969': {
    kind: 'zoom-blur', near: 'close',
    basis: 'three events of VEGAS\'s render fit a straight zoom to 28–31 dB, all from the frame\'s top left corner (0, 0.085) whatever center is stored, reaching 0.58 to 0.72 of the way at stored amounts of 0.1 to 0.235: the mean of the three is used',
    read: (d, note) => {
      const v = d.byteLength === 20 ? parts(d, [0, 1, 2, 3]) : null;
      if (!v) return null;
      if (v[0] > 0) note('zoom-center', 'Zoom Blur drawn from the frame\'s top left corner, as VEGAS\'s render does, not from the center its settings name');
      return { center: [0, 0.085], amount: v[0] > 0 ? 0.64 : 0, blend: round(0.67 * v[1]) };
    },
  },
  'ECCD97FA-0799-4982-9EF1-0C0EC7C58A23': {
    kind: 'warp', near: 'alike',
    basis: 'three presets of VEGAS\'s render move each place by the picture\'s own channels (18–22 dB; 13–15 dB without): "Double Vision" by green, "Harsh" and "Molten" by blue and red. How far follows no reading of its numbers found so far, so each kind has the reach measured for it',
    read: (d, note) => {
      const v = d.byteLength === 40 ? parts(d, [2, 4, 6]) : null;
      if (!v) return null;
      const kind = u32(d, 8);
      if (!WARPS[kind]) note('warp-kind', `Warp of a kind no render here shows (${kind}): drawn like "Harsh"`, 'partial');
      return { ...(WARPS[kind] ?? WARPS[3]), smoothness: 0.25 };
    },
  },
  '58FA9B1F-2C60-4CDF-B68F-1DA10F18E199': {
    kind: 'earthquake', near: 'close',
    basis: 'VEGAS\'s two renders show the picture enlarged 1.18 times at any strength (33 dB) and about one frame in ten thrown aside and turned by some 3°, not the same frames twice',
    read: (d) => {
      const v = d.byteLength === 8 ? parts(d, [0, 1]) : null;
      return v && { horizontal: round(v[0]), vertical: round(v[1]), turn: round(2.6 * (v[0] + v[1]), 2), rate: 0.1, cover: 0.18 };
    },
  },
  'C6001E1F-0DBF-456B-A844-E17EFD873B67': {
    kind: 'ripple', near: 'loose',
    basis: 'its center is stored as two parts of the frame; the size and shape of its rings in VEGAS\'s render could not be put into numbers: SandBox\'s own rings, about as large',
    read: (d) => {
      const v = d.byteLength === 64 ? parts(d, [2, 3, 4, 6, 8, 14]) : null;
      return v && { center: [round(v[0]), round(v[1])], amount: round(0.35 * v[2]), length: 0.2, phase: 0, speed: 0.8, decay: 0.3 };
    },
  },
  'EF36937C-ED89-4587-A052-A51F966DA593': {
    kind: 'shear-energy', near: 'loose', quiet: 'VEGAS drew it in one of its two renders of the same project and left it out in the other',
    basis: 'its first two numbers are read as the pull across and down and its last as the band size; not compared',
    read: (d) => {
      const v = d.byteLength === 32 ? parts(d, [0, 1, 2, 3, 4, 5, 6]) : null;
      return v && { across: round(v[0]), down: round(v[1]), size: round(Math.max(0.005, v[6])), blur: 0.5, speed: 6, blend: round(v[2]) };
    },
  },
  'DBB1EF99-3DEB-4BBA-8461-A4226CACB4C5': {
    kind: 'dream-glow', near: 'loose', quiet: BLUR_QUIET,
    basis: 'a color ("Night Vision" holds green) and two numbers, read as amount and softness',
    read: (d) => {
      const v = d.byteLength === 16 ? parts(d, [1, 2]) : null;
      return v && { color: colorref(u32(d, 0)), amount: round(v[0]), softness: round(v[1]) };
    },
  },
  '11C9191D-D44C-4FE9-85BB-3FE627BB4661': {
    kind: 'motion-blur', near: 'loose', quiet: BLUR_QUIET,
    basis: 'read as amount, blend and direction (0.25 a quarter turn), in the order of its numbers',
    read: (d) => {
      const v = d.byteLength === 20 ? parts(d, [0, 1, 2]) : null;
      return v && { length: round(0.25 * v[0]), blend: round(v[1]), angle: round(360 * v[2], 2) };
    },
  },
  'B0BE237A-5B9F-4F9E-8660-0B5B2F0F5039': {
    kind: 'spin-blur', near: 'loose', quiet: BLUR_QUIET,
    basis: 'read as amount, blend and center, in the order of its numbers',
    read: (d) => {
      const v = d.byteLength === 28 ? parts(d, [0, 1, 2, 3]) : null;
      return v && { angle: round(90 * v[0], 2), blend: round(v[1]), center: [round(v[2]), round(v[3])] };
    },
  },
};
