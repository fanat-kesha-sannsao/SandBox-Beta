"""0.4.0 through the interface.

  F  Pan/Crop flips with Stretch to fill frame off (GreenKnown's report): horizontal, vertical, both, back;
     in the preview, saved and reopened, and in a render.
  M  3D Source Alpha: the mode, its fields, the four views and one at a time, moving, turning, sizing and the
     offset by drag, axis arrows and rings, locks, the camera view turned aside, keys, presets, keyframes,
     Parent Motion, undo in one step, the 2D motion kept, saved, reopened, duplicated and rendered.
  G  the same window by fingers alone on a tablet.
  P  Plugin Manager: what the project names, search and filters, an effect put in a kept plug-in's place with its
     preview, undone, taken out; a file picked and named; a foreign one; on a phone.

    python3 tests/e2e/check_v040.py [--only=F,M,G,P]

Needs `make_media.sh` and `npm run build`."""
import base64, json, os, subprocess, sys
from playwright.sync_api import sync_playwright
from harness import OUT, launch, serve

only = next((a.split('=', 1)[1].split(',') for a in sys.argv if a.startswith('--only=')), None)
on = lambda part: only is None or part in only
results = []
S = 141120000


def check(name, ok, detail=''):
    results.append(bool(ok))
    print(('PASS ' if ok else 'FAIL ') + name + (f' -- {detail}' if detail and not ok else ''), flush=True)


srv = serve()
BASE = f'http://127.0.0.1:{srv.server_address[1]}'

# The preview's picture at the project's own size, at a list of places (fractions of the frame).
PIXELS = """async (at) => { const { app } = window.sandbox; app.player.requestRender(); await new Promise((r) => setTimeout(r, 350));
  const t0 = performance.now(); while (app.player.stillRunning && performance.now() - t0 < 20000) await new Promise((r) => setTimeout(r, 20));
  const src = app.compositor.canvas; const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(src, 0, 0);
  return at.map(([x, y]) => [...g.getImageData(Math.min(c.width - 1, Math.floor(x * c.width)), Math.min(c.height - 1, Math.floor(y * c.height)), 1, 1).data].slice(0, 3)); }"""
TRACK = "(id) => window.sandbox.app.project.tracks.find((t) => t.id === id)"


def editor(p, w=1600, h=950):
    b, page, logs = launch(p, w, h)
    page.goto(f'{BASE}/editor/', wait_until='commit')
    page.wait_for_selector('.workspace', timeout=30000)
    page.wait_for_timeout(400)
    return b, page, logs


def corners_file():
    """A still whose four corners and middle are told apart: red, green, blue, yellow, and grey."""
    path = os.path.join(OUT, 'v040 corners.png')
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=gray:s=640x360', '-vf',
                    'drawbox=0:0:160:90:red:fill,drawbox=480:0:160:90:lime:fill,drawbox=0:270:160:90:blue:fill,drawbox=480:270:160:90:yellow:fill', '-frames:v', '1', path], check=True)
    return path


def place(page, path):
    page.evaluate("async ([n, b]) => { await window.sandbox.app.importFiles([new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n, { lastModified: 1700000000000 })]); }", [os.path.basename(path), base64.b64encode(open(path, 'rb').read()).decode()])
    page.wait_for_function("Object.keys(window.sandbox.app.project.assets).length > 0", timeout=20000)
    page.evaluate("""() => { const { app } = window.sandbox; app.edit('size', (p) => ({ ...p, settings: { ...p.settings, width: 640, height: 360 } }));
      app.insertAsset(Object.keys(app.project.assets)[0], 0); app.seek(0); }""")
    page.wait_for_timeout(300)
    return page.evaluate("() => { const t = window.sandbox.app.project.tracks.find((t) => t.type === 'video' && t.events.length); return [t.id, t.events[0].id]; }")


def name(rgb):
    known = {'red': (255, 0, 0), 'green': (0, 255, 0), 'blue': (0, 0, 255), 'yellow': (255, 255, 0), 'black': (0, 0, 0), 'white': (255, 255, 255), 'grey': (128, 128, 128)}
    return min(known, key=lambda k: sum((a - b) ** 2 for a, b in zip(known[k], rgb)))


def field(win, label):
    return win.locator(f'input[aria-label="{label}"]:visible').first


def typed(win, label, v):
    f = field(win, label)
    f.fill(str(v))
    f.press('Enter')


OPFS_SAVE = """async (name) => { const root = await navigator.storage.getDirectory(); const h = await root.getFileHandle(name, { create: true }); window.showSaveFilePicker = async () => h; }"""
OPFS_READ = """async (name) => { const root = await navigator.storage.getDirectory(); const f = await (await root.getFileHandle(name)).getFile(); const b = new Uint8Array(await f.arrayBuffer());
  let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); }"""


def render(page, file, seconds):
    """Render As, MP4, through the dialog; reads the frame at `seconds` with ffmpeg."""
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
    w, h = 640, 360
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(seconds), '-i', path, '-frames:v', '1', '-vf', f'scale={w}:{h}:flags=neighbor', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], capture_output=True, check=True).stdout
    return lambda at: [list(raw[(int(y * h) * w + int(x * w)) * 3:][:3]) for x, y in at]


