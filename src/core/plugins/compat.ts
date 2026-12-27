/**
 * Which plug-in a project or a file names, what SandBox does with it, and what that rests on (0.4.0).
 *
 * SandBox never runs a plug-in: a browser cannot load Windows code, and it does not try. What it has are its own
 * effects. This says, for one identity (an OFX id, a DirectX class, a VST number), which of them runs for it, how
 * far its settings are read and how the result was checked:
 *
 * - `verified`: settings read, and the picture compared with VEGAS renders of controlled or real projects;
 * - `equivalent`: settings read, SandBox's own version runs, the likeness not compared or only for some settings;
 * - `partial`: something runs, but its settings are not read, or only in part, or the likeness is loose;
 * - `recognized`: its name and maker are known, nothing runs for it;
 * - `unknown`: in no list SandBox has.
 *
 * A name alone never makes an effect run: where only the kind is known, the person puts SandBox's effect in its
 * place (`stand-in`), and its settings are theirs to set.
 */

import type { Effect } from '../effects.ts';
import { EFFECT_INFO, isEffectKind, type EffectKind } from '../effects.ts';
import { AUDIO_EFFECT_INFO, EVENT_ONLY_AUDIO_FX, type AudioEffect, type AudioEffectKind } from '../audioEffects.ts';
import type { Id, NativeRecord, Project } from '../model.ts';
import { compositorIdentity, generatorIdentity, NATIVE_AUDIO_CLASSES, audioFxName, videoFxIdentity } from '../veg/catalog.ts';
import { COMPARED, LEGACY_FX } from '../veg/legacyFx.ts';
import { NEWBLUE } from '../veg/newblue.ts';
import { audioFxKind } from '../veg/nativeFx.ts';
import { NEWBLUE_CLASSES, NEWBLUE_OFX, NEWBLUE_TRANSITIONS } from './newblueNames.ts';
import type { PluginFile } from './pe.ts';

export type PluginStatus = 'verified' | 'equivalent' | 'partial' | 'recognized' | 'unknown';
export const PLUGIN_STATUS_LABELS: Readonly<Record<PluginStatus, string>> = {
  verified: 'Verified compatible', equivalent: 'Compatible equivalent', partial: 'Partial', recognized: 'Recognized but unavailable', unknown: 'Untested or unknown',
};
export const PLUGIN_STATUS_HELP: Readonly<Record<PluginStatus, string>> = {
  verified: 'Its settings are read, and SandBox\'s effect was compared with VEGAS renders',
  equivalent: 'Its settings are read and SandBox\'s own version runs; how like VEGAS it is was not compared, or only for some settings',
  partial: 'SandBox has an effect of its kind, but its settings are not read or only in part, or the likeness is loose',
  recognized: 'Its name is known; SandBox has nothing that does what it does',
  unknown: 'It is in no list SandBox has: nothing is claimed about it',
};
export type PluginFormat = 'VEGAS' | 'OFX' | 'DirectX' | 'VST2' | 'VST3' | 'unknown';
export type PluginScope = 'video' | 'audio' | 'transition' | 'generator' | 'compositor';

export interface PluginEntry {
  /** The identity as projects write it. */
  id: string;
  name: string;
  vendor: string;
  format: PluginFormat;
  scope: PluginScope;
  status: PluginStatus;
  /** SandBox's effect that runs for it, or can be put in its place. */
  kind?: EffectKind | AudioEffectKind;
  /** Its settings are read from projects (so SandBox's effect is set as it was). */
  reads: boolean;
  /** What the entry rests on. */
  basis: string;
  /** Why it does not run, or what is missing. */
  limits?: string;
}

const NO_NATIVE = 'A browser cannot run Windows plug-ins, and SandBox does not try: only effects of its own run';
const UNREAD = 'how it stores its settings is not known, so SandBox\'s effect starts at its own settings';

