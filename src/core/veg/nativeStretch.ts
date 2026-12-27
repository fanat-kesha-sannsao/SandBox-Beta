/**
 * What an audio event's native stretch record says (0.4.0): VEGAS's Method and its stretch attribute,
 * and the SandBox method that stands for them.
 *
 * What the numbers rest on. VEGAS has the same two settings as internal preferences ("Default Timestretch
 * Method", "Mode 1" for Classic, "Mode 2" for élastique), and users of Pro 10 to 13 wrote down what each
 * number switches to (vegascreativesoftware.info, threads 98274 and 102188): methods 0 Classic, 1 an empty
 * entry, 2 élastique, 3 None; élastique's 0 Pro, 1 Efficient, 2 Soloist (Monophonic), 3 Soloist (Speech);
 * Classic's 2 is A03, so it counts from A01 = 0. The projects at hand agree as far as they go: every event of
 * Pro 11 to 15 has method 2 with 1 in the record's last word, or 0, and Efficient is what those versions give a
 * new event. Methods 0 and 3 are in none of them. Which word holds a Classic mode has not been seen: it is read
 * from the same last word and said so.
 *
 * The shorter record of VEGAS 5 to 8 has other numbers. There 3 is not None: in VEGAS Pro 18's render of
 * scan.veg the 49 events of method 3 at three semitones down begin transposed (a resampled reading explains
 * their first 30 ms at 0.80 ± 0.07, the untransposed one at −0.02 ± 0.08), as those of method 2 do, and both
 * keep their length. So its numbers are kept and named as numbers, and such events play as they always have.
 *
 * What SandBox does with it is its own (`core/stretch.ts`). None is the same thing in both. Classic is put
 * together from pieces as long as VEGAS's mode takes. élastique is zplane's: SandBox has none of it, and its
 * spectral methods are chosen by what each of élastique's modes is for.
 */

import { cleanStretch, type StretchSettings } from '../stretch.ts';

/** The words of a native audio record that say how it is stretched (`EventBase.native.sound`). */
export interface NativeSound { method: number; flags: number; lock?: number; rest?: string }

export interface StretchReading {
  /** The method and attribute as VEGAS names them. */
  name: string;
  /** SandBox's settings for it; absent: Smooth, as for every event that says nothing. */
  settings?: StretchSettings;
  /** 'same': nothing is approximated. 'equivalent': another algorithm for the same purpose. 'unknown': the number means nothing known. */
  match: 'same' | 'equivalent' | 'unknown';
  /** What about the reading is not established. */
  note?: string;
}

const ELASTIQUE: readonly { name: string; settings: StretchSettings }[] = [
  { name: 'Pro', settings: { method: 'deep' } },
  { name: 'Efficient', settings: {} },
  { name: 'Soloist (Monophonic)', settings: { method: 'quick' } },
  { name: 'Soloist (Speech)', settings: { method: 'quick' } },
];
const CLASSIC_MODES = 19;

/** The record's last word (0x24 of a 0x28 record), where the attribute is; undefined in the shorter record of VEGAS 5 to 8. */
export function stretchAttribute(s: NativeSound): number | undefined {
  if (!s.rest) return undefined;
  if (s.rest.length !== 24) return undefined;
  const b = s.rest.slice(16).match(/../g)!.map((x) => parseInt(x, 16));
  return (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0;
}

/**
 * Reads a native record. The later record is told by its lock word, which the shorter one has no place for. `rest` is left out of what is kept when it is all zeros, so there it is
 * the later record's mode 0.
 */
export function readStretch(s: NativeSound): StretchReading {
  const long = s.lock !== undefined;
  if (!long) return { name: `method ${s.method} of VEGAS 8 and earlier`, match: 'unknown', note: s.method === 2 || s.method === 3 ? 'VEGAS transposes it and keeps its length, in a way not established' : 'what this number means is not established' };
  const mode = stretchAttribute(s) ?? (!s.rest ? 0 : undefined);
  switch (s.method) {
    case 0: {
      const known = mode !== undefined && mode < CLASSIC_MODES;
      const id = `a${String((known ? mode : 2) + 1).padStart(2, '0')}`;
      return {
        name: known ? `Classic, ${id.toUpperCase()}` : 'Classic', settings: cleanStretch({ method: 'pieces', mode: id }), match: 'equivalent',
        note: known ? 'where the record keeps a Classic mode is inferred' : `which Classic mode it had is not read; ${id.toUpperCase()} is used`,
      };
    }
    case 2: {
      const e = mode === undefined ? undefined : ELASTIQUE[mode];
      const settings = cleanStretch(e?.settings ?? {});
      return {
        name: e ? `élastique ${e.name}` : 'élastique', match: 'equivalent', ...(settings ? { settings } : {}),
        ...(e ? {} : { note: `its mode number ${mode} is not known` }),
      };
    }
    case 3: return { name: 'None', settings: { method: 'none' }, match: 'same' };
    default: return { name: `method ${s.method}`, match: 'unknown', note: s.method === 1 ? 'VEGAS shows this number as an empty entry' : 'no VEGAS method is known by this number' };
  }
}