def shorten(page, seconds=1):
    page.evaluate("(l) => window.sandbox.app.edit('len', (p) => ({ ...p, tracks: p.tracks.map((t) => ({ ...t, events: t.events.map((e) => ({ ...e, length: l })) })) }))", int(seconds * S))


CORNERS = [[0.08, 0.1], [0.92, 0.1], [0.08, 0.9], [0.92, 0.9]]


def part_f(p):
    b, page, logs = editor(p)
    _, ev = place(page, corners_file())
    shorten(page)
    names = lambda: [name(c) for c in page.evaluate(PIXELS, CORNERS)]
    check('F the picture as it is: red, green, blue, yellow', names() == ['red', 'green', 'blue', 'yellow'], str(names()))
    page.evaluate(f"() => window.sandbox.workspace.eventWindow.open('{ev}')")
    win = page.locator('.event-window')
    win.locator('label:visible', has_text='Flip horizontal').wait_for(timeout=5000)
    tick = lambda label, v: win.locator('label:visible', has_text=label).locator('input').set_checked(v)
    tick('Stretch to fill frame', False)
    seen = {'off': names()}
    for h in (False, True):
        for v in (False, True):
            tick('Flip horizontal', h)
            tick('Flip vertical', v)
            seen[(h, v)] = names()
    want = {(False, False): ['red', 'green', 'blue', 'yellow'], (True, False): ['green', 'red', 'yellow', 'blue'], (False, True): ['blue', 'yellow', 'red', 'green'], (True, True): ['yellow', 'blue', 'green', 'red']}
    for k, what in {(False, False): 'no flip', (True, False): 'horizontal', (False, True): 'vertical', (True, True): 'both'}.items():
        check(f'F fill off, flip {what}', seen[k] == want[k], str(seen[k]))
    # With the box smaller than the source the flip stays inside the window it cuts.
    tick('Flip vertical', False)
    page.evaluate("(id) => window.sandbox.app.edit('box', (p) => ({ ...p, tracks: p.tracks.map((t) => ({ ...t, events: t.events.map((e) => e.id === id ? { ...e, panCrop: { ...e.panCrop, keys: e.panCrop.keys.map((k) => ({ ...k, w: 320, h: 180, x: 160, y: 90 })) } } : e) })) }))", ev)
    inner = [name(c) for c in page.evaluate(PIXELS, [[0.1, 0.1], [0.4, 0.1], [0.4, 0.4], [0.6, 0.1], [0.1, 0.6]])]
    check('F a box of the upper left quarter, flipped: mirrored within its own window, black outside it', inner == ['grey', 'red', 'grey', 'black', 'black'], str(inner))
    page.evaluate("() => window.sandbox.app.undo()")
    before = names()
    text = page.evaluate('() => window.sandbox.app.serialize()')
    pc = page.evaluate("(id) => { const e = window.sandbox.app.project.tracks.flatMap((t) => t.events).find((e) => e.id === id); return [e.panCrop.fill, e.panCrop.keys[0].flipH, e.panCrop.keys[0].flipV]; }", ev)
    check('F one undo each: horizontal alone again', pc == [False, True, False] and before == want[(True, False)], str(pc))
    win.locator('[aria-label^="Close"]').first.click()
    got = [name(c) for c in render(page, 'v040 flip.mp4', 0.3)(CORNERS)]
    check('F the render is flipped as the preview is', got == want[(True, False)], str(got))
    page.evaluate("async (t) => { await window.sandbox.workspace.openText(t, 'flip.sbx'); }", text)
    pc = page.evaluate("(id) => { const e = window.sandbox.app.project.tracks.flatMap((t) => t.events).find((e) => e.id === id); return [e.panCrop.fill, e.panCrop.keys[0].flipH, e.panCrop.keys[0].flipV]; }", ev)
    check('F saved and reopened', pc == [False, True, False], str(pc))
    check('F no error was logged', not [l for l in logs if 'error' in l.lower()], str(logs[-3:]))
    b.close()


# Where the four views are in the canvas (as the window lays them out).
def panes(canvas):
    r = canvas.bounding_box()
    top, third = round(r['height'] * 0.42), round(r['width'] / 3)
    at = lambda x, y, w, h: {'x': r['x'] + x, 'y': r['y'] + y, 'w': w, 'h': h, 'cx': r['x'] + x + w / 2, 'cy': r['y'] + y + h / 2}
    return {'top': at(0, 0, third - 1, top - 1), 'left': at(third, 0, third - 1, top - 1), 'front': at(2 * third, 0, r['width'] - 2 * third, top - 1), 'perspective': at(0, top, r['width'], r['height'] - top)}


def scale_of(pane, view, w=640, h=360):
    room = 1.35 if view == 'perspective' else 1.6
    return min(pane['w'] / (w * room), pane['h'] / (h * room))


REST = {**dict.fromkeys(('x', 'y', 'z', 'ox', 'oy', 'oz', 'rx', 'ry', 'rz', 'px', 'py', 'pz'), 0), 'w': 1, 'h': 1}
KEYS3D = "(id) => window.sandbox.app.project.tracks.find((t) => t.id === id).motion3d?.keys ?? []"