/** Effects of the same kind as other makers' plug-ins, by the plug-in's plain name. Only the kind is claimed. */
const SAME_KIND: Readonly<Record<string, EffectKind>> = {
  // NewBlue
  'Sharpen': 'sharpen-2', 'Detail Enhancer': 'unsharp-mask-2', 'Pixelator': 'pixelate', 'Vignette': 'vignette', 'Chroma Key': 'chroma-keyer-2', 'Chroma Key Pro': 'chroma-keyer-2', 'Luma Key': 'mask-generator',
  'DuoChrome': 'gradient-map-2', 'Duochrome': 'gradient-map-2', 'Noise Reducer': 'denoise', 'Crop Borders': 'crop', 'Picture-In-Picture': 'picture-in-picture', 'Picture-in-Picture': 'picture-in-picture', 'Lens Correction': 'lens-correction',
  'Fish Eye': 'spherize-2', 'Flash Remover': 'flicker-control', 'Light Rays': 'light-rays-2', 'Glow Pro': 'glow', 'Old TV': 'tv-simulator-3', 'Time Clock': 'timecode', 'Garbage Matte': 'bezier-masking', 'Tile': 'offset-wrap',
  'Film Color': 'film-look', 'Film Damage': 'film-look', 'Film Camera': 'film-look', 'Film Pro': 'film-look', 'Film Express': 'film-look',
  'Dream Glow': 'dream-glow', 'Soft Focus': 'dream-glow', 'Diffusion': 'dream-glow', 'Rolling Waves': 'wave-2', 'Ripple': 'ripple', 'Warp': 'warp', 'Earthquake': 'earthquake', 'Active Camera': 'earthquake',
  'Shear Energy': 'shear-energy', 'Motion Blur': 'motion-blur', 'Zoom Blur': 'zoom-blur', 'Spin Blur': 'spin-blur', 'Rack Focus': 'defocus', 'Selective Focus': 'defocus',
  'Saturation Modifier': 'saturation-adjust', 'Shadows and Highlights': 'fill-light', 'Color Fixer Plus': 'color-corrector-2', 'Color Fixer Pro': 'color-corrector-2', 'ColorFast': 'color-corrector-2',
  'Selective Color': 'color-corrector-secondary-2', 'Color Replace': 'color-corrector-secondary-2', 'Color Swap': 'color-corrector-secondary-2', 'Video Tuneup': 'brightness-contrast',
};
/** Recreations of VEGAS's old effects as OFX plug-ins, by the last part of their id. */
const LEGACY_RECREATIONS: Readonly<Record<string, [string, EffectKind]>> = {
  wave: ['Wave', 'wave-2'], threshold: ['Threshold', 'threshold'], swirl: ['Swirl', 'swirl-2'], pinchpunch: ['Pinch/Punch', 'pinch-punch-2'], deform: ['Deform', 'deform-2'], gradientmap: ['Gradient Map', 'gradient-map-2'],
  lightrays: ['Light Rays', 'light-rays-2'], colorcurves: ['Color Curves', 'color-curves'], tvsimulator: ['TV Simulator', 'tv-simulator-3'],
};
/** VEGAS's own OFX effects SandBox has an effect for and cannot read. */
const VEGAS_UNREAD: Readonly<Record<string, EffectKind>> = {
  vignette: 'vignette', layerdimensionality: 'layer-dimensionality', lutfilter: 'lut-filter', colormatch: 'color-match', colorgrading: 'color-grading', bzmasking: 'bezier-masking', autolooks: 'looks',
};
/** VEGAS effects under other ids of its makers. */
const MAGIX: Readonly<Record<string, [string, EffectKind | null]>> = {
  'com.magixsoftware:panorotation': ['Scene Rotation', 'scene-rotation'], 'de.magix:stereographicprojectionocl': ['Tiny Planet', 'tiny-planet'], 'de.magix:lenscorrection': ['Lens Correction', 'lens-correction'],
  'de.magix:meshwarp': ['Mesh Warp', 'mesh-warp'], 'de.magix:flickerreducer': ['Flicker Control', 'flicker-control'], 'de.magix:denoisingnlm': ['Denoise', 'denoise'], 'de.magix:styletransfer': ['Style Transfer', null],
  'de.magix:colorization': ['Colorization', null], 'de.magix:stabilize': ['Video Stabilization', null], 'de.magix:timewarp': ['Slow Motion', null], 'de.magix:motiontracker': ['Motion Tracker', null], 'com.magix.ofx.vr.stabilization': ['360° Stabilization', null],
};
/** Makers of OFX plug-ins by the start of their ids. */
const OFX_VENDORS: readonly (readonly [string, string])[] = [
  ['com.newblue.', 'NewBlue'], ['com.genarts.sapphire', 'Boris FX (Sapphire)'], ['com.borisfx', 'Boris FX (Continuum)'], ['com.fxhome.hitfilm', 'FXhome (HitFilm Ignite)'], ['com.redgiantsoftware', 'Maxon (Red Giant)'],
  ['com.pixelan', 'Pixelan'], ['com.revisionfx', 'RE:Vision Effects'], ['betafx', 'BetaFX'], ['org.legacyfxrecreation', 'LegacyFX'], ['com.magix', 'MAGIX'], ['de.magix', 'MAGIX'],
  ['com.vegascreativesoftware', 'VEGAS Creative Software'], ['com.sonycreativesoftware', 'Sony Creative Software'],
];

