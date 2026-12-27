/**
 * Plugin Manager (0.4.0): the plug-ins a project names, those SandBox knows, and what one file the person picks says
 * of itself, each with what SandBox does for it and what that rests on (`core/plugins/compat.ts`).
 *
 * It never installs or runs a plug-in: a file is read in small pieces for its headers, exported names and version
 * (`core/plugins/pe.ts`), its SHA-256 is worked out here, and then it is let go. Nothing of it is kept or sent.
 * Where SandBox has an effect of a kept plug-in's kind, the person can put it in the plug-in's place, preview it,
 * and take it out again: one undo step each.
 */

import { APP_VERSION, type App } from '../app.ts';
import { AUDIO_EFFECT_INFO, EVENT_ONLY_AUDIO_FX, type AudioEffectKind } from '../core/audioEffects.ts';
import { componentsOf } from '../core/components.ts';
import { EFFECT_INFO, type EffectKind } from '../core/effects.ts';
import { formatTimecode } from '../core/time.ts';
import { findEvent } from '../core/model.ts';
import { PLUGIN_STATUS_HELP, PLUGIN_STATUS_LABELS, canStandIn, fingerprintOf, identifyFile, knownPlugins, processorName, processorPlaces, projectPlugins, total, type PluginEntry, type PluginStatus, type ProjectPlugin } from '../core/plugins/compat.ts';
import { readModuleInfo, readPluginFile, type PluginFile } from '../core/plugins/pe.ts';
import { reevaluateNative, resetStandIns } from '../core/veg/recover.ts';
import { modal } from './dialogs.ts';
import { h } from './dom.ts';
import { previewToggle, toolWindow } from './toolWindow.ts';
import { recoveryDialog } from './importReport.ts';

type Tab = 'project' | 'known' | 'file';
const ORDER: readonly PluginStatus[] = ['unknown', 'recognized', 'partial', 'equivalent', 'verified'];
/** Rows shown at once; the rest come with Show more. */
const PAGE = 60;
/** Files larger than this are identified without their SHA-256. */
const HASH_LIMIT = 96 * 1024 * 1024;

const button = (label: string, title: string, run: () => void, cls = ''): HTMLButtonElement => h('button', { type: 'button', class: cls, title, onclick: run }, label);
const times = (n: number) => `${n}×`;

/** What became of a project's instances, in words. */
export function standingText(e: ProjectPlugin): string {
  const c = e.count;
  const what = e.scope === 'transition' ? 'kept, plays as a dissolve' : e.scope === 'compositor' ? 'kept, Source Alpha is used' : e.scope === 'generator' ? 'kept, shows nothing' : 'kept, not processed';
  return [c.runs && `${times(c.runs)} processed`, c.off && `${times(c.off)} in the chain, switched off`, c.standIn && `${times(c.standIn)} SandBox's effect in its place`, c.kept && `${times(c.kept)} ${what}`, c.removed && `${times(c.removed)} since removed`].filter(Boolean).join(', ');
}

/** The project's plug-ins as a JSON document: ids, names and counts, no media names, paths or settings. */
export function pluginDiagnostics(list: readonly ProjectPlugin[]): string {
  return JSON.stringify({
    kind: 'sandbox-plugins', schema: 1, app: `SandBox ${APP_VERSION}`, created: new Date().toISOString(),
    plugins: list.map((e) => ({ id: e.id, name: e.name, vendor: e.vendor || undefined, format: e.format, scope: e.scope, status: e.status, processor: processorName(e) || undefined, settingsRead: e.reads, basis: e.basis, limits: e.limits, count: e.count })),
  }, null, 2);
}