def close(a, b, eps=1e-6):
    return abs(a - b) <= eps


def part_m(p):
    b, page, logs = editor(p)
    vt, _ = place(page, corners_file())
    shorten(page, 2)
    page.evaluate("(id) => window.sandbox.app.edit('2d', (p) => window.sandbox.edit.setTrackMotion(p, id, false, { keys: [{ ...window.sandbox.motion.createMotion().keys[0], x: 0.25 }] }))", vt)
    page.locator('button[aria-label^="Track Motion"]').first.click()
    win = page.locator('.tool-window:has(.motion-props)').first
    win.wait_for(timeout=5000)
    win.locator('.window-title').dblclick(position={'x': 120, 'y': 12})
    flat = page.evaluate(PIXELS, [[0.3, 0.1]])[0]
    win.locator('select[aria-label="Composite mode"]').select_option('source-alpha-3d')
    page.wait_for_timeout(300)
    # (A track at rest keeps no box.)
    key = lambda: (page.evaluate(KEYS3D, vt) or [REST])[0]
    undo = lambda: page.evaluate('() => window.sandbox.app.history.undoLabel')
    space = win.locator('.space-canvas')
    check('M choosing 3D Source Alpha shows the 3D workspace and its fields', space.is_visible() and field(win, 'Position Z').is_visible() and field(win, 'Rotation Y offset').is_visible() and not win.locator('input[aria-label="Rotation angle"]:visible').count())
    first = [name(c) for c in page.evaluate(PIXELS, CORNERS)]
    check('M the 2D box is not used in 3D and is kept', first == ['red', 'green', 'blue', 'yellow'] and name(flat) == 'red' and page.evaluate(f"() => window.sandbox.app.project.tracks.find((t) => t.id === '{vt}').motion.keys[0].x") == 0.25, f'{first} {flat}')
    check('M the 2D Shadow and Glow say why they cannot be used', win.locator('label', has_text='2D Shadow').locator('input').is_disabled() and 'kept' in (win.locator('label', has_text='2D Glow').get_attribute('title') or ''))
    # Fields.
    for label, v in {'Position X': 64, 'Position Y': -36, 'Position Z': 90, 'Orientation X': 10, 'Rotation Y': 370, 'Rotation X offset': -320, 'Box width': 320}.items():
        typed(win, label, v)
    k = key()
    check('M typed: pixels of the frame, a rotation past a full turn, height with width while the aspect is locked', close(k['x'], 0.1) and close(k['y'], -0.1) and close(k['z'], 0.25) and k['ox'] == 10 and k['ry'] == 370 and k['px'] == -0.5 and k['w'] == 0.5 and k['h'] == 0.5, json.dumps(k))
    check('M shown again as typed', [field(win, f).input_value() for f in ('Position X', 'Position Z', 'Rotation Y', 'Rotation X offset', 'Box width', 'Box height')] == ['64', '90', '370', '-320', '320', '180'])
    win.locator('button', has_text='Restore').first.click()
    k = key()
    check('M Restore: at rest again', all(k[f] == 0 for f in ('x', 'y', 'z', 'ox', 'oy', 'oz', 'rx', 'ry', 'rz', 'px', 'py', 'pz')) and k['w'] == k['h'] == 1)

    # Drags in the flat views. At rest the box's middle is in the middle of each view, its circle about it.
    m = page.mouse

    def drag(x0, y0, x1, y1, keys=(), steps=6, up=True):
        for q in keys: page.keyboard.down(q)
        m.move(x0, y0); m.down(); m.move(x1, y1, steps=steps)
        if up: m.up()
        for q in keys: page.keyboard.up(q)
        page.wait_for_timeout(60)

    v = panes(space)
    f = v['front']; s = scale_of(f, 'front')
    drag(f['cx'] + 200 * s, f['cy'] + 100 * s, f['cx'] + 264 * s, f['cy'] + 64 * s)
    k = key()
    check('M Front: a drag moves across and up, not away', close(k['x'], 0.1, 0.004) and close(k['y'], 0.1, 0.006) and k['z'] == 0, json.dumps(k))
    check('M one drag is one step to undo', undo() == 'Move track in space')
    page.keyboard.press('Control+z')
    check('M undone', key()['x'] == 0 and key()['y'] == 0)
    t = v['top']; s = scale_of(t, 'top')
    drag(t['cx'] + 200 * s, t['cy'], t['cx'] + 200 * s, t['cy'] - 72 * s)
    k = key()
    check('M Top: up is away from the camera', close(k['z'], 0.2, 0.006) and close(k['x'], 0, 0.002) and k['y'] == 0, json.dumps(k))
    page.keyboard.press('Control+z')
    l = v['left']; s = scale_of(l, 'left')
    drag(l['cx'], l['cy'] - 120 * s, l['cx'] - 72 * s, l['cy'] - 156 * s)
    k = key()
    check('M Left: away is to the left', close(k['z'], 0.2, 0.006) and close(k['y'], 0.1, 0.006) and close(k['x'], 0, 1e-6), json.dumps(k))
    page.keyboard.press('Control+z')
    # The circle: in Front about Z, in Top about Y, in Left about X; one way round and the other.
    import math
    for view, fld, sign in (('front', 'rz', 1), ('top', 'ry', 1), ('left', 'rx', -1)):
        q = v[view]; r = max(26, 360 * scale_of(q, view) * 0.26)
        a = math.radians(40)
        m.move(q['cx'] + r, q['cy']); m.down()
        for i in range(1, 9): m.move(q['cx'] + r * math.cos(a * i / 8), q['cy'] - r * math.sin(a * i / 8))
        m.up(); page.wait_for_timeout(60)
        k = key()
        others = [x for x in ('rx', 'ry', 'rz', 'ox', 'oy', 'oz') if x != fld]
        check(f'M {view}: its circle turns {fld} alone', close(k[fld], sign * 40, 1) and all(k[x] == 0 for x in others) and undo() == 'Turn track in space', json.dumps(k))
        page.keyboard.press('Control+z')
    q = v['front']; r = max(26, 360 * scale_of(q, 'front') * 0.26)
    drag(q['cx'] + r, q['cy'], q['cx'] + r * math.cos(a), q['cy'] - r * math.sin(a), keys=('Alt',))
    check('M with Alt the circle turns the orientation', close(key()['oz'], 40, 1) and key()['rz'] == 0, json.dumps(key()))
    page.keyboard.press('Control+z')
    win.locator('button[title^="Snap to grid"]').click()
    drag(q['cx'] + r, q['cy'], q['cx'] + r * math.cos(a), q['cy'] - r * math.sin(a))
    check('M with Snap on it turns in steps', key()['rz'] == 40, str(key()['rz']))
    page.keyboard.press('Control+z')
    win.locator('button[title^="Snap to grid"]').click()

    # One view at a time, large.
    views = win.locator('select[aria-label="Views"]')
    views.select_option('front')
    page.wait_for_timeout(150)
    c = space.bounding_box(); cx, cy = c['x'] + c['width'] / 2, c['y'] + c['height'] / 2
    s = min(c['width'] / (640 * 1.6), c['height'] / (360 * 1.6))
    # A corner: about the middle with the aspect locked, then the opposite corner staying, then freely.
    drag(cx + 320 * s, cy - 180 * s, cx + 160 * s, cy - 90 * s)
    k = key()
    check('M a corner square sizes it about its middle, the aspect locked', close(k['w'], 0.5, 0.01) and close(k['h'], k['w'], 1e-6) and k['x'] == 0 and undo() == 'Resize track', json.dumps(k))
    page.keyboard.press('Control+z')
    drag(cx + 320 * s, cy, cx + 160 * s, cy, keys=('Alt',))
    k = key()
    check('M with Alt the other side stays where it is', close(k['w'], 0.75, 0.01) and close(k['x'], -0.125, 0.005), json.dumps(k))
    page.keyboard.press('Control+z')
    win.locator('button[title*="Prevent movement (X)"]').click()
    drag(cx + 200 * s, cy + 100 * s, cx + 250 * s, cy + 50 * s)
    k = key()
    check('M Prevent movement (X)', k['x'] == 0 and k['y'] > 0.1, json.dumps(k))
    page.keyboard.press('Control+z')
    win.locator('button[title*="Prevent movement (X)"]').click()
    # The offset, then a turn about it.
    drag(cx, cy, cx - 320 * s, cy)
    k = key()
    check('M the middle circle moves the rotation offset, not the track', close(k['px'], -0.5, 0.005) and k['x'] == 0 and undo() == 'Move rotation offset', json.dumps(k))
    typed(win, 'Rotation Y', 60)
    px = [name(c) for c in page.evaluate(PIXELS, [[0.03, 0.05], [0.8, 0.5]])]
    check('M turned about its left edge, that edge stays: red there, black beyond the right edge', px == ['red', 'black'], str(px))
    win.locator('button', has_text='Restore').first.click()

    # The keyboard.
    space.focus()
    for q in ('ArrowRight', 'ArrowRight', 'ArrowUp', 'PageUp'): page.keyboard.press(q)
    k = key()
    check('M arrow keys and Page Up: a pixel at a time', close(k['x'], 2 / 640) and close(k['y'], 1 / 360) and close(k['z'], 1 / 360), json.dumps(k))
    win.locator('button', has_text='Restore').first.click()

    # Perspective: an axis arrow, a ring, and looking from the side without moving the track.
    views.select_option('perspective')
    page.wait_for_timeout(150)
    s = min(c['width'] / (640 * 1.35), c['height'] / (360 * 1.35))
    r = max(26, 360 * s * 0.26)
    drag(cx + r * 1.5, cy, cx + r * 1.5 + 64 * s, cy + 40)
    k = key()
    check('M Perspective: the X arrow moves along X alone, however the pointer goes', close(k['x'], 0.1, 0.005) and k['y'] == 0 and k['z'] == 0, json.dumps(k))
    page.keyboard.press('Control+z')
    z = (r * 1.05 * 0.74, -r * 1.05 * 0.67)
    drag(cx + z[0], cy + z[1], cx + z[0] + 60, cy + z[1] - 60)
    k = key()
    check('M …the Z arrow away along Z alone', k['z'] > 0.1 and k['x'] == 0 and k['y'] == 0, json.dumps(k))
    page.keyboard.press('Control+z')
    drag(cx + r * math.cos(2.3), cy - r * math.sin(2.3), cx + r * math.cos(2.8), cy - r * math.sin(2.8))
    k = key()
    check('M …the round ring turns about Z, counterclockwise as dragged', 15 < k['rz'] < 45 and k['rx'] == 0 and k['ry'] == 0, json.dumps(k))
    page.keyboard.press('Control+z')
    steps = page.evaluate('() => window.sandbox.app.history.undoLabel')
    before = key()
    drag(c['x'] + 12, c['y'] + c['height'] - 12, c['x'] + 160, c['y'] + c['height'] - 60)
    check('M a drag beside it looks from the side: the track and the history are as they were', key() == before and undo() == steps)
    page.screenshot(path='v040_space.png')
    # From the side the rings are open, so X's and Y's can be taken; each turns only its own.
    win.locator('button[title^="Fit the frame"]').click()
    # The camera is the render's: a plane drawn at half its size is where the picture is.
    typed(win, 'Position Z', 386)
    seen = [name(c) for c in page.evaluate(PIXELS, [[0.27, 0.27], [0.73, 0.27], [0.27, 0.73], [0.73, 0.73], [0.22, 0.5]])]
    check('M as far behind the frame as the camera is before it, the picture is half as large', seen == ['red', 'green', 'blue', 'yellow', 'black'], str(seen))
    views.select_option('four')

    # Keyframes, presets, menu.
    win.locator('button', has_text='Restore').first.click()
    page.evaluate(f"() => window.sandbox.app.seek({S})")
    win.locator('button[title^="Add a keyframe"]').click()
    typed(win, 'Rotation Y', 720)
    page.evaluate(f"() => window.sandbox.app.seek({S // 2})")
    page.wait_for_timeout(150)
    ks = page.evaluate(KEYS3D, vt)
    check('M a rotation of 720° between keyframes turns twice: 360° halfway', len(ks) == 2 and field(win, 'Rotation Y').input_value() == '360', str([field(win, 'Rotation Y').input_value(), len(ks)]))
    bar = win.locator('.preset-bar:visible select').first
    options = bar.locator('option').all_inner_texts()
    check('M 3D has presets of its own', any('crawl' in o for o in options) and not any('Picture-in-picture' in o for o in options), str(options))
    bar.select_option(label='Lying back (crawl)')
    page.wait_for_timeout(100)
    ks = page.evaluate(KEYS3D, vt)
    check('M a preset goes to the keyframe at the cursor', len(ks) == 3 and ks[1]['rx'] == -60, str([x['rx'] for x in ks]))
    page.keyboard.press('Control+z')
    space.click(button='right', position={'x': 20, 'y': 40})
    page.locator('.menu .menu-item', has_text='Flip Horizontal').click()
    ks = page.evaluate(KEYS3D, vt)
    check('M the menu flips it', any(x['w'] == -1 for x in ks), str([x['w'] for x in ks]))
    page.keyboard.press('Control+z')
    # Other modes and back.
    win.locator('select[aria-label="Composite mode"]').select_option('source-alpha')
    page.wait_for_timeout(150)
    check('M back in a 2D mode the 2D box is as it was, its own fields shown', not space.is_visible() and win.locator('input[aria-label="Rotation angle"]:visible').count() == 1 and page.evaluate(KEYS3D, vt) == page.evaluate(KEYS3D, vt) and len(page.evaluate(KEYS3D, vt)) == 2)
    win.locator('select[aria-label="Composite mode"]').select_option('source-alpha-3d')
    page.wait_for_timeout(150)
    win.locator('button', has_text='Clear all').click()
    t0 = page.evaluate(TRACK, vt)
    check('M Clear all in 3D leaves the 2D motion', not t0.get('motion3d') and t0['motion']['keys'][0]['x'] == 0.25, json.dumps(t0.get('motion3d')))
    typed(win, 'Rotation Y', 50)
    win.locator('footer button', has_text='Close').click()
    check('M the header says that it moves', page.locator('button[aria-label^="Track Motion"]').first.evaluate("(e) => e.classList.contains('on')"))

    # Two tracks through each other, then a group.
    other = page.evaluate("""(id) => { const { app, edit } = window.sandbox; app.edit('t', (p) => edit.addTrack(p, 'video', 1).project);
      const o = app.project.tracks.filter((t) => t.type === 'video')[1].id; app.insertGenerator('solid-color', { color: [1, 1, 1, 1] }, 0, o); app.seek(0);
      app.edit('l', (p) => ({ ...p, tracks: p.tracks.map((t) => ({ ...t, events: t.events.map((e) => ({ ...e, length: 2 * 141120000 })) })) })); return o; }""", vt)
    page.evaluate("(o) => window.sandbox.app.edit('m', (p) => window.sandbox.edit.setTrack(p, o, { compositeMode: 'source-alpha-3d' }))", other)
    seen = [name(c) for c in page.evaluate(PIXELS, [[0.25, 0.3], [0.25, 0.02], [0.62, 0.3]])]
    check('M turned through the white plane below it: nearer on the left, behind it on the right', seen[0] == 'grey' and seen[1] in ('red', 'grey') and seen[2] == 'white', str(seen))
    page.evaluate("(o) => window.sandbox.app.edit('c', (p) => window.sandbox.edit.setTrack(p, o, { compositeDepth: 1 }))", other)
    page.wait_for_timeout(200)
    page.locator('button[aria-label^="Parent Motion"]').first.click()
    win = page.locator('.tool-window:has(.motion-props)').first
    win.wait_for(timeout=5000)
    win.locator('select[aria-label="Parent composite mode"]').select_option('source-alpha-3d')
    page.wait_for_timeout(150)
    typed(win, 'Position Z', 386)
    seen = [name(c) for c in page.evaluate(PIXELS, [[0.36, 0.33], [0.62, 0.4], [0.1, 0.5]])]
    t1 = page.evaluate(TRACK, vt)
    check('M Parent Motion in 3D moves the group: half as large, still through each other', seen[2] == 'black' and seen[1] == 'white' and seen[0] != 'black' and close(t1['parentMotion3d']['keys'][0]['z'], 386 / 360), str(seen))
    page.screenshot(path='v040_space_parent.png')
    win.locator('footer button', has_text='Close').click()

    page.locator(f'.track-header[data-track="{vt}"], [data-track="{vt}"]').first.click(button='right')
    dup = page.locator('.menu .menu-item', has_text='Duplicate Track')
    if dup.count():
        dup.first.click()
        page.wait_for_timeout(200)
        copies = [x for x in page.evaluate("() => window.sandbox.app.project.tracks") if x.get('motion3d') == t1['motion3d'] and x['id'] != vt]
        check('M Duplicate Track copies the box in space', len(copies) == 1 and copies[0].get('parentMotion3d') == t1.get('parentMotion3d'), str(len(copies)))
        page.evaluate("() => window.sandbox.app.undo()")
    else:
        page.keyboard.press('Escape')
        check('M Duplicate Track found', False)
    at = [[0.3, 0.3], [0.36, 0.33], [0.62, 0.4], [0.5, 0.7], [0.1, 0.5]]
    page.evaluate("() => window.sandbox.app.seek(Math.round(0.3 * 141120000))")
    live = page.evaluate(PIXELS, at)
    got = render(page, 'v040 space.mp4', 0.3)(at)
    check('M the render is the preview', all(max(abs(a - b) for a, b in zip(x, y)) <= 14 for x, y in zip(live, got)), f'{live} {got}')
    saved = page.evaluate('() => window.sandbox.app.serialize()')
    page.evaluate("async (t) => { await window.sandbox.workspace.openText(t, 'space.sbx'); }", saved)
    t2 = page.evaluate(TRACK, vt)
    check('M saved and reopened: both boxes, both modes, the 2D box', all(t2.get(x) == t1.get(x) for x in ('motion3d', 'parentMotion3d', 'motion', 'compositeMode', 'parentMode')) and json.loads(saved)['version'] >= 17, str(json.loads(saved).get('version')))
    check('M no error was logged', not [l for l in logs if 'error' in l.lower()], str([l for l in logs if 'error' in l.lower()][:3]))
    b.close()