/** VST2 plug-ins by their four-character number (the first eight digits of the class VEGAS gives them): name, maker, SandBox's effect of the same kind. */
const VST2: Readonly<Record<string, readonly [string, string, AudioEffectKind | null, string?]>> = {
  '346F726D': ['4ormulator', 'Richard Wolton', 'vocoder', 'a chain of vocoder, formant and tone effects; SandBox has a Vocoder and a Formant Filter, not its other modules'],
  '436D5474': ['CMT Bitcrusher', 'CMT', 'bitcrusher'], '52424352': ['Resolume Bitcrusher', 'Resolume', 'bitcrusher'],
  // mda's plug-ins, whose documentation says what each does.
  '6D646143': ['mda Degrade', 'mda', 'bitcrusher'], '6D646176': ['mda Vocoder', 'mda', 'vocoder'], '6D646126': ['mda TalkBox', 'mda', 'vocoder'], '6D646144': ['mda Bandisto', 'mda', 'distortion'], '6D64614F': ['mda Overdrive', 'mda', 'distortion'],
  '6D646141': ['mda Ambience', 'mda', 'reverb'], '6D646173': ['mda De-ess', 'mda', 'deesser'], '6D646179': ['mda Delay', 'mda', 'stereo-delay'], '6D646162': ['mda DubDelay', 'mda', 'simple-delay'], '6D646174': ['mda Detune', 'mda', 'chorus-2'],
  '6D646164': ['mda Dither', 'mda', 'dither'], '6D64614E': ['mda Dynamics', 'mda', 'track-compressor'], '6D64614C': ['mda Limiter', 'mda', 'studio-limiter'], '6D64614D': ['mda MultiBand', 'mda', 'multi-band-dynamics'],
  '6D646146': ['mda RezFilter', 'mda', 'resonant-filter'], '6D646152': ['mda RingMod', 'mda', 'amplitude-modulation'], '6D646150': ['mda RoundPan', 'mda', 'tremolo-pan'], '6D64615A': ['mda ThruZero', 'mda', 'chorus-flanger'],
  '6D646147': ['mda BeatBox', 'mda', null], '6D646158': ['mda Combo', 'mda', null], '6D646165': ['mda Envelope', 'mda', null], '6D646149': ['mda Image', 'mda', null], '6D646148': ['mda Leslie', 'mda', null], '6D64616C': ['mda Loudness', 'mda', null],
  '6D646159': ['mda RePsycho!', 'mda', null], '6D646168': ['mda Shepard', 'mda', null], '6D646137': ['mda Splitter', 'mda', null], '6D646153': ['mda Stereo', 'mda', null], '6D646142': ['mda SubSynth', 'mda', null], '6D646154': ['mda TestTone', 'mda', null],
  '6D64614A': ['mda Tracker', 'mda', null], '6D64614B': ['mda Transient', 'mda', null], '6D646133': ['mda VocInput', 'mda', null], '62756653': ['Buffer Override', 'Destroy FX', null], '4D44417E': ['Looplex', 'mda', null],
  // VEGAS's studio effects as VST plug-ins (eFX), whose DirectX kin SandBox has.
  '4D583231': ['eFX Chorus/Flanger', 'MAGIX', 'chorus-flanger'], '4D583237': ['eFX Compressor', 'MAGIX', 'studio-compressor'], '4D583238': ['eFX DeEsser', 'MAGIX', 'deesser'], '4D583239': ['eFX Gate', 'MAGIX', 'studio-gate'],
  '4D583241': ['eFX Limiter', 'MAGIX', 'studio-limiter'], '4D583232': ['eFX Phaser', 'MAGIX', 'phaser'], '4D583233': ['eFX Reverb', 'MAGIX', 'studio-reverb'], '4D583234': ['eFX Stereo Delay', 'MAGIX', 'stereo-delay'],
  '4D583332': ['eFX Tremolo/Pan', 'MAGIX', 'tremolo-pan'], '4D583242': ['eFX Tube Stage', 'MAGIX', 'tube-stage'], '4D583330': ['eFX Vocal Strip', 'MAGIX', 'vocal-strip'],
};
/** The class VEGAS gives a VST2 plug-in: its number first, a mark of the bridge that runs it last. */
const VST_CLASS = /^([0-9A-F]{8})-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-0007E95D36FA$/;
/** The four characters of a VST number, where they are characters. */
const fourcc = (hex: string): string => { const s = String.fromCharCode(...[0, 2, 4, 6].map((i) => parseInt(hex.slice(i, i + 2), 16))); return /^[ -~]{4}$/.test(s) ? s : ''; };

/** An id without braces and VEGAS's "Svfx:". */
const bare = (id: string): string => id.replace(/^\{|\}$/g, '').replace(/^svfx:/i, '');
const GUID = /^[0-9A-F]{8}(-[0-9A-F]{4}){3}-[0-9A-F]{12}$/;
const plain = (name: string): string => name.replace(/^(AE|CF|FE|LE|ME|PE|ST|VE|V[2-9]) /, '');

