/** The catalogue's 0.4.0 video effects: category, what each does and SandBox's own presets. */
import type { Entry026 } from './components026.ts';
import type { Preset } from './components.ts';
import type { Params } from './params.ts';

const p = (name: string, params: Params): Preset => ({ name, params });

export const VIDEO_040: readonly Entry026[] = [
  { kind: 'film-look', category: 'Stylize', description: 'A film print: a filter before the lens, the film\'s own contrast, saturation and tint, and its wear (grain that fogs the blacks, scratches, dust, flicker, frames that never stand quite still). Changes every frame by itself.', presets: [
    p('Blue print', { filter: [0.64, 0.47, 1, 1], filterAmount: 1, saturation: 0, exposure: 2.46, lift: 0.084, contrast: 1.09, tint: [0, 0.5, 1, 1], tintAmount: 1, grain: 0, scratches: 6, scratchStrength: 0.7, weave: 1 }),
    p('Violet', { filter: [0.455, 0.215, 0.97, 1], filterAmount: 0.4, exposure: 1.59, lift: 0.056, contrast: 1.87, grain: 0.1, scratches: 4, scratchStrength: 0.5, weave: 1 }),
    p('Faded print', { grain: 0.32, scratches: 2, scratchStrength: 0.4 }),
    p('Silent film', { saturation: 0, contrast: 1.4, exposure: 1.15, tint: [0.85, 0.66, 0.4, 1], tintAmount: 0.25, grain: 0.18, scratches: 7, scratchStrength: 0.6, dust: 0.5, flicker: 0.35, weave: 0.6 }),
    p('Only the shaking gate', { grain: 0, scratches: 0, weave: 1 })] },
  { kind: 'zoom-blur', category: 'Blur', description: 'Smears every place along its way to a point, as when the lens zooms while the shutter is open; mixed into the sharp picture if wanted.', presets: [p('Slight', { amount: 0.06 }), p('Rush', { amount: 0.5, blend: 0.7 }), p('Outward', { amount: -0.4 }), p('From the corner', { center: [0, 0], amount: 0.6, blend: 0.65 })] },
  { kind: 'spin-blur', category: 'Blur', description: 'Smears every place along a circle round a point, as when the camera rolls.', presets: [p('Slight', { angle: 4 }), p('Whirl', { angle: 60, blend: 0.8 }), p('Full turn', { angle: 360 })] },
  { kind: 'motion-blur', category: 'Blur', description: 'Smears the picture in one direction, mixed into the sharp picture if wanted.', presets: [p('Fast pan', { length: 0.15 }), p('Falling', { angle: 90, length: 0.1 }), p('Echo', { length: 0.2, blend: 0.4 })] },
  { kind: 'dream-glow', category: 'Light', description: 'A soft copy of the picture laid over it as light, white or in a color.', presets: [p('Haze', { softness: 0.8, amount: 0.8 }), p('Night green', { color: [0, 1, 0, 1], amount: 1 }), p('Warm', { color: [1, 0.8, 0.5, 1] })] },
  { kind: 'warp', category: 'Distort', description: 'Moves each place as far as the picture itself is bright or colored there: melted, folded, doubled.', presets: [
    p('Molten', { sourceX: 'blue', amountX: -0.151, neutralX: 0.253, sourceY: 'red', amountY: 0.035, neutralY: 0.694 }),
    p('Harsh', { sourceX: 'blue', amountX: -0.08, neutralX: 0.258, sourceY: 'red', amountY: -0.081, neutralY: 0.53 }),
    p('Slipping down', { sourceX: 'green', amountX: 0, sourceY: 'green', amountY: -0.127, neutralY: 0.513 })] },
  { kind: 'ripple', category: 'Distort', description: 'Rings of waves round a point, running outward.', presets: [p('Raindrop', { amount: 0.02, length: 0.06, decay: 4 }), p('Big waves', { amount: 0.2, length: 0.4, decay: 0.5 }), p('Standing still', { speed: 0 })] },
  { kind: 'earthquake', category: 'Distort', description: 'The camera shaken: every frame, or some of them, thrown aside and turned, enlarged so that no edge shows.', presets: [p('Tremor', { horizontal: 0.12, vertical: 0.12, turn: 0.5, cover: 0.05 }), p('Big one', { horizontal: 1, vertical: 1, turn: 5, cover: 0.35 }), p('Jolts', { rate: 0.1 })] },
  { kind: 'shear-energy', category: 'Distort', description: 'Bands of the picture pulled sideways and up and down at random, the two laid over each other.', presets: [p('Apparition', { across: 0.6, down: 0.5, size: 0.05 }), p('Torn lines', { across: 0.5, down: 0, size: 0.01, blur: 0.1 }), p('Slow drift', { size: 0.4, speed: 0.5, blur: 0 })] },
];