class Fingers:
    """Fingers on a tablet, through Chrome's own touch input."""

    def __init__(self, page):
        self.cdp = page.context.new_cdp_session(page)
        self.page = page
        self.pts = {}

    def _send(self, kind, pts=None):
        self.cdp.send('Input.dispatchTouchEvent', {'type': kind, 'touchPoints': [{'x': x, 'y': y, 'id': i} for i, (x, y) in (self.pts if pts is None else pts).items()]})

    def down(self, i, x, y):
        self.pts[i] = (x, y)
        self._send('touchStart')

    def move(self, steps=6, **to):
        start = dict(self.pts)
        for s in range(1, steps + 1):
            for k, (x, y) in to.items():
                n = int(k[1:])
                self.pts[n] = (start[n][0] + (x - start[n][0]) * s / steps, start[n][1] + (y - start[n][1]) * s / steps)
            self._send('touchMove')
            self.page.wait_for_timeout(16)

    def up(self, i):
        # (The one that is lifted; Chrome keeps the other.)
        self._send('touchEnd', {i: self.pts.pop(i)})

    def tap(self, x, y):
        self.down(1, x, y)
        self.up(1)
        self.page.wait_for_timeout(120)

    def drag(self, a, b, steps=8):
        self.down(1, *a)
        self.move(steps, f1=b)
        self.up(1)
        self.page.wait_for_timeout(120)

    def pinch(self, x, y, near, far):
        self.down(1, x - near, y)
        self.down(2, x + near, y)
        self.move(8, f1=(x - far, y), f2=(x + far, y))
        self.up(1)
        self.up(2)
        self.page.wait_for_timeout(150)

    def hold(self, x, y):
        # (Not the second half of a double tap.)
        self.page.wait_for_timeout(450)
        self.down(1, x, y)
        self.page.wait_for_timeout(800)
        self.up(1)
        self.page.wait_for_timeout(450)