const standIn = (name: string): { status: PluginStatus; kind?: EffectKind; reads: false; limits: string } => {
  const kind = entryOf(SAME_KIND, plain(name));
  return kind ? { status: 'partial', kind, reads: false, limits: `${NO_NATIVE}. ${EFFECT_INFO[kind].name} is of the same kind; ${UNREAD}` } : { status: 'recognized', reads: false, limits: NO_NATIVE };
};

/** What SandBox knows of a plug-in a project names. `layout`: how the record stores it (`NativeRecord.layout`). */
export function identifyPlugin(scope: PluginScope, plugin: string, layout = '', storedName = ''): PluginEntry {
  const id = plugin;
  const raw = bare(plugin);
  const up = raw.toUpperCase();
  const guid = GUID.test(up);
  if (scope === 'audio') return audioEntry(id, up, storedName);
  if (scope === 'compositor') {
    const c = compositorIdentity(up);
    return { id, name: c?.name ?? (storedName || `Compositor {${raw}}`), vendor: c ? 'VEGAS' : '', format: c ? 'VEGAS' : 'DirectX', scope, status: c?.mode ? 'verified' : c ? 'recognized' : 'unknown', reads: !!c?.mode, basis: c?.evidence ?? (c ? 'its class is in a list of VEGAS plug-ins' : 'its class is in no list'), ...(c?.mode ? {} : { limits: 'Its settings are not read: the track composites with Source Alpha' }) };
  }
  if (scope === 'generator') {
    const g = generatorIdentity(plugin, storedName);
    return { id, name: g.name, vendor: g.sandbox ? 'VEGAS' : vendorOf(raw), format: guid ? 'DirectX' : 'OFX', scope, status: g.sandbox ? 'equivalent' : 'unknown', reads: !!g.sandbox, basis: g.sandbox ? 'its class is VEGAS\'s own; SandBox generates it where its settings read' : 'named by the project', ...(g.sandbox ? {} : { limits: `${NO_NATIVE}. The event shows nothing` }) };
  }
  if (scope === 'transition') {
    const n = NEWBLUE_TRANSITIONS.get(up) ?? NEWBLUE_TRANSITIONS.get(raw.replace(/^com\.NewBlue\./i, ''));
    return { id, name: n ? `NewBlue ${n}` : storedName || raw, vendor: n ? 'NewBlue' : vendorOf(raw), format: guid ? 'DirectX' : 'OFX', scope, status: n ? 'recognized' : 'unknown', reads: false, basis: n ? 'listed by VEGAS Pro 18' : 'named by the project', limits: 'The fade plays as a dissolve; choose one of SandBox\'s transitions for another look' };
  }
  const own = videoFxIdentity(layout === 'ofx' || !guid ? 'ofx' : layout || 'legacy', raw);
  if (guid) {
    const nb = NEWBLUE[up];
    const nbName = NEWBLUE_CLASSES.get(up);
    if (nb) return { id, name: `NewBlue ${nbName ?? own.name}`, vendor: 'NewBlue', format: 'DirectX', scope, status: nb.near === 'close' ? 'equivalent' : 'partial', kind: nb.kind, reads: true, basis: nb.basis, ...(nb.quiet ? { limits: `${nb.quiet}: it is put in the chain switched off` } : {}) };
    if (nbName) return { id, name: `NewBlue ${nbName}`, vendor: 'NewBlue', format: 'DirectX', scope, basis: 'its class is as VEGAS Pro 18 lists it where it is installed', ...standIn(nbName) };
    if (own.sandbox && isEffectKind(own.sandbox)) return { id, name: own.name, vendor: 'VEGAS', format: 'DirectX', scope, status: COMPARED.has(own.sandbox) ? 'verified' : 'equivalent', kind: own.sandbox, reads: true, basis: LEGACY_FX[up]?.basis ?? own.evidence ?? 'its settings are read by their layout' };
    if (compositorIdentity(up)?.compositor === 'displacement-map') return { id, name: own.name, vendor: 'VEGAS', format: 'DirectX', scope, status: 'equivalent', reads: true, basis: 'its settings are read by their layout; after a track\'s Composite point it runs as the track\'s custom compositor' };
    if (own.source !== 'unknown') return { id, name: own.name, vendor: 'VEGAS', format: 'DirectX', scope, status: 'recognized', reads: false, basis: 'its class is in a list of VEGAS plug-ins', limits: NO_NATIVE };
    return { id, name: storedName || own.name, vendor: '', format: 'DirectX', scope, status: 'unknown', reads: false, basis: 'its class is in no list; the VEGAS that made the project may not have it either', limits: `${NO_NATIVE}. Nothing says what this one does` };
  }
  const nb = /^com\.NewBlue\.(\w+)$/i.exec(raw);
  if (nb) {
    const n = [...NEWBLUE_OFX].find(([k]) => k.toLowerCase() === nb[1].toLowerCase())?.[1];
    return n ? { id, name: `NewBlue ${n} (OFX)`, vendor: 'NewBlue', format: 'OFX', scope, basis: 'its id is as VEGAS Pro 18 lists it where it is installed; no project with its settings was available', ...standIn(n) }
      : { id, name: storedName || raw, vendor: 'NewBlue', format: 'OFX', scope, status: 'unknown', reads: false, basis: 'NewBlue\'s id, not in the list', limits: NO_NATIVE };
  }
  const re = /^org\.legacyfxrecreation\.(\w+)$/i.exec(raw);
  const made = re && entryOf(LEGACY_RECREATIONS, re[1].toLowerCase());
  if (made) return { id, name: `LegacyFX ${made[0]}`, vendor: 'LegacyFX', format: 'OFX', scope, status: 'partial', kind: made[1], reads: false, basis: 'a recreation of VEGAS\'s old effect of that name', limits: `SandBox has that effect itself; ${UNREAD}` };
  const magix = entryOf(MAGIX, raw.toLowerCase());
  if (magix) return { id, name: magix[0], vendor: 'MAGIX', format: 'OFX', scope, status: magix[1] ? 'partial' : 'recognized', ...(magix[1] ? { kind: magix[1] } : {}), reads: false, basis: 'listed by VEGAS Pro 18', limits: magix[1] ? `SandBox has an effect of that name; ${UNREAD}` : NO_NATIVE };
  if (own.source !== 'unknown') {
    const short = raw.replace(/^.*[:.]/, '').toLowerCase();
    const unread = entryOf(VEGAS_UNREAD, short);
    if (own.sandbox) return { id, name: own.name, vendor: 'VEGAS', format: 'OFX', scope, status: COMPARED.has(own.sandbox) ? 'verified' : 'equivalent', ...(isEffectKind(own.sandbox) ? { kind: own.sandbox } : {}), reads: true, basis: COMPARED.has(own.sandbox) ? 'its named settings are read; compared with VEGAS renders' : 'its named settings are read' };
    if (unread) return { id, name: own.name, vendor: 'VEGAS', format: 'OFX', scope, status: 'partial', kind: unread, reads: false, basis: 'listed by VEGAS Pro 18', limits: `SandBox has an effect of that name; ${UNREAD}` };
    return { id, name: own.name, vendor: 'VEGAS', format: 'OFX', scope, status: 'recognized', reads: false, basis: 'listed by VEGAS Pro 18', limits: NO_NATIVE };
  }
  const vendor = vendorOf(raw);
  return { id, name: storedName && storedName !== plugin ? storedName : raw.replace(/^.*[:.]/, '').replace(/_/g, ' ').trim() || raw, vendor, format: 'OFX', scope, status: vendor ? 'recognized' : 'unknown', reads: false, basis: vendor ? 'the maker is known by the start of its id' : 'its id is in no list', limits: NO_NATIVE };
}

