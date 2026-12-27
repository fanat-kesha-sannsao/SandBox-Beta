/**
 * What a Windows plug-in file says of itself (0.4.0): the Plugin Manager's check of a file the person picks.
 *
 * Only headers, the names a file exports and its version information are read, in small pieces at places that
 * are checked first; nothing of it is run, loaded, kept or sent. A file is untrusted: every number is bounded,
 * every list limited, and whatever does not fit makes the answer shorter, never an endless walk.
 */

export type ReadAt = (at: number, length: number) => Promise<Uint8Array>;

export interface PluginFile {
  /** What kind of plug-in its exports make it. */
  type: 'ofx' | 'vst2' | 'vst3' | 'dll' | 'none';
  /** Why it is none, in words. */
  problem?: string;
  machine?: 'x86 (32 bit)' | 'x64 (64 bit)' | 'ARM64' | 'another processor';
  exports: string[];
  /** ProductName, CompanyName, FileDescription, FileVersion, InternalName, OriginalFilename as far as it has them. */
  version: Partial<Record<VersionField, string>>;
}
export const VERSION_FIELDS = ['ProductName', 'CompanyName', 'FileDescription', 'FileVersion', 'ProductVersion', 'InternalName', 'OriginalFilename'] as const;
export type VersionField = (typeof VERSION_FIELDS)[number];

const MAX_SECTIONS = 96;
const MAX_EXPORTS = 512;
const MAX_NAME = 128;
const MAX_VERSION = 65536;
const MAX_ENTRIES = 256;

const none = (problem: string): PluginFile => ({ type: 'none', problem, exports: [], version: {} });
/** Letters, digits and ordinary signs only: what a file says is shown as text and never longer than this. */
const clean = (s: string, max = MAX_NAME): string => [...s].filter((c) => { const n = c.codePointAt(0)!; return n >= 32 && n !== 127 && !(n >= 0x80 && n < 0xa0) && !(n >= 0x200b && n <= 0x200f) && !(n >= 0x202a && n <= 0x202e) && !(n >= 0x2060 && n <= 0x206f) && n !== 0xfeff; }).join('').trim().slice(0, max);

/** Reads what a file says of itself; `size` is its length. */
export async function readPluginFile(read: ReadAt, size: number): Promise<PluginFile> {
  const piece = async (at: number, length: number): Promise<DataView | null> => {
    if (!Number.isSafeInteger(at) || at < 0 || length <= 0 || at + length > size) return null;
    const b = await read(at, length);
    return b.byteLength === length ? new DataView(b.buffer, b.byteOffset, length) : null;
  };
  const dos = await piece(0, 64);
  if (!dos || dos.getUint16(0, true) !== 0x5a4d) return none('This is not a Windows library (a .dll, .ofx or .vst3 file starts otherwise).');
  const at = dos.getUint32(0x3c, true);
  const head = await piece(at, 24);
  if (!head || head.getUint32(0, true) !== 0x4550) return none('The file starts like a Windows library and does not go on like one: it is damaged or something else.');
  const machine = ({ 0x14c: 'x86 (32 bit)', 0x8664: 'x64 (64 bit)', 0xaa64: 'ARM64' } as const)[head.getUint16(4, true) as 0x14c] ?? 'another processor';
  const sections = head.getUint16(6, true);
  const optional = head.getUint16(20, true);
  const opt = optional >= 96 && optional <= 1024 ? await piece(at + 24, optional) : null;
  if (!opt || !sections || sections > MAX_SECTIONS) return none('The library\'s headers do not fit together: it is damaged.');
  const wide = opt.getUint16(0, true) === 0x20b;
  const dirs = wide ? 112 : 96;
  const directory = (i: number): [number, number] => (dirs + i * 8 + 8 <= optional ? [opt.getUint32(dirs + i * 8, true), opt.getUint32(dirs + i * 8 + 4, true)] : [0, 0]);
  const table = await piece(at + 24 + optional, sections * 40);
  if (!table) return none('The library\'s headers do not fit together: it is damaged.');
  const map = Array.from({ length: sections }, (_, i) => ({ va: table.getUint32(i * 40 + 12, true), size: Math.max(table.getUint32(i * 40 + 8, true), table.getUint32(i * 40 + 16, true)), raw: table.getUint32(i * 40 + 20, true), have: table.getUint32(i * 40 + 16, true) }));
  /** Where in the file an address of the loaded library is; −1 when nowhere. */
  const place = (rva: number, length: number): number => { const s = map.find((x) => rva >= x.va && rva + length <= x.va + x.size && rva - x.va + length <= x.have); return s ? s.raw + (rva - s.va) : -1; };
  const seen = async (rva: number, length: number) => { const p = place(rva, length); return p < 0 ? null : piece(p, length); };
  const text = async (rva: number): Promise<string> => {
    const p = place(rva, 1);
    if (p < 0) return '';
    const b = await piece(p, Math.min(MAX_NAME, size - p));
    if (!b) return '';
    let s = '';
    for (let i = 0; i < b.byteLength; i++) { const c = b.getUint8(i); if (!c) return clean(s); s += String.fromCharCode(c); }
    return clean(s);
  };

  const exports: string[] = [];
  const [ev, es] = directory(0);
  const ed = ev && es >= 40 ? await seen(ev, 40) : null;
  if (ed) {
    const count = Math.min(MAX_EXPORTS, ed.getUint32(24, true));
    const names = count ? await seen(ed.getUint32(32, true), count * 4) : null;
    if (names) for (let i = 0; i < count; i++) { const s = await text(names.getUint32(i * 4, true)); if (s) exports.push(s); }
  }
  const has = (n: string) => exports.includes(n);
  const type = has('OfxGetNumberOfPlugins') || has('OfxGetPlugin') ? 'ofx' : has('GetPluginFactory') ? 'vst3' : has('VSTPluginMain') || (has('main') && !has('DllGetClassObject')) ? 'vst2' : 'dll';

  const version: PluginFile['version'] = {};
  const [rv, rs] = directory(2);
  if (rv && rs) {
    /** One folder of the resources, `id` its number (or the first where none is asked for): where it leads and whether that is a folder. */
    const step = async (offset: number, id: number | null): Promise<{ to: number; folder: boolean } | null> => {
      const d = await seen(rv + offset, 16);
      if (!d) return null;
      const n = Math.min(MAX_ENTRIES, d.getUint16(12, true) + d.getUint16(14, true));
      const e = n ? await seen(rv + offset + 16, n * 8) : null;
      if (!e) return null;
      for (let i = 0; i < n; i++) if (id === null || e.getUint32(i * 8, true) === id) { const v = e.getUint32(i * 8 + 4, true); return { to: v & 0x7fffffff, folder: v >>> 31 === 1 }; }
      return null;
    };
    let node = await step(0, 16);
    for (let depth = 0; node?.folder && depth < 2; depth++) node = await step(node.to, null);
    const leaf = node && !node.folder ? await seen(rv + node.to, 16) : null;
    const length = leaf ? leaf.getUint32(4, true) : 0;
    const info = leaf && length > 0 && length <= MAX_VERSION ? await seen(leaf.getUint32(0, true), length) : null;
    if (info) Object.assign(version, versionStrings(info));
  }
  return { type, machine, exports, version };
}