export function pluginManager(app: App, projectProperties: () => void): void {
  let tab: Tab = app.project.native ? 'project' : 'known';
  let status: PluginStatus | 'all' = 'all';
  let query = '';
  let shown = PAGE;
  let open = '';
  let file: { name: string; size: number; finding: ReturnType<typeof identifyFile>; read: PluginFile | null; hash: string; problem?: string } | null = null;
  let busy = 0;
  const catalog = knownPlugins();

  const w = toolWindow('plugins', 'Plugin Manager', [300, 260], [620, 560]);
  w.el.classList.add('plugin-manager');
  const tabs = h('div', { class: 'report-tabs', role: 'tablist', 'aria-label': 'Plugin Manager' });
  const search = h('input', { type: 'search', placeholder: 'Search by name, maker or id', 'aria-label': 'Search plug-ins', spellcheck: 'false' }) as HTMLInputElement;
  search.addEventListener('input', () => { query = search.value.trim().toLowerCase(); shown = PAGE; render(); });
  const chips = h('div', { class: 'report-chips', role: 'toolbar', 'aria-label': 'Filter by status' });
  const note = h('p', { class: 'hint' });
  const list = h('div', { class: 'report-list plugin-list', role: 'list' });
  const pick = h('input', { type: 'file', accept: '.dll,.ofx,.vst3,.json', hidden: true }) as HTMLInputElement;
  pick.addEventListener('change', () => { const f = pick.files?.[0]; pick.value = ''; if (f) void check(f); });
  w.body.append(tabs, search, chips, note, list, pick);

  const tabButton = (id: Tab, label: string): HTMLButtonElement => h('button', { type: 'button', role: 'tab', class: `org-cat${tab === id ? ' on' : ''}`, 'aria-selected': String(tab === id), onclick: () => { tab = id; status = 'all'; shown = PAGE; open = ''; render(); } }, label);

  const render = () => {
    const project = projectPlugins(app.project);
    tabs.replaceChildren(tabButton('project', `This Project (${project.length})`), tabButton('known', 'Known Plug-ins'), tabButton('file', 'Check a File'));
    const entries: readonly PluginEntry[] = tab === 'project' ? project : tab === 'known' ? catalog : file?.finding.entries ?? [];
    const matches = entries.filter((e) => !query || `${e.name} ${e.vendor} ${e.id} ${processorName(e)}`.toLowerCase().includes(query));
    const counts = new Map<PluginStatus, number>();
    for (const e of matches) counts.set(e.status, (counts.get(e.status) ?? 0) + 1);
    if (status !== 'all' && !counts.get(status)) status = 'all';
    chips.replaceChildren(...(['all', ...ORDER] as const).filter((s) => s === 'all' || counts.get(s)).map((s) => h('button', { type: 'button', class: `org-cat${status === s ? ' on' : ''}`, 'aria-pressed': String(status === s), title: s === 'all' ? 'Every plug-in' : PLUGIN_STATUS_HELP[s], onclick: () => { status = s; shown = PAGE; render(); } }, s === 'all' ? `All ${matches.length}` : `${PLUGIN_STATUS_LABELS[s]} ${counts.get(s)}`)));
    search.hidden = tab === 'file' && !entries.length;
    chips.hidden = tab === 'file' && entries.length < 2;
    note.textContent = tab === 'project'
      ? (app.project.native ? 'SandBox runs no Windows plug-ins. For each one this project names, this is what runs instead and what that rests on.' : 'This project did not come from VEGAS: it names no plug-ins.')
      : tab === 'known' ? 'Other makers\' plug-ins SandBox has an entry for. VEGAS\'s own effects are SandBox effects of the same names, in the Video FX and Audio FX lists.'
      : 'Choose one plug-in file (.ofx, .dll, .vst3, or the moduleinfo.json inside a VST 3 bundle). Its headers are read on this computer; it is not run, kept or sent.';
    const rows = matches.filter((e) => status === 'all' || e.status === status);
    list.replaceChildren(...(tab === 'file' ? [filePanel()] : []), ...rows.slice(0, shown).map(row), ...(rows.length > shown ? [button(`Show ${Math.min(PAGE, rows.length - shown)} more`, 'Show more plug-ins', () => { shown += PAGE; render(); })] : []));
    if (!rows.length && tab !== 'file') list.append(h('p', { class: 'hint plugin-none' }, query ? 'No plug-in matches the search.' : tab === 'project' && app.project.native ? 'This project names no plug-ins.' : 'Nothing to list.'));
    copy.disabled = save.disabled = !project.length;
    reeval.disabled = !app.project.native;
  };

  const row = (e: PluginEntry): HTMLElement => {
    const own = tab === 'project' ? (e as ProjectPlugin) : null;
    const key = `${e.scope}|${e.id}`;
    const runs = processorName(e);
    const details = h('details', { open: open === key },
      h('summary', {}, h('b', {}, e.name), h('span', { class: 'hint' }, ` ${[e.vendor, e.format, e.scope === 'video' || e.scope === 'audio' ? '' : e.scope].filter(Boolean).join(' · ')}`)),
      own ? h('div', {}, standingText(own)) : null,
      h('div', {}, runs ? `${e.reads || own?.count.standIn ? 'Processed by' : 'Can take its place'}: SandBox's ${runs} (${e.scope === 'audio' ? 'JavaScript, also in renders' : 'WebGL2, also in renders'}), for ${processorPlaces(e)}` : e.reads ? 'Processed by SandBox itself' : 'Processed by: nothing'),
      runs ? h('div', { class: 'hint' }, `Controls: ${controls(e)}`) : null,
      h('div', { class: 'hint' }, e.reads ? 'Its settings are read from VEGAS projects.' : 'Its settings are kept as stored, not read.'),
      e.limits ? h('div', { class: 'hint' }, `${e.limits}.`) : null,
      h('div', { class: 'hint' }, `Rests on: ${e.basis}.`),
      e.id ? h('div', { class: 'hint report-native' }, e.id) : null,
      own ? actions(own) : null,
    ) as HTMLDetailsElement;
    details.addEventListener('toggle', () => { if (details.open) open = key; else if (open === key) open = ''; });
    return h('div', { class: 'report-item plugin-item', role: 'listitem' },
      h('span', { class: 'report-status', 'data-status': e.status === 'equivalent' ? 'preserved' : e.status === 'recognized' || e.status === 'unknown' ? 'unsupported' : e.status, title: PLUGIN_STATUS_HELP[e.status] }, PLUGIN_STATUS_LABELS[e.status]),
      h('div', { class: 'report-text' }, details));
  };

  const actions = (e: ProjectPlugin): HTMLElement => {
    let at = -1;
    const where = h('span', { class: 'hint report-where' });
    const go = (by: number) => {
      at = (at + by + e.places.length) % e.places.length;
      const x = e.places[at];
      if (x.event && findEvent(app.project, x.event)) app.select([x.event]);
      if (x.time !== undefined) app.seek(x.time);
      where.textContent = `${at + 1} of ${e.places.length}${total(e) > e.places.length ? '+' : ''}${x.time !== undefined ? ` at ${formatTimecode(x.time, app.project.settings.rate)}` : ''}, track ${x.track + 1}`;
    };
    const kept = e.count.kept > 0 && (e.scope === 'video' || e.scope === 'audio');
    return h('div', { class: 'button-row wrap' },
      ...(e.places.length ? [button('‹', 'The place before', () => go(at < 0 ? 0 : -1), 'mini'), button('Show', 'Go to the first place where the project has it, then to the next', () => go(1), 'mini'), button('›', 'The next place', () => go(1), 'mini'), where] : []),
      ...(kept ? [button(canStandIn(e) ? `Put SandBox's ${processorName(e)} in Its Place…` : 'Put an Effect in Its Place…', 'Choose one of SandBox\'s effects for it, with a preview (one undo step)', () => standInDialog(app, e))] : []),
      ...(e.count.standIn ? [button('Take Out Again', 'Remove SandBox\'s effects from its places; the plug-in\'s record is kept as before (one undo step)', () => {
        let taken = 0;
        app.edit(`Take out effects for ${e.name}`, (p) => { const r = resetStandIns(p, e.id); taken = r.taken; return r.project; });
        app.notify(`${taken} effect${taken === 1 ? '' : 's'} taken out.`);
      })] : []));
  };

  const filePanel = (): HTMLElement => {
    const choose = button(file ? 'Choose Another File…' : 'Choose a File…', 'Pick one plug-in file on this computer; only its headers are read', () => pick.click(), file ? '' : 'primary');
    if (busy) return h('div', { class: 'plugin-file' }, h('p', { 'aria-live': 'polite' }, 'Reading the file…'), button('Cancel', 'Stop reading', () => { busy = 0; render(); }));
    if (!file) return h('div', { class: 'plugin-file' }, choose);
    const { finding: f, read } = file;
    const v = read?.version ?? {};
    const known = file.hash ? fingerprintOf(file.hash) : null;
    const line = (label: string, value: string | undefined) => (value ? h('div', {}, `${label}: ${value}`) : null);
    return h('div', { class: 'plugin-file' },
      h('div', {}, h('b', {}, f.title), ' ', h('span', { class: 'report-status', 'data-status': f.status === 'partial' ? 'partial' : 'unsupported', title: PLUGIN_STATUS_HELP[f.status] }, PLUGIN_STATUS_LABELS[f.status])),
      line('File', `${file.name}, ${file.size.toLocaleString('en-US')} bytes`),
      line('Kind', f.format === 'unknown' ? undefined : `${f.format}${read?.machine ? `, ${read.machine}` : ''}`),
      line('Product', v.ProductName ?? v.FileDescription), line('Maker', v.CompanyName), line('Version', v.FileVersion ?? v.ProductVersion),
      known ? h('div', {}, `The same file as one SandBox's list was made from: ${known}.`) : null,
      ...f.notes.map((n) => h('div', { class: 'hint' }, `${n.replace(/\.$/, '')}.`)),
      file.problem ? h('div', { class: 'warn-text' }, file.problem) : null,
      file.hash ? h('div', { class: 'hint report-native' }, `SHA-256 ${file.hash}`) : null,
      h('div', { class: 'button-row wrap' }, choose));
  };

  const check = async (f: File) => {
    const mine = ++busy;
    tab = 'file'; status = 'all'; query = search.value = ''; open = '';
    render();
    const still = () => busy === mine && w.el.isConnected;
    try {
      if (/\.json$/i.test(f.name)) {
        const info = f.size <= 1 << 20 ? readModuleInfo(await f.text()) : null;
        if (!still()) return;
        const read: PluginFile = info ? { type: 'vst3', exports: [], version: { ProductName: info.name || info.classes[0]?.name || '', CompanyName: info.vendor, FileVersion: info.version } } : { type: 'none', problem: 'This is not a VST 3 moduleinfo.json', exports: [], version: {} };
        const finding = identifyFile(info?.name || f.name, read);
        file = { name: f.name, size: f.size, read, hash: '', finding: info ? { ...finding, notes: [...finding.notes, `Its classes: ${info.classes.slice(0, 12).map((c) => `${c.name}${c.category ? ` (${c.category})` : ''}`).join(', ') || 'none named'}`] } : finding };
      } else {
        const read = await readPluginFile(async (at, length) => new Uint8Array(await f.slice(at, at + length).arrayBuffer()), f.size);
        if (!still()) return;
        let hash = '';
        if (read.type !== 'none' && f.size <= HASH_LIMIT && globalThis.crypto?.subtle) hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', await f.arrayBuffer()))].map((b) => b.toString(16).padStart(2, '0')).join('');
        if (!still()) return;
        file = { name: f.name, size: f.size, read, hash, finding: identifyFile(f.name, read), ...(read.type !== 'none' && f.size > HASH_LIMIT ? { problem: 'The file is too large to work out its SHA-256 here.' } : {}) };
      }
    } catch (e) {
      if (!still()) return;
      file = { name: f.name, size: f.size, read: null, hash: '', finding: { title: 'The file could not be read', format: 'unknown', status: 'unknown', entries: [], notes: [(e as Error).message || 'Reading failed'] } };
    }
    busy = 0;
    render();
  };

  const copy = button('Copy Details', 'Copy the project\'s plug-ins as text (JSON): ids, names and counts, no media names, paths or settings', () => {
    void navigator.clipboard?.writeText(pluginDiagnostics(projectPlugins(app.project))).then(() => app.notify('Plug-in details copied.'), () => app.notify('The clipboard is not available here.', 'warn'));
  });
  const save = button('Save Details…', 'Save the same as a file on this computer', () => {
    const url = URL.createObjectURL(new Blob([pluginDiagnostics(projectPlugins(app.project))], { type: 'application/json' }));
    h('a', { href: url, download: 'sandbox-plugins.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  });
  const reeval = button('Re-evaluate…', 'Turn kept effects SandBox reads now into its own, with a preview (one undo step)', () => recoveryDialog(app));
  const policy = button('Missing Plug-ins…', 'What an event shows when its chain names a plug-in that is missing (Project Properties)', projectProperties);
  w.footer.append(copy, save, reeval, policy, button('Close', 'Close the Plugin Manager', () => w.close()));

  let queued = false;
  const stop = app.subscribe(() => { if (queued || tab !== 'project') return; queued = true; requestAnimationFrame(() => { queued = false; if (w.el.isConnected) render(); }); });
  w.onClose = () => { busy = 0; stop(); };
  render();
}

/** The labels of SandBox's controls for an entry. */
function controls(e: Pick<PluginEntry, 'kind' | 'scope'>): string {
  const params = e.scope === 'audio' ? AUDIO_EFFECT_INFO[e.kind as AudioEffectKind].params : EFFECT_INFO[e.kind as EffectKind].params;
  const names = params.map((p) => p.label);
  return names.length > 14 ? `${names.slice(0, 14).join(', ')} and ${names.length - 14} more` : names.join(', ');
}

/** Puts one of SandBox's effects where a kept plug-in was, with a preview; its settings are the person's to set after. */
function standInDialog(app: App, e: ProjectPlugin): void {
  const owner = {};
  const label = `Put an effect in ${e.name}'s place`;
  const kinds = componentsOf(e.scope === 'audio' ? 'audio-fx' : 'video-fx').map((c) => [c.id, c.name] as const).sort((a, b) => a[1].localeCompare(b[1]));
  const choice = h('select', { 'aria-label': 'Effect' }, ...(e.kind ? [] : [h('option', { value: '' }, 'Choose an effect')]), ...kinds.map(([k, n]) => h('option', { value: k, selected: k === e.kind }, n))) as HTMLSelectElement;
  if (e.kind) choice.value = e.kind;
  const append = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const text = h('p', { 'aria-live': 'polite' });
  const apply = h('button', { type: 'button', class: 'primary' }, 'Apply');
  const build = (p: typeof app.project) => reevaluateNative(p, { standIns: new Map([[e.id, choice.value]]), appendUnmatched: append.checked });
  const placed = (r: ReturnType<typeof build>) => [...r.added.values()].reduce((a, b) => a + b, 0);
  const render = () => {
    const r = choice.value ? build(app.project) : null;
    const n = r ? placed(r) : 0;
    const left = r ? [...r.skipped.values()].reduce((a, b) => a + b, 0) : 0;
    text.textContent = !r ? 'What this plug-in does is not known. Choose an effect that does what you want there.'
      : n ? `${n} place${n === 1 ? '' : 's'} get${n === 1 ? 's' : ''} the effect, where the plug-in was in the chain${r.appended ? ` (${r.appended} at the end: those chains were changed)` : ''}. It starts at its own settings: ${e.name}'s are not read.${left ? ` ${left} left as ${left === 1 ? 'it is' : 'they are'}: the place in the chain is not known any more.` : ''}`
      : `Nothing would change${left ? `: in ${left} place${left === 1 ? '' : 's'} the chain was changed and the plug-in's position is not known any more` : e.scope === 'audio' && EVENT_ONLY_AUDIO_FX.includes(choice.value as AudioEffectKind) ? ': this effect works on events, not on tracks' : ''}.`;
    apply.disabled = !n;
    if (n) app.propose(owner, label, (p) => { const x = build(p); return placed(x) ? x.project : p; });
    else app.withdraw(owner);
  };
  choice.addEventListener('change', render);
  append.addEventListener('change', render);
  const d = modal(label, h('label', { class: 'field wide' }, h('span', { class: 'field-label' }, 'Effect'), choice), text,
    h('label', { class: 'check', title: 'Where the chain was changed since the import' }, append, ' Where its place in the chain is not known, put it at the end'));
  const cancel = () => { app.withdraw(owner); d.close(); };
  apply.addEventListener('click', () => { const n = placed(build(app.project)); if (app.applyProposal(owner)) app.notify(`${n} effect${n === 1 ? '' : 's'} put in ${e.name}'s place. Edit › Undo takes ${n === 1 ? 'it' : 'them'} out.`); d.close(); });
  d.onCancel = cancel;
  d.onClose = () => app.withdraw(owner);
  d.footer.append(previewToggle(app).el, h('button', { type: 'button', onclick: cancel }, 'Cancel'), apply);
  render();
}