/** A table's entry for a name from a file: its own only, never one every object has. */
const entryOf = <T>(table: Readonly<Record<string, T>>, key: string): T | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);
const vendorOf = (id: string): string => OFX_VENDORS.find(([start]) => id.toLowerCase().startsWith(start))?.[1] ?? '';

function audioEntry(id: string, up: string, storedName: string): PluginEntry {
  const kind = audioFxKind(up);
  if (kind) return { id, name: audioFxName(up, storedName), vendor: 'VEGAS', format: 'DirectX', scope: 'audio', status: 'equivalent', kind, reads: true, basis: 'its settings are read by their layout; the sound is SandBox\'s own version, not compared for this one' };
  const vst = VST_CLASS.exec(up);
  if (NATIVE_AUDIO_CLASSES.includes(up)) return { id, name: audioFxName(up, storedName), vendor: 'VEGAS', format: 'DirectX', scope: 'audio', status: 'recognized', reads: false, basis: 'its class is VEGAS\'s own', limits: NO_NATIVE };
  if (!vst) return { id, name: storedName || `Audio plug-in {${up}}`, vendor: '', format: GUID.test(up) ? 'DirectX' : 'unknown', scope: 'audio', status: 'unknown', reads: false, basis: 'its class is in no list', limits: NO_NATIVE };
  const v = entryOf(VST2, vst[1]);
  if (!v) return { id, name: storedName || `VST plug-in "${fourcc(vst[1]) || vst[1]}"`, vendor: '', format: 'VST2', scope: 'audio', status: 'unknown', reads: false, basis: `a VST plug-in by the form of its class; its number "${fourcc(vst[1]) || vst[1]}" is in no list`, limits: NO_NATIVE };
  return { id, name: v[0], vendor: v[1], format: 'VST2', scope: 'audio', ...vstStatus(v[2], v[3]), reads: false, basis: `by its VST number, "${fourcc(vst[1])}"` };
}

