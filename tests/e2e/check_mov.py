"""0.4.0 movies browsers do not decode and SandBox does: ProRes, QuickTime Animation and PNG in a MOV, with their
transparency (issue #10), through the interface.

  D  each kind imported and shown over a colored background: colors, alpha, and which frame it is, at places jumped
     to and stepped through, forward and back.
  A  how transparency is read: what the file states, and each choice of Media Properties, for movies and stills;
     undo, saved, reopened, located.
  R  a render over a background, of a forward and a reversed event, against the picture the movies were made from.
  E  damaged and foreign files, and workers that end when nothing needs them; a render stops at a damaged frame.
  B  the same movies, two crossing tracks in 3D and the Plugin Manager in WebKit and Firefox (Playwright's builds;
     Firefox needs a display: xvfb-run -a python3 …).

    python3 tests/e2e/check_mov.py [--only=D,A,R,E,B]

Needs `make_media.sh` and `npm run build`."""
import base64, json, os, subprocess, sys
from playwright.sync_api import sync_playwright
from harness import OUT, launch, serve

only = next((a.split('=', 1)[1].split(',') for a in sys.argv if a.startswith('--only=')), None)
on = lambda part: only is None or part in only
results = []
S = 141120000
MEDIA = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'media', 'mov')
BACK = (40, 200, 90)


def check(name, ok, detail=''):
    results.append(bool(ok))
    print(('PASS ' if ok else 'FAIL ') + name + (f' -- {detail}' if detail and not ok else ''), flush=True)


srv = serve()
BASE = f'http://127.0.0.1:{srv.server_address[1]}'
OPFS_SAVE = """async (name) => { const root = await navigator.storage.getDirectory(); const h = await root.getFileHandle(name, { create: true }); window.showSaveFilePicker = async () => h; }"""
OPFS_READ = """async (name) => { const root = await navigator.storage.getDirectory(); const f = await (await root.getFileHandle(name)).getFile(); const b = new Uint8Array(await f.arrayBuffer());
  let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); }"""
IMPORT = """async ([n, url]) => { const { app } = window.sandbox; const b = await (await fetch(url)).blob(); return await app.importFiles([new File([b], n, { lastModified: 1700000000000 })]); }"""
PIXELS = """async ([ticks, at]) => { const { app } = window.sandbox; app.seek(ticks); app.player.requestRender(); await new Promise((r) => setTimeout(r, 200));
  const t0 = performance.now(); while (app.player.stillRunning && performance.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 15));
  const src = app.compositor.canvas; const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0);
  return at.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3)); }"""


