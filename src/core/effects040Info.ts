/**
 * 0.4.0's video effects: SandBox's own, made so that projects with common third-party effects have
 * something to be carried over to (`veg/compat.ts` says which plug-in each stands for and how near it
 * comes). Definitions only; what they do is in `effects040.ts` and `render/shaders040.ts`.
 *
 * Evidence. No plug-in was opened, disassembled or run, and nothing of one is in here: the arithmetic
 * was fitted to what the owner's two VEGAS renders of THE EPICNESS OF FLIPPY show (docs/veg-format.md,
 * "Research notes (0.4.0)"), or is SandBox's own where they show too little. Film Look's color fits them
 * to 31 dB, its faded grain to 42 dB, Zoom Blur to 28–31 dB, Earthquake's enlargement to 33 dB, Warp to
 * 18–22 dB; Ripple, Shear Energy, Spin Blur, Motion Blur and Dream Glow are not fitted to anything.
 */

import type { ParamDef } from './params.ts';
import type { Info024 } from './effects024Info.ts';

export const KINDS_040 = ['film-look', 'zoom-blur', 'spin-blur', 'motion-blur', 'dream-glow', 'warp', 'ripple', 'earthquake', 'shear-energy'] as const;
export type Kind040 = (typeof KINDS_040)[number];
export const isKind040 = (k: string): k is Kind040 => (KINDS_040 as readonly string[]).includes(k);
/** Those whose picture changes by itself. */
export const CLOCK_KINDS_040: readonly Kind040[] = ['film-look', 'ripple', 'earthquake', 'shear-energy'];

export const WARP_SOURCES = [['red', 'Red'], ['green', 'Green'], ['blue', 'Blue'], ['luma', 'Brightness']] as const;
/** The most scratches Film Look draws. */
export const MAX_SCRATCHES = 20;

const N = (id: string, label: string, min: number, max: number, digits: number, help: string, extra: Partial<ParamDef> = {}): ParamDef =>
  ({ id, label, type: 'number', min, max, step: digits === 0 ? 1 : 10 ** -digits, digits, help, ...extra } as ParamDef);
const COLOR = (id: string, label: string, help: string): ParamDef => ({ id, label, type: 'color', help });
const CENTER: ParamDef = { id: 'center', label: 'Center', type: 'vector', components: [{ label: 'X', min: -2, max: 3, step: 0.001, digits: 4 }, { label: 'Y', min: -2, max: 3, step: 0.001, digits: 4 }], help: 'As fractions of the frame, from the top left' };
const G = (group: string, ...defs: ParamDef[]): ParamDef[] => defs.map((d) => ({ ...d, group }));
const DEG = { unit: '°' } as Partial<ParamDef>;
const BLEND = N('blend', 'Blend', 0, 1, 3, 'How much of the result is mixed into the picture');
const SOURCE = (id: string, label: string, help: string): ParamDef => ({ id, label, type: 'choice', options: WARP_SOURCES.map(([value, l]) => ({ value, label: l })), help });