const vstStatus = (kind: AudioEffectKind | null, more?: string): { status: PluginStatus; kind?: AudioEffectKind; limits: string } => kind
  ? { status: 'partial', kind, limits: `${NO_NATIVE}. ${AUDIO_EFFECT_INFO[kind].name} is of the same kind; ${UNREAD}${more ? `. It is ${more}` : ''}` }
  : { status: 'recognized', limits: `${NO_NATIVE}${more ? `. It is ${more}` : ''}` };

/** The name of SandBox's effect of an entry. */
export function processorName(e: Pick<PluginEntry, 'kind' | 'scope'>): string {
  if (!e.kind) return '';
  return e.scope === 'audio' ? AUDIO_EFFECT_INFO[e.kind as AudioEffectKind].name : EFFECT_INFO[e.kind as EffectKind].name;
}
/** Where SandBox's effect of an entry can be used. */
export function processorPlaces(e: Pick<PluginEntry, 'kind' | 'scope'>): string {
  if (!e.kind) return '';
  if (e.scope === 'audio') return EVENT_ONLY_AUDIO_FX.includes(e.kind as AudioEffectKind) ? 'audio events' : 'audio events, audio tracks, the master bus';
  return 'media, video events, video tracks, the video output';
}

// ── The plug-ins of a project ─────────────────────────────────────────────────

export interface ProjectPlugin extends PluginEntry {
  /** How many times the project has it, by what became of it. */
  count: { runs: number; off: number; standIn: number; kept: number; removed: number };
  /** Up to 200 places, for going to them. */
  places: { track: number; event?: Id; time?: number }[];
}

const SCOPES: Readonly<Record<string, PluginScope>> = { 'video-fx': 'video', 'audio-fx': 'audio', transition: 'transition', generator: 'generator', compositor: 'compositor' };
const MAX_PLACES = 200;

/** Every plug-in the project's native records name. */
export function projectPlugins(p: Project): ProjectPlugin[] {
  const live = new Map<Id, boolean>();
  const see = (chain: readonly (Effect | AudioEffect)[] | undefined) => { for (const fx of chain ?? []) live.set(fx.id, !fx.bypass); };
  see(p.outputEffects); see(p.master?.effects);
  for (const a of Object.values(p.assets)) see(a.effects);
  for (const t of p.tracks) { see(t.videoEffects); see(t.audioEffects); see(t.postEffects); if (t.compositor) live.set(t.compositor.id, !t.compositor.bypass); for (const e of t.events) see(e.effects); }
  const out = new Map<string, ProjectPlugin>();
  const add = (r: NativeRecord, place?: ProjectPlugin['places'][number], shown?: boolean) => {
    const scope = entryOf(SCOPES, r.kind);
    if (!scope) return;
    const key = `${scope}|${r.plugin.toUpperCase()}`;
    let e = out.get(key);
    if (!e) out.set(key, (e = { ...identifyPlugin(scope, r.plugin, r.layout ?? '', r.name), count: { runs: 0, off: 0, standIn: 0, kept: 0, removed: 0 }, places: [] }));
    const on = r.mapped !== undefined ? live.get(r.mapped) : undefined;
    const what = scope === 'video' || scope === 'audio'
      ? (r.mapped === undefined ? 'kept' : on === undefined ? 'removed' : r.standIn ? 'standIn' : on ? 'runs' : 'off')
      : r.mapped === undefined ? 'kept' : shown === false ? 'removed' : 'runs';
    e.count[what]++;
    if (place && e.places.length < MAX_PLACES) e.places.push(place);
  };
  for (const r of p.native?.records ?? []) add(r);
  p.tracks.forEach((t, track) => {
    for (const r of t.native?.records ?? []) add(r, { track }, r.kind === 'compositor' ? (t.compositeMode ?? 'source-alpha') === r.mapped : undefined);
    for (const e of t.events) for (const r of e.native?.records ?? []) add(r, { track, event: e.id, time: e.start }, r.kind === 'generator' ? e.type === 'video' && e.source.kind === 'generated' && e.source.generator === r.mapped : undefined);
  });
  const order: PluginStatus[] = ['unknown', 'recognized', 'partial', 'equivalent', 'verified'];
  return [...out.values()].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || total(b) - total(a) || a.name.localeCompare(b.name));
}
export const total = (e: ProjectPlugin): number => Object.values(e.count).reduce((a, b) => a + b, 0);
/** Whether SandBox's effect of the same kind can be put where the plug-in was: something is kept, not read, and there is one. */
export const canStandIn = (e: ProjectPlugin): boolean => e.count.kept > 0 && !!e.kind && (e.scope === 'video' || e.scope === 'audio');