def made(x, y, n):
    """The movies' own picture (make_media.sh): color and alpha."""
    if y < 20:
        v = 255 * (n // 2 ** (x // 40) % 2)
        return (v, v, v), 255
    return (x * 255 // 320, y * 255 // 180, 128), max(0, min(255, (x - 80 - n) * 4))


def over(color, alpha, back=BACK):
    return [round(c * alpha / 255 + b * (1 - alpha / 255)) for c, b in zip(color, back)]


# Places in each block of the frame's number, and over the soft edge: clear, half, opaque.
NUMBER = [(20 + 40 * i, 9) for i in range(6)]
EDGE = [(40, 100), (100, 60), (118, 120), (130, 90), (140, 150), (200, 60), (310, 170)]


def number(px):
    return sum(1 << i for i, c in enumerate(px[:6]) if sum(c) > 384)


def far(got, want):
    return max(abs(a - b) for g, w in zip(got, want) for a, b in zip(g, w))


def project(p, w=1500, h=900, file=None):
    b, page, logs = launch(p, w, h)
    page.goto(f'{BASE}/editor/', wait_until='commit')
    page.wait_for_selector('.workspace', timeout=30000)
    page.wait_for_timeout(300)
    page.evaluate("""([c]) => { const { app } = window.sandbox; app.edit('size', (p) => ({ ...p, settings: { ...p.settings, width: 320, height: 180, rate: { num: 30, den: 1 } } }));
      app.insertGenerator('solid-color', { color: [c[0] / 255, c[1] / 255, c[2] / 255, 1] }, 0); }""", [BACK])
    if file: put(page, file)
    return b, page, logs


def put(page, file):
    """Imports a movie and puts it on a track of its own above the color; its asset and event."""
    return page.evaluate("""async ([n, url]) => { const { app, edit } = window.sandbox; const blob = await (await fetch(url)).blob();
      const before = new Set(Object.keys(app.project.assets)); await app.importFiles([new File([blob], n, { lastModified: 1700000000000 })]);
      const asset = Object.keys(app.project.assets).find((k) => !before.has(k)); if (!asset) return null;
      const old = app.project.tracks.filter((t) => t.type === 'video' && t.name === 'movie').map((t) => t.id);
      app.edit('clean', (p) => ({ ...p, tracks: p.tracks.filter((t) => !old.includes(t.id)) }));
      let track; app.edit('track', (p) => { const r = edit.addTrack(p, 'video'); track = r.trackId ?? r.id ?? r.project.tracks.find((t) => !p.tracks.some((q) => q.id === t.id)).id; const t = r.project.tracks.find((t) => t.id === track); return { ...r.project, tracks: [{ ...t, name: 'movie' }, ...r.project.tracks.filter((x) => x.id !== track)] }; });
      app.insertAsset(asset, 0, track); app.select([]);
      const e = app.project.tracks.find((t) => t.id === track).events[0]; return { asset, event: e.id, video: app.project.assets[asset].video }; }""", [file, f'/test-media/mov/{file}' if not file.startswith('/') else file])


def shot(page, frame, at=None):
    return [tuple(c) for c in page.evaluate(PIXELS, [int((frame + 0.4) * S / 30), [list(q) for q in (at or NUMBER + EDGE)]])]


KINDS = {'prores4444.mov': (True, 'prores', 4), 'prores4444xq8.mov': (True, 'prores', 4), 'prores422.mov': (False, 'prores', 4), 'prores422i.mov': (False, 'prores', 5),
         'animation32.mov': (True, 'qtrle', 2), 'animation24.mov': (False, 'qtrle', 2), 'animation16.mov': (False, 'qtrle', 17), 'png32.mov': (True, 'png', 2), 'png64.mov': (True, 'png', 2), 'vp9alpha.webm': (True, 'vp9', 14)}


def part_d(p):
    b, page, logs = project(p)
    for file, (alpha, codec, eps) in KINDS.items():
        m = put(page, file)
        check(f'D {file}: imported as {codec}{" with" if alpha else " without"} transparency', m and m['video']['codec'] == codec and bool(m['video'].get('alpha')) == alpha and m['video']['fps'] == 30, json.dumps(m))
        worst, wrong = 0, []
        # A WebM's times are whole milliseconds: every third frame of 30 a second starts after its place in the project.
        for n in (0, 1, 3, 31, 58, 57, 21, 19, 40, 7) if file.endswith('.webm') else (0, 1, 2, 31, 58, 59, 20, 19, 40, 7):
            px = shot(page, n)
            if number(px) != n: wrong.append((n, number(px)))
            want = [over(*(made(x, y, n) if alpha else (made(x, y, n)[0], 255))) for x, y in EDGE]
            worst = max(worst, far(px[6:], want))
        check(f'D {file}: the frame asked for, ten places back and forth', not wrong, str(wrong))
        check(f'D {file}: its colors {"through its alpha " if alpha else ""}over the color below (within {eps})', worst <= eps, str(worst))
    check('D no error was logged', not [l for l in logs if 'error' in l.lower()], str(logs[-3:]))
    b.close()


def part_a(p):
    b, page, logs = project(p)
    n = 12
    # The colors in this file are already darkened by the alpha.
    dark = lambda x, y: [c * made(x, y, n)[1] // 255 for c in made(x, y, n)[0]]
    right = [over(*made(x, y, n)) for x, y in EDGE]
    twice = [over(dark(x, y), made(x, y, n)[1]) for x, y in EDGE]
    m = put(page, 'premultiplied-stated.mov')
    check('A a file that states premultiplied colors is read so', far(shot(page, n)[6:], right) <= 3, str(shot(page, n)[6:]))
    m = put(page, 'premultiplied.mov')
    check('A one that states nothing is read as straight: its edge is too dark', far(shot(page, n)[6:], twice) <= 3 and far(twice, right) > 30, str(shot(page, n)[6:]))
    page.evaluate("(id) => { const { app, workspace } = window.sandbox; workspace.showTab('media'); workspace.media.reveal(id); }", m['asset'])
    page.locator('.media-item', has_text='premultiplied.mov').first.click(button='right')
    page.locator('.menu .menu-item', has_text='Properties').first.click()
    dlg = page.locator('.dialog.properties')
    pick = dlg.locator('select[aria-label="Transparency"]')
    check('A Media Properties says how it is read', pick.input_value() == '' and 'straight' in pick.locator('option:checked').inner_text(), pick.locator('option:checked').inner_text())
    pick.select_option('premultiplied')
    check('A Premultiplied puts the edge right', far(shot(page, n)[6:], right) <= 3, str(shot(page, n)[6:]))
    pick.select_option('ignore')
    check('A Ignore shows the picture opaque', far(shot(page, n)[6:], [dark(x, y) for x, y in EDGE]) <= 3, str(shot(page, n)[6:]))
    dlg.locator('button', has_text='Close').click()
    page.evaluate('() => window.sandbox.app.undo()')
    check('A undo goes back to Premultiplied', far(shot(page, n)[6:], right) <= 3)
    text = page.evaluate('() => window.sandbox.app.serialize()')
    page.evaluate("async (t) => { await window.sandbox.workspace.openText(t, 'alpha.sbx'); }", text)
    a = page.evaluate("(id) => window.sandbox.app.project.assets[id]", m['asset'])
    check('A saved and reopened', a.get('alpha') == 'premultiplied' and a['video'].get('alpha') is True, json.dumps(a)[:300])
    page.evaluate("""async ([id, url]) => { const { app } = window.sandbox; const b = await (await fetch(url)).blob(); await app.relink(app.project.assets[id], new File([b], 'premultiplied.mov', { lastModified: 1700000000000 })); }""", [m['asset'], '/test-media/mov/premultiplied.mov'])
    check('A located again, it shows as before', far(shot(page, n)[6:], right) <= 3, str(shot(page, n)[6:]))
    # Hidden colors of a clear part, in an Animation movie read without its alpha.
    m = put(page, 'animation32.mov')
    page.evaluate("(id) => window.sandbox.app.edit('t', (p) => ({ ...p, assets: { ...p.assets, [id]: { ...p.assets[id], alpha: 'ignore' } } }))", m['asset'])
    check('A Ignore shows the colors under what was clear', far(shot(page, n)[6:], [made(x, y, n)[0] for x, y in EDGE]) <= 3, str(shot(page, n)[6:]))
    # A still: half clear, its color darkened or not.
    path = os.path.join(OUT, 'mov still.png')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=black:s=320x180,format=rgba,geq=r=100:g=50:b=20:a=128', '-frames:v', '1', path], check=True)
    data = base64.b64encode(open(path, 'rb').read()).decode()
    page.evaluate("(d) => { const f = window.fetch; window.fetch = (u, o) => (u === '/still' ? Promise.resolve(new Response(Uint8Array.from(atob(d), (c) => c.charCodeAt(0)), { headers: { 'content-type': 'image/png' } })) : f(u, o)); }", data)
    m = page.evaluate("""async (d) => { const { app } = window.sandbox; const before = new Set(Object.keys(app.project.assets)); await app.importFiles([new File([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))], 'half.png', { type: 'image/png', lastModified: 1700000000000 })]);
      const asset = Object.keys(app.project.assets).find((k) => !before.has(k)); const t = app.project.tracks.find((t) => t.name === 'movie'); app.edit('clear', (p) => ({ ...p, tracks: p.tracks.map((x) => (x.id === t.id ? { ...x, events: [] } : x)) })); app.insertAsset(asset, 0, t.id); return { asset, alpha: app.project.assets[asset].video.alpha }; }""", data)
    read = lambda v: (page.evaluate("([id, v]) => window.sandbox.app.edit('t', (p) => { const { alpha: _a, ...r } = p.assets[id]; return { ...p, assets: { ...p.assets, [id]: v ? { ...r, alpha: v } : r } }; })", [m['asset'], v]), shot(page, 3, [(100, 100)]))[1]
    want = {None: over((100, 50, 20), 128), 'premultiplied': [c + round(k * 127 / 255) for c, k in zip((100, 50, 20), BACK)], 'ignore': [100, 50, 20]}
    got = {k: read(k) for k in want}
    check('A a still is read the same three ways', m['alpha'] and all(far(got[k], [want[k]]) <= 2 for k in want), f'{got} {want}')
    check('A no error was logged', not [l for l in logs if 'error' in l.lower()], str(logs[-3:]))
    b.close()


def render(page, file):
    page.evaluate(OPFS_SAVE, file)
    page.evaluate("() => { document.activeElement?.blur?.(); document.querySelector('.timeline-canvas')?.focus(); }")
    page.keyboard.press('Control+m')
    page.wait_for_selector('.dialog select[aria-label=Format]', timeout=10000)
    page.select_option('.dialog select[aria-label=Format]', 'mp4')
    page.wait_for_selector('.dialog button.primary:not([disabled])', timeout=60000)
    page.locator('.dialog button.primary').click()
    page.wait_for_function("() => !document.querySelector('.dialog')", timeout=600000)
    path = os.path.join(OUT, file)
    open(path, 'wb').write(base64.b64decode(page.evaluate(OPFS_READ, file)))
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True).stdout
    size = 320 * 180 * 3
    return [lambda at, k=k: [tuple(raw[k * size + (y * 320 + x) * 3:][:3]) for x, y in at] for k in range(len(raw) // size)], path


def part_r(p):
    b, page, logs = project(p)
    for file in ('prores4444.mov', 'animation32.mov'):
        m = put(page, file)
        page.evaluate("(l) => window.sandbox.app.edit('len', (p) => ({ ...p, tracks: p.tracks.map((t) => ({ ...t, events: t.events.map((e) => ({ ...e, length: Math.min(e.length, l) })) })) }))", int(2 * S))
        for back in (False, True):
            if back: page.evaluate("(id) => window.sandbox.app.edit('reverse', (p) => window.sandbox.edit.setReverse(p, new Set([id]), true))", m['event'])
            frames, path = render(page, f'v040 {file}{" reversed" if back else ""}.mp4')
            wrong, worst = [], 0
            for k in range(0, 60, 1):
                want = 59 - k if back else k
                got = number(frames[k](NUMBER))
                if got != want: wrong.append((k, got))
                worst = max(worst, far(frames[k](EDGE), [over(*made(x, y, want)) for x, y in EDGE]))
            check(f'R {file}{", reversed" if back else ""}: 60 frames, each in its place', len(frames) == 60 and not wrong, f'{len(frames)} {wrong[:6]}')
            check(f'R {file}{", reversed" if back else ""}: over the color below (within 12 after encoding)', worst <= 12, str(worst))
        sound = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', '48000', '-f', 's16le', '-'], capture_output=True).stdout if not back else b''
        page.evaluate("(id) => window.sandbox.app.edit('forward', (p) => window.sandbox.edit.setReverse(p, new Set([id]), false))", m['event'])
    check('R no error was logged', not [l for l in logs if 'error' in l.lower()], str(logs[-3:]))
    b.close()


def part_e(p):
    b, page, logs = project(p)
    raw = open(os.path.join(MEDIA, 'prores4444.mov'), 'rb').read()
    bring = """async ([n, d]) => { const { app } = window.sandbox; const before = Object.keys(app.project.assets).length; const said = []; const f = app.notify; app.notify = (t, k) => { said.push(t); return f.call(app, t, k); };
      await app.importFiles([new File([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))], n)]); app.notify = f; return { added: Object.keys(app.project.assets).length - before, said }; }"""
    pack = lambda x: base64.b64encode(bytes(x)).decode()
    cut = page.evaluate(bring, ['cut.mov', pack(raw[:len(raw) // 3])])
    check('E a movie cut short is refused in words', cut['added'] == 0 and cut['said'], str(cut))
    # Every eighth frame's data scrambled: the others show, nothing stops.
    x = bytearray(raw)
    at, k = raw.find(b'icpf'), 0
    while at >= 0:
        if k % 8 == 4: x[at + 40:at + 2000] = bytes((i * 37) & 255 for i in range(1960))
        k += 1; at = raw.find(b'icpf', at + 4)
    page.evaluate("(d) => { window.damaged = d; const f = window.fetch; window.fetch = (u, o) => (u === '/damaged' ? Promise.resolve(new Response(Uint8Array.from(atob(window.damaged), (c) => c.charCodeAt(0)))) : f(u, o)); }", pack(x))
    m = put(page, '/damaged')
    seen = [number(shot(page, n)) for n in (0, 3, 5, 13, 21)]
    check('E frames round a damaged one still show', seen == [0, 3, 5, 13, 21], str(seen))
    shot(page, 4)
    check('E the damaged one does not end the preview', number(shot(page, 6)) == 6)
    eight = bytearray(open(os.path.join(MEDIA, 'animation24.mov'), 'rb').read())
    i = eight.find(b'rle ')
    eight[i + 78:i + 80] = (8).to_bytes(2, 'big')
    few = page.evaluate(bring, ['few.mov', pack(eight)])
    check('E Animation of 256 colors is named and refused', few['added'] == 0 and 'Animation with 256 colors' in ' '.join(few['said']), str(few))
    j = eight.find(b'rle ')
    eight[j:j + 4] = b'cvid'
    old = page.evaluate(bring, ['old.mov', pack(eight)])
    check('E an old codec is named by its code', old['added'] == 0 and '"cvid"' in ' '.join(old['said']), str(old))
    wmv = page.evaluate(bring, ['clip.wmv', pack(open(os.path.join(MEDIA, 'wmv2.wmv'), 'rb').read())])
    check('E a WMV is named by what it holds and refused', wmv['added'] == 0 and 'Windows Media Video 8 with Windows Media Audio 2' in ' '.join(wmv['said']), str(wmv))
    # Workers end some time after the last frame was asked for.
    page.evaluate("() => { const { app } = window.sandbox; app.edit('none', (p) => ({ ...p, tracks: p.tracks.map((t) => ({ ...t, events: [] })) })); }")
    n0 = len(page.workers)
    page.wait_for_timeout(30000)
    check('E workers are started and end again', n0 > 0 and len([w for w in page.workers if 'decodeWorker' in w.url]) == 0, f'{n0} {[w.url for w in page.workers]}')
    b.close()


CROSS = """() => { const { app, edit } = window.sandbox;
  app.edit('two', (p) => ({ ...p, tracks: [] }));
  const ids = [[1, 0, 0, 1], [0, 0, 1, 1]].map((color) => { const had = new Set(app.project.tracks.map((t) => t.id)); let id;
    app.edit('track', (p) => { const r = edit.addTrack(p, 'video'); id = r.project.tracks.find((t) => !had.has(t.id)).id; return r.project; });
    app.insertGenerator('solid-color', { color }, 0, id); return id; });
  const box = { x: 0, y: 0, z: 0, w: 1, h: 1, d: 0.05, ox: 0, oy: 0, oz: 0, rx: 0, ry: 0, rz: 0, px: 0, py: 0, pz: 0 };
  ids.forEach((id, i) => app.edit('space', (p) => ({ ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, compositeMode: 'source-alpha-3d', motion3d: { keys: [{ time: 0, interp: 'linear', ...box, ry: i ? -30 : 30 }] } } : t)) })));
  return ids.map((id) => app.project.tracks.find((t) => t.id === id).events.length); }"""


def part_b(p):
    for engine in ('webkit', 'firefox'):
        if engine == 'firefox' and not os.environ.get('DISPLAY'):
            print('SKIP B Firefox: it needs a display for WebGL (xvfb-run)', flush=True)
            continue
        b = p.webkit.launch() if engine == 'webkit' else p.firefox.launch(headless=False)
        page = b.new_page(viewport={'width': 1300, 'height': 850})
        logs = []
        page.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        page.on('pageerror', lambda e: logs.append(f'pageerror: {e}'))
        page.goto(f'{BASE}/editor/', wait_until='commit')
        page.wait_for_selector('.workspace', timeout=60000)
        page.wait_for_timeout(500)
        page.evaluate("""([c]) => { const { app } = window.sandbox; app.edit('size', (p) => ({ ...p, settings: { ...p.settings, width: 320, height: 180, rate: { num: 30, den: 1 } } }));
          app.insertGenerator('solid-color', { color: [c[0] / 255, c[1] / 255, c[2] / 255, 1] }, 0); }""", [BACK])
        for file, (alpha, codec, eps) in KINDS.items():
            if codec == 'vp9': continue
            put(page, file)
            worst, wrong = 0, []
            for n in (0, 31, 58, 7):
                px = shot(page, n)
                if number(px) != n: wrong.append((n, number(px)))
                worst = max(worst, far(px[6:], [over(*(made(x, y, n) if alpha else (made(x, y, n)[0], 255))) for x, y in EDGE]))
            check(f'B {engine}: {file}, its frames and colors', not wrong and worst <= eps + 1, f'{wrong} {worst}')
        made_two = page.evaluate(CROSS)
        px = shot(page, 5, [(100, 90), (150, 90), (170, 90), (220, 90)])
        kind = ['red' if c[0] > 150 and c[2] < 100 else 'blue' if c[2] > 150 and c[0] < 100 else str(c) for c in px]
        check(f'B {engine}: two tracks in 3D cut through each other at the middle', made_two == [1, 1] and kind[0] == kind[1] and kind[2] == kind[3] and {kind[0], kind[2]} == {'red', 'blue'}, str(px))
        page.locator('button', has_text='Options').first.click()
        page.locator('.menu .menu-item', has_text='Plugin Manager').first.click()
        page.wait_for_timeout(1500)
        check(f'B {engine}: the Plugin Manager opens', page.get_by_text('Plugin Manager', exact=True).count() > 0)
        check(f'B {engine}: no error was logged', not [l for l in logs if l.startswith(('error', 'pageerror'))], str(logs[-4:]))
        b.close()


with sync_playwright() as p:
    for part, run in (('D', part_d), ('A', part_a), ('R', part_r), ('E', part_e), ('B', part_b)):
        if on(part): run(p)
print(f'{sum(results)}/{len(results)} checks passed')
sys.exit(0 if all(results) else 1)