/** The named strings of a version resource: found by their names, each followed by its value (UTF-16, padded to 4 bytes). */
export function versionStrings(d: DataView): Partial<Record<VersionField, string>> {
  const out: Partial<Record<VersionField, string>> = {};
  const read = (at: number, max: number): [string, number] => { let s = ''; let i = at; for (; i + 2 <= d.byteLength && s.length < max; i += 2) { const c = d.getUint16(i, true); if (!c) return [s, i + 2]; s += String.fromCharCode(c); } return [s, i]; };
  // A string's block: its length, its value's length, its type, then its name.
  for (let at = 0; at + 6 <= d.byteLength; at += 4) {
    const length = d.getUint16(at, true);
    if (length < 8 || at + length > d.byteLength || d.getUint16(at + 4, true) !== 1) continue;
    const [name, end] = read(at + 6, 32);
    if (!(VERSION_FIELDS as readonly string[]).includes(name) || out[name as VersionField] !== undefined) continue;
    const [value] = read((end + 3) & ~3, 256);
    const v = clean(value);
    if (v) out[name as VersionField] = v;
  }
  return out;
}

/** What a VST 3 bundle's moduleinfo.json says (Steinberg's documented file: names, versions and classes). */
export interface ModuleInfo { name: string; version: string; vendor: string; classes: { name: string; category: string; version: string; id: string }[] }

/** Reads a moduleinfo.json; null when it is not one. Its commas before closing brackets, which JSON does not allow, are taken out first. */
export function readModuleInfo(text: string): ModuleInfo | null {
  if (text.length > 1 << 20) return null;
  // Strings are left as they are: only a comma outside one goes, when what follows it closes something.
  let plain = '', from = 0, comma = -1, quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; continue; }
    if (c === ' ' || c === '\n' || c === '\r' || c === '\t') continue;
    if ((c === '}' || c === ']') && comma >= 0) { plain += text.slice(from, comma); from = comma + 1; }
    comma = c === ',' ? i : -1;
    quoted = c === '"';
  }
  let v: unknown;
  try { v = JSON.parse(plain + text.slice(from)); } catch { return null; }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  const str = (x: unknown): string => (typeof x === 'string' ? clean(x) : '');
  if (!Array.isArray(o.Classes)) return null;
  const factory = o['Factory Info'];
  return {
    name: str(o.Name), version: str(o.Version), vendor: factory && typeof factory === 'object' ? str((factory as Record<string, unknown>).Vendor) : '',
    classes: o.Classes.slice(0, 64).filter((c): c is Record<string, unknown> => !!c && typeof c === 'object').map((c) => ({ name: str(c.Name), category: str(c.Category), version: str(c.Version), id: str(c.CID) })),
  };
}