// ── Every plug-in SandBox has an entry for, and files ─────────────────────────

/** The third-party plug-ins and collections SandBox has entries for, for the manager's list. */
export function knownPlugins(): PluginEntry[] {
  const vst = Object.keys(VST2).map((n) => audioEntry(`${n}-0000-0000-0260-0007E95D36FA`, `${n}-0000-0000-0260-0007E95D36FA`, ''));
  return [
    ...[...NEWBLUE_CLASSES.keys()].map((g) => identifyPlugin('video', g)),
    ...[...NEWBLUE_OFX.keys()].map((n) => identifyPlugin('video', `com.NewBlue.${n}`, 'ofx')),
    ...Object.keys(LEGACY_RECREATIONS).map((n) => identifyPlugin('video', `org.legacyfxrecreation.${n}`, 'ofx')),
    ...vst,
  ].sort((a, b) => a.vendor.localeCompare(b.vendor) || a.name.localeCompare(b.name));
}

/** NewBlue's collections by file name, with the two letters their plug-ins start with. */
const COLLECTIONS: Readonly<Record<string, string>> = {
  arteffects: 'AE', colorfast: 'CF', filmeffects: 'FE', lighteffects: 'LE', motioneffects: 'ME', painteffects: 'PE', starterpack: 'ST', videoessentials: 'VE',
  videoessentials2: 'V2', videoessentials3: 'V3', videoessentials4: 'V4', videoessentials5: 'V5', videoessentials6: 'V6', videoessentials7: 'V7',
  artblends: 'AB', lightblends: 'LB', motionblends: 'MB', paintblends: 'PB',
};
/** VST files by a word in the name, or product, they give themselves. */
const VST_FILES: readonly (readonly [RegExp, readonly [string, string, AudioEffectKind | null, string?]])[] = [
  [/\bvocodex\b/i, ['Vocodex', 'Image-Line', 'vocoder', 'a vocoder of up to 100 bands with a carrier of its own; SandBox\'s has up to 48']],
  [/\b4ormulator\b/i, VST2['346F726D']], [/resolume bitcrusher/i, VST2['52424352']], [/cmt[ _]?bitcrusher/i, VST2['436D5474']],
  [/\bbit ?crusher\b/i, ['Bitcrusher', '', 'bitcrusher']], [/\bvocoder\b/i, ['Vocoder', '', 'vocoder']],
];

/** SHA-256 of plug-in files looked at for this list, with what they are: a file with the same one is that very file. */
const FINGERPRINTS: Readonly<Record<string, string>> = {
  '6d38cfdb923d8a63cda13eb2d19174abe6e1fd4c923997c5e0536863af2fee98': '4ormulator 3.1.0.7, 32 bit',
  '1f6b9a01a9b8eeb6f8f0a6bd3fbcceb34f7d695bb80ab68011e8cf7175c8aa1e': 'Resolume Bitcrusher 7.19.0',
  '36955430d0ed08f6b937c554377c02b5181ef274a84d02dafe43c01faf61db73': 'CMT Bitcrusher 2, 32 bit',
  'c2a703ec3f041372c4a0d976a805c05abcd971a9913a1524e7a9a49cb0d75d03': 'Image-Line Vocodex 1.0.33.0',
  '5995588434bd9739080d0028e2561272a4ba030fe7a54acb5dcbedf3a2b61284': 'NewBlue Art Blends',
  '9ee731c41d8c954ada408ffe2c8ca94188014486999bbd940e17ae3a64c443dc': 'NewBlue Art Effects',
  '5ac7412413cd7fed4f8702ed7c38fa5628b1cc2a0f9af52204e25a1dea804ccf': 'NewBlue ColorFast',
  '0e87dcd5a496b7318cd85ffec6408ec522b63cc59db429171de65349a578ce91': 'NewBlue Film Effects',
  '8143231b5c8b47d99461f166cfb4365685770286100c1c700bc816d6fdfd131a': 'NewBlue Light Blends',
  'bfad640a7a1129bd8b6145e53c0597a5527479863ef2bd3498d57549ce94f69f': 'NewBlue Light Effects',
  'd7a31f790c095caef63d6b815d23291d680d174bfc509df5c35bf19c6f2c4598': 'NewBlue Motion Blends',
  'a2a04689426978b7a97f1e6035377b19250c76be20a8c0f91ae0f0c2765e3550': 'NewBlue Motion Effects',
  'd8f98941bcd179bf284e37d10689b27b1a7356de6dbe81b56ec0376b6f306480': 'NewBlue Paint Blends',
  '481baea7ecaa4802307f782922acc7bc5563691925fd1cc10fdb2dd089a4dfc7': 'NewBlue Paint Effects',
  'a223608964e9363d8d826da883cae76ad3fb2389ec3f849757d22f88de8a11fd': 'NewBlue Starter Pack',
  '835ded0bf4db09b109c02399350165c98ca5f314aa5c91584dd69ecd8c62821b': 'NewBlue Video Essentials',
  '0035e160955a4eca91408fbc82363820f5c25fb3f96cf65589d4f4cac4bd19e8': 'NewBlue Video Essentials 2',
  '53f376fc5692ef954a465af19e7044ffebdfff2faf214d70d341f3bffd486c25': 'NewBlue Video Essentials 3',
  'c8bc0bcc1cb65eb2bb131416c7493727f56e821027b44ae1c4e2d486dd222e9b': 'NewBlue Video Essentials 4',
  '9fa7ecac2d585262c1547405b8644742558562ad73af40cf7f1df02fc6c7c9d1': 'NewBlue Video Essentials 5',
  '4bb834fe12ab9c1ed4fe1104af0d9d8094e486c371864c71ae11e9fb23e6e22b': 'NewBlue Video Essentials 6',
  '507b3a455f85397cc450141a12a3ed3bdf05b2baac469ca25f99015afd347dd4': 'NewBlue Video Essentials 7',
};
/** What a file with this SHA-256 is, when SandBox's list has it. */
export const fingerprintOf = (sha256: string): string | null => entryOf(FINGERPRINTS, sha256.toLowerCase()) ?? null;