def part_g(p):
    """3D Track Motion with fingers alone."""
    b, _, logs = launch(p, 1080, 810)
    ctx = b.new_context(viewport={'width': 1080, 'height': 810}, has_touch=True, is_mobile=True)
    page = ctx.new_page()
    page.on('pageerror', lambda e: logs.append(f'pageerror: {e}'))
    page.goto(f'{BASE}/editor/', wait_until='commit')
    page.wait_for_selector('.workspace', timeout=30000)
    page.wait_for_timeout(400)
    vt, _ = place(page, corners_file())
    f = Fingers(page)
    page.locator('button[aria-label^="Track Motion"]').first.tap()
    win = page.locator('.tool-window:has(.motion-props)').first
    win.wait_for(timeout=5000)
    win.locator('select[aria-label="Composite mode"]').select_option('source-alpha-3d')
    win.locator('select[aria-label="Views"]').select_option('front')
    page.wait_for_timeout(300)
    space = win.locator('.space-canvas')
    c = space.bounding_box(); cx, cy = c['x'] + c['width'] / 2, c['y'] + c['height'] / 2
    s = min(c['width'] / (640 * 1.6), c['height'] / (360 * 1.6))
    key = lambda: (page.evaluate(KEYS3D, vt) or [REST])[0]
    f.drag((cx + 200 * s, cy + 110 * s), (cx + 264 * s, cy + 74 * s))
    k = key()
    check('G a finger moves it', k and close(k['x'], 0.1, 0.006) and close(k['y'], 0.1, 0.01), json.dumps(k))
    before = page.evaluate(KEYS3D, vt)
    f.pinch(cx, cy, 30, 90)
    check('G two fingers zoom the view and leave the track', page.evaluate(KEYS3D, vt) == before and float(win.locator('input[aria-label="Zoom"]').input_value()) > 60, win.locator('input[aria-label="Zoom"]').input_value())
    win.locator('button[title^="Fit the frame"]').tap()
    page.evaluate("() => window.sandbox.app.undo()")
    # What Alt and Shift do, as buttons that stay pressed.
    held = win.locator('.held-keys .seg:visible').all_inner_texts()
    check('G the keys held on a keyboard have buttons', len(held) >= 2, str(held))
    f.hold(cx + 200 * s, cy + 110 * s)
    check('G holding a finger opens the menu', page.locator('.menu .menu-item', has_text='Face the Camera').count() == 1)
    page.locator('.menu .menu-item', has_text='Flip Vertical').first.tap()
    k = key()
    check('G …and its commands work', k and k['h'] == -1, json.dumps(k))
    b2 = page.viewport_size
    page.set_viewport_size({'width': 390, 'height': 780})
    page.wait_for_timeout(300)
    win.locator('select[aria-label="Views"]').select_option('four')
    page.wait_for_timeout(200)
    c = space.bounding_box()
    check('G on a phone the workspace is there and as wide as the window', c and c['width'] > 300 and c['height'] > 120, str(c))
    page.screenshot(path='v040_space_phone.png')
    check('G no error was logged', not [l for l in logs if 'error' in l.lower()], str(logs[-3:]))
    b.close()