export const INFO_040: Record<Kind040, Info024> = {
  'film-look': {
    name: 'Film Look',
    params: [
      ...G('Lens filter', COLOR('filter', 'Filter color', 'A colored glass before the lens: what it does not let through gets darker'), N('filterAmount', 'Filter strength', 0, 1, 3, '0: no filter')),
      ...G('Film', N('saturation', 'Saturation', 0, 2, 3, '0: black and white'), N('exposure', 'Exposure', 0, 8, 3, 'What the light is multiplied by'), N('lift', 'Lift', -1, 1, 3, 'Added to the light: above 0 the blacks fog'),
        N('contrast', 'Contrast', 0.1, 8, 3, 'The power the picture is raised to: above 1 its dark parts get darker'),
        COLOR('tint', 'Tint', 'The color the film leans to; white and black stay as they are'), N('tintAmount', 'Tint strength', 0, 1, 3, '')),
      ...G('Wear', N('grain', 'Grain', 0, 1, 3, 'Light specks all over, new in every frame; they lift the blacks as on an old print'), N('grainSize', 'Grain size', 0.5, 40, 2, 'In pixels of a frame 1080 lines high', { unit: 'px' }),
        N('scratches', 'Scratches', 0, MAX_SCRATCHES, 0, 'Lines along the film, which wander and come and go', { steps: true } as Partial<ParamDef>), N('scratchStrength', 'Scratch strength', 0, 1, 3, ''),
        N('dust', 'Dust', 0, 1, 3, 'Specks and hairs of dust, others in every frame'), N('flicker', 'Flicker', 0, 1, 3, 'How much the light varies from frame to frame'), N('weave', 'Gate weave', 0, 5, 3, 'How far each frame stands beside its place')),
    ],
    defaults: {
      filter: [1, 1, 1, 1], filterAmount: 0, saturation: 1, exposure: 1, lift: 0, contrast: 1, tint: [0.76, 0.6, 0.38, 1], tintAmount: 0,
      grain: 0.1, grainSize: 2, scratches: 3, scratchStrength: 0.5, dust: 0, flicker: 0, weave: 0.3,
    },
  },
  'zoom-blur': {
    name: 'Zoom Blur',
    params: [CENTER, N('amount', 'Reach', -4, 1, 3, 'How far each place is smeared along its way to the center: 1 all the way; below 0 away from it'), BLEND],
    defaults: { center: [0.5, 0.5], amount: 0.25, blend: 1 },
  },
  'spin-blur': {
    name: 'Spin Blur',
    params: [CENTER, N('angle', 'Angle', 0, 360, 2, 'The arc each place is smeared along, half to each side', DEG), BLEND],
    defaults: { center: [0.5, 0.5], angle: 12, blend: 1 },
  },
  'motion-blur': {
    name: 'Motion Blur',
    params: [N('angle', 'Direction', -360, 360, 2, 'Counterclockwise from the right', DEG), N('length', 'Length', 0, 1, 4, 'As a share of the frame\'s width, half to each side'), BLEND],
    defaults: { angle: 0, length: 0.05, blend: 1 },
  },
  'dream-glow': {
    name: 'Dream Glow',
    params: [COLOR('color', 'Color', 'The light\'s color'), N('softness', 'Softness', 0, 1, 3, 'How far the light spreads'), N('amount', 'Amount', 0, 2, 3, 'How strongly the soft light is laid over the picture')],
    defaults: { color: [1, 1, 1, 1], softness: 0.4, amount: 0.6 },
  },
  warp: {
    name: 'Warp',
    params: [
      ...G('Across', SOURCE('sourceX', 'Moved by', 'The picture\'s own channel that moves it across'), N('amountX', 'Amount', -1, 1, 4, 'How far white moves more than black, as a share of the frame\'s width; below 0 the other way'), N('neutralX', 'At rest', 0, 1, 3, 'The value that stays in its place')),
      ...G('Up and down', SOURCE('sourceY', 'Moved by', 'The channel that moves it up and down'), N('amountY', 'Amount', -1, 1, 4, 'As a share of the frame\'s width'), N('neutralY', 'At rest', 0, 1, 3, 'The value that stays in its place')),
      N('smoothness', 'Smoothness', 0, 1, 3, 'Blurs the channel first: larger, rounder folds'),
    ],
    defaults: { sourceX: 'blue', amountX: 0.08, neutralX: 0.5, sourceY: 'red', amountY: 0.08, neutralY: 0.5, smoothness: 0.1 },
  },
  ripple: {
    name: 'Ripple',
    params: [CENTER, N('amount', 'Height', -1, 1, 4, 'How far the rings push outward, as a share of the frame\'s height'), N('length', 'Ring width', 0.01, 2, 4, 'From ring to ring, as a share of the frame\'s height'), N('phase', 'Phase', -100, 100, 3, 'Turns of the waves', { unit: 'turns' }),
      N('speed', 'Speed', -20, 20, 2, 'Rings a second, outward', { unit: '/s' }), N('decay', 'Calming', 0, 20, 2, 'How fast the rings get lower away from the center')],
    defaults: { center: [0.5, 0.5], amount: 0.03, length: 0.12, phase: 0, speed: 0.8, decay: 1.5 },
  },
  earthquake: {
    name: 'Earthquake',
    params: [N('horizontal', 'Sideways', 0, 1, 3, 'How far the picture is thrown; 1 is a tenth of the frame'), N('vertical', 'Up and down', 0, 1, 3, 'As above'), N('turn', 'Turn', 0, 45, 2, 'How far it is turned at most', DEG),
      N('rate', 'Shaken frames', 0, 1, 3, 'The share of frames that are thrown: 1 for a shake that never rests, less for jolts'), N('cover', 'Enlarge', 0, 1, 3, 'How much larger the picture is drawn, so that its edges stay outside')],
    defaults: { horizontal: 0.4, vertical: 0.4, turn: 2, rate: 1, cover: 0.18 },
  },
  'shear-energy': {
    name: 'Shear Energy',
    params: [N('across', 'Across', 0, 1, 3, 'How far bands of the picture are pulled sideways; 1 is a quarter of the frame'), N('down', 'Down', 0, 1, 3, 'How far they are pulled up and down'), N('size', 'Band size', 0.005, 1, 3, 'As a share of the frame\'s height'),
      N('blur', 'Blur', 0, 1, 3, 'Smears each band along its pull'), N('speed', 'Speed', 0, 30, 2, 'How often the bands change, a second', { unit: '/s' }), BLEND],
    defaults: { across: 0.3, down: 0.2, size: 0.08, blur: 0.5, speed: 6, blend: 1 },
  },
};