export interface FileFinding {
  /** What the file is, in one line. */
  title: string;
  format: PluginFormat;
  status: PluginStatus;
  /** The plug-ins it is known to hold. */
  entries: PluginEntry[];
  notes: string[];
}

/** What SandBox can say about a file a person picked, from its name and what `readPluginFile` found in it. */
export function identifyFile(fileName: string, f: PluginFile): FileFinding {
  const stem = fileName.replace(/\.[^.]+$/, '');
  if (f.type === 'none') return { title: 'Not a plug-in file', format: 'unknown', status: 'unknown', entries: [], notes: [f.problem ?? ''] };
  const said = [f.version.ProductName, f.version.FileDescription, f.version.InternalName, stem.replace(/_/g, ' ')].filter(Boolean).join(' | ');
  const byName = 'Known by its name and what it says of itself. A file can say anything: this is not a check of what is in it';
  if (f.type === 'ofx') {
    const c = entryOf(COLLECTIONS, stem.toLowerCase().replace(/[\s_-]+/g, ''));
    if (c) {
      const entries = [...[...NEWBLUE_OFX].filter(([, n]) => n.startsWith(`${c} `)).map(([k]) => identifyPlugin('video', `com.NewBlue.${k}`, 'ofx')), ...[...NEWBLUE_TRANSITIONS].filter(([k, n]) => !GUID.test(k) && n.startsWith(`${c} `)).map(([k]) => identifyPlugin('transition', `com.NewBlue.${k}`))];
      if (entries.length) return { title: `NewBlue ${stem}: ${entries.length} OFX plug-in${entries.length === 1 ? '' : 's'}`, format: 'OFX', status: entries.some((e) => e.status === 'partial') ? 'partial' : 'recognized', entries, notes: [byName] };
    }
    return { title: f.version.ProductName ?? f.version.FileDescription ?? stem, format: 'OFX', status: 'unknown', entries: [], notes: ['An OFX plug-in file. Which plug-ins it holds only running it would tell, and SandBox runs no Windows code'] };
  }
  if (f.type === 'vst2' || f.type === 'vst3') {
    const format = f.type === 'vst2' ? 'VST2' : 'VST3';
    const hit = VST_FILES.find(([re]) => re.test(said))?.[1];
    if (hit) return { title: hit[0], format, status: vstStatus(hit[2], hit[3]).status, notes: [byName], entries: [{ id: '', name: hit[0], vendor: hit[1] || f.version.CompanyName || '', format, scope: 'audio', reads: false, basis: 'by the names in the file', ...vstStatus(hit[2], hit[3]) }] };
    return { title: f.version.ProductName ?? f.version.FileDescription ?? stem, format, status: 'unknown', entries: [], notes: [`A ${format === 'VST2' ? 'VST 2' : 'VST 3'} plug-in that is in no list SandBox has. ${NO_NATIVE}`] };
  }
  return { title: f.version.ProductName ?? f.version.FileDescription ?? stem, format: 'unknown', status: 'unknown', entries: [], notes: ['A Windows library that offers neither OFX nor VST: it is not a plug-in SandBox knows the kind of'] };
}