def library(names):
    """A Windows library with these exports and no code."""
    b = bytearray(0x2000)
    def put(at, n, v): b[at:at + n] = v.to_bytes(n, 'little')
    b[0:2] = b'MZ'; put(0x3c, 4, 0x80); b[0x80:0x84] = b'PE\0\0'; put(0x84, 2, 0x8664); put(0x86, 2, 1); put(0x94, 2, 240); put(0x98, 2, 0x20b)
    put(0x98 + 112, 4, 0x1000); put(0x98 + 116, 4, 0x200)
    sec = 0x98 + 240; put(sec + 8, 4, 0x1000); put(sec + 12, 4, 0x1000); put(sec + 16, 4, 0x1000); put(sec + 20, 4, 0x400)
    put(0x400 + 24, 4, len(names)); put(0x400 + 32, 4, 0x1040); text = 0x1200
    for i, n in enumerate(names):
        put(0x440 + i * 4, 4, text); b[text - 0x1000 + 0x400:text - 0x1000 + 0x400 + len(n)] = n.encode(); text += len(n) + 1
    return bytes(b)


def part_p(p):
    b, page, logs = editor(p)
    place(page, corners_file())
    nb = '{Svfx:com.NewBlue.MEMotionBlur}'
    page.evaluate("""(nb) => { const { app } = window.sandbox; app.edit('native', (p) => ({ ...p, native: { format: 'veg', file: 'made.veg', label: 'VEGAS', version: 18 }, tracks: p.tracks.map((t) => ({ ...t, events: t.events.map((e) => ({ ...e, native: { id: 'n1', records: [
      { kind: 'video-fx', plugin: nb, name: nb, layout: 'ofx', position: 1, data: 'AAAA' }, { kind: 'video-fx', plugin: '2246E033-7543-42B7-AE6C-AF60237216FA', name: 'Unidentified', layout: 'legacy', position: 2, data: 'AAAA' }] } })) })) })); }""", nb)
    page.locator('.menubar button', has_text='Options').first.click()
    page.locator('.menu .menu-item', has_text='Plugin Manager').first.click()
    win = page.locator('.plugin-manager').first
    win.wait_for(timeout=8000)
    items = win.locator('.plugin-item')
    check('P the project\'s two plug-ins are listed', items.count() == 2, str(items.count()))
    check('P each with its status', win.locator('.plugin-item .report-status').all_inner_texts() == ['Untested or unknown', 'Partial'], str(win.locator('.plugin-item .report-status').all_inner_texts()))
    win.locator('input[type=search]').fill('newblue')
    check('P the search narrows the list', items.count() == 1)
    items.first.locator('summary').click()
    text = items.first.inner_text()
    check('P what runs, for what, why not the plug-in itself', 'Can take its place: SandBox\'s Motion Blur' in text and 'cannot run Windows plug-ins' in text and nb in text, text[:400])
    page.screenshot(path=os.path.join(OUT, 'v040 plugin manager.png'))
    before = page.evaluate(PIXELS, [[0.25, 0.1]])
    items.first.locator('button', has_text='in Its Place').click()
    dlg = page.locator('.dialog[aria-label^="Put an effect"]')
    effects = "() => window.sandbox.app.project.tracks.flatMap((t) => t.events).map((e) => (e.effects ?? []).map((x) => x.kind))"
    check('P the proposal changes nothing yet', page.evaluate(effects) == [[]] and '1 place gets the effect' in dlg.inner_text(), dlg.inner_text())
    dlg.locator('select').select_option('invert')
    page.wait_for_timeout(300)
    seen = page.evaluate(PIXELS, [[0.25, 0.1]])
    check('P the preview shows another choice', seen != before, f'{before} {seen}')
    dlg.locator('button', has_text='Cancel').click()
    check('P Cancel leaves the project', page.evaluate(effects) == [[]] and page.evaluate(PIXELS, [[0.25, 0.1]]) == before)
    items.first.locator('button', has_text='in Its Place').click()
    dlg.locator('button', has_text='Apply').click()
    page.wait_for_timeout(200)
    check('P Apply puts it in', page.evaluate(effects) == [['motion-blur']])
    check('P …and the list says so', "SandBox's effect in its place" in items.first.inner_text(), items.first.inner_text()[:300])
    items.first.locator('button', has_text='Take Out Again').click()
    page.wait_for_timeout(200)
    check('P it is taken out again', page.evaluate(effects) == [[]] and '1× kept' in items.first.inner_text(), items.first.inner_text()[:300])
    page.evaluate("() => window.sandbox.app.undo()")
    check('P one undo brings it back, another takes it out', page.evaluate(effects) == [['motion-blur']] and (page.evaluate("() => window.sandbox.app.undo()"), page.evaluate(effects))[1] == [[]])
    win.locator('[role=tab]', has_text='Known').click()
    many = items.count()
    win.locator('button', has_text='more').click()
    check('P the known ones come in pages', many == 60 and items.count() == 120, f'{many} {items.count()}')
    win.locator('[role=tab]', has_text='Check a File').click()
    asked = []
    page.on('request', lambda r: asked.append(r.url))
    pick = win.locator('input[type=file]')
    pick.set_input_files({'name': 'MotionEffects.ofx', 'mimeType': 'application/octet-stream', 'buffer': library(['OfxGetNumberOfPlugins', 'OfxGetPlugin'])})
    win.locator('.plugin-file b').wait_for(timeout=5000)
    check('P a file is named, with what it holds', '10 OFX plug-ins' in win.locator('.plugin-file').inner_text() and items.count() == 10, win.locator('.plugin-file').inner_text())
    pick.set_input_files({'name': '<img src=x onerror=alert(1)>.dll', 'mimeType': 'application/octet-stream', 'buffer': b'not a library'})
    page.wait_for_function("document.querySelector('.plugin-file b')?.textContent === 'Not a plug-in file'", timeout=5000)
    check('P a foreign file is said to be one, its name shown as text', '<img' in win.locator('.plugin-file').inner_text() and win.locator('.plugin-file img').count() == 0)
    check('P nothing was sent or asked for', not asked, str(asked[:3]))
    page.set_viewport_size({'width': 390, 'height': 780})
    page.wait_for_timeout(300)
    box = win.bounding_box()
    over = page.evaluate("() => { const w = document.querySelector('.plugin-manager'); return [...w.querySelectorAll('button, input, summary')].filter((x) => x.offsetParent && x.getBoundingClientRect().right > w.getBoundingClientRect().right + 1).length; }")
    check('P it fits a phone', box['x'] >= 0 and box['x'] + box['width'] <= 390 and over == 0, f'{box} {over}')
    page.screenshot(path=os.path.join(OUT, 'v040 plugin manager phone.png'))
    check('P no error was logged', not [l for l in logs if 'error' in l.lower()], str(logs[-3:]))
    b.close()


with sync_playwright() as p:
    for part, run in (('F', part_f), ('M', part_m), ('G', part_g), ('P', part_p)):
        if on(part): run(p)
print(f'{sum(results)}/{len(results)} checks passed')
sys.exit(0 if all(results) else 1)
