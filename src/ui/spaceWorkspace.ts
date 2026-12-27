/**
 * The workspace of 3D Source Alpha in the Track Motion window (0.4.0): the track's box in space seen from
 * the top, from the left, from the front and by the camera, all at once or one at a time.
 *
 * In every view the box moves, turns and is sized by what is taken hold of, and in the three flat views only
 * along the two axes that view shows. In Perspective, which at rest is what the camera sees, each axis has
 * an arrow and a ring of its own, and a drag beside them turns the view, never the track. The views, their
 * zoom and their places are this window's and change nothing that is drawn in the project.
 *
 * A drag is worked out from where the thing held is drawn: its place, size or offset is found that puts it
 * under the pointer (`follow`), so the same code serves every view and every angle.
 */

import {
  DEFAULT_DEPTH, apply34, mul34, planeCorners, project, rotation34, spaceMatrix, turnedBy34, type Mat34, type SpaceBox,
} from '../core/space.ts';
import { h } from './dom.ts';
import { enableFingers, handleSize, nearest, reach, type Held } from './fingers.ts';
import { theme } from './theme.ts';
import { DARK_SURFACES } from './color.ts';

type Pt = [number, number];
type V3 = [number, number, number];
type Axis = 0 | 1 | 2;
export type SpaceView = 'top' | 'left' | 'front' | 'perspective';
export type SpaceLayout = 'four' | SpaceView;
export const SPACE_LAYOUTS: readonly { value: SpaceLayout; label: string }[] = [
  { value: 'four', label: 'Four views' }, { value: 'perspective', label: 'Perspective' }, { value: 'front', label: 'Front' }, { value: 'top', label: 'Top' }, { value: 'left', label: 'Left' }];
const VIEW_LABEL: Record<SpaceView, string> = { top: 'Top', left: 'Left', front: 'Front', perspective: 'Perspective' };

/** What a view shows across and up, and the axis it looks along, with the way a turn there counts as seen. */
const FLAT: Record<Exclude<SpaceView, 'perspective'>, { across: V3; up: V3; axis: Axis; sign: 1 | -1 }> = {
  top: { across: [1, 0, 0], up: [0, 0, 1], axis: 1, sign: 1 },
  left: { across: [0, 0, -1], up: [0, 1, 0], axis: 0, sign: -1 },
  front: { across: [1, 0, 0], up: [0, 1, 0], axis: 2, sign: 1 },
};
const AXES = ['X', 'Y', 'Z'] as const;
const UNIT: readonly V3[] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
/** x, y and z apart by lightness and dash as well as by their letters. */
const AXIS_DASH: readonly number[][] = [[], [5, 3], [2, 2]];

export interface SpaceTools {
  rotate: boolean; snap: boolean; objectSpace: boolean; lockX: boolean; lockY: boolean; lockZ: boolean;
  lockAspect: boolean; fromCenter: boolean; noScaleX: boolean; noScaleY: boolean; grid: number; turnSnap: number; layout: SpaceLayout;
}

export interface SpaceHost {
  frame(): [number, number];
  tools(): SpaceTools;
  box(): SpaceBox;
  /** The other planes of the same space, drawn faintly. */
  others(): Mat34[];
  readonly held: Held;
  begin(): void;
  /** The box a gesture has come to (from where it began). */
  change(b: SpaceBox): void;
  end(label: string): void;
  cancel(): void;
  menu(x: number, y: number): void;
  zoomed(percent: number): void;
}

type Hold =
  | { kind: 'move' } | { kind: 'arrow'; axis: Axis } | { kind: 'turn'; axis: Axis } | { kind: 'pivot' } | { kind: 'size'; u: -1 | 0 | 1; v: -1 | 0 | 1 };
interface Pane { view: SpaceView; x: number; y: number; w: number; h: number }
type Gesture = { id: number; pane: Pane; from: Pt; last: Pt; b0: SpaceBox } & ({ hold: Hold; turned: number; at: number } | { hold: null; pan: boolean });

const plus = (a: readonly number[], b: readonly number[], k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** The place on the line from `a` to `c` nearest to `q`. */
function onLine(a: Pt, c: Pt, q: Pt): Pt {
  const [x, y] = [c[0] - a[0], c[1] - a[1]];
  const l = x * x + y * y;
  const k = l > 1e-9 ? Math.max(0, Math.min(1, ((q[0] - a[0]) * x + (q[1] - a[1]) * y) / l)) : 0;
  return [a[0] + x * k, a[1] + y * k];
}

export class SpaceWorkspace {
  readonly canvas: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  private readonly host: SpaceHost;
  private cams: Record<SpaceView, { zoom: number; x: number; y: number }> = { top: { zoom: 1, x: 0, y: 0 }, left: { zoom: 1, x: 0, y: 0 }, front: { zoom: 1, x: 0, y: 0 }, perspective: { zoom: 1, x: 0, y: 0 } };
  /** How far Perspective is turned away from the camera: up and down, across. */
  private orbit: Pt = [0, 0];
  private gesture: Gesture | null = null;
  /** The view last used: what the zoom field, the keys and two fingers work on. */
  private active: SpaceView = 'perspective';

  constructor(host: SpaceHost) {
    this.host = host;
    this.canvas = h('canvas', { class: 'pancrop-canvas space-canvas', tabindex: '0', 'aria-label': '3D workspace: drag the plane to move it, its squares to resize, a ring or circle to turn it, an arrow to move along one axis; in Perspective drag beside it to look from another side. Arrow keys move the track, Page Up and Page Down move it away and nearer' });
    this.g = this.canvas.getContext('2d')!;
    this.attach();
  }

  get zoomPercent(): number { return this.cams[this.active].zoom * 100; }
  set zoomPercent(v: number) { this.cams[this.active].zoom = Math.min(64, Math.max(0.01, v / 100)); }

  /** Every view as it is at first, and Perspective back at the camera. */
  fit(): void {
    for (const k of Object.keys(this.cams) as SpaceView[]) this.cams[k] = { zoom: 1, x: 0, y: 0 };
    this.orbit = [0, 0];
  }

  private size(): Pt { const r = this.canvas.getBoundingClientRect(); return [r.width, r.height]; }

  private panes(): Pane[] {
    const [w, hh] = this.size();
    const layout = this.host.tools().layout;
    // Four views need room to be taken hold of in: a narrow workspace shows the one last used.
    if (layout !== 'four' || w < 420 || hh < 260) return [{ view: layout === 'four' ? this.active : layout, x: 0, y: 0, w, h: hh }];
    const top = Math.round(hh * 0.42);
    const third = Math.round(w / 3);
    return [
      { view: 'top', x: 0, y: 0, w: third - 1, h: top - 1 }, { view: 'left', x: third, y: 0, w: third - 1, h: top - 1 }, { view: 'front', x: 2 * third, y: 0, w: w - 2 * third, h: top - 1 },
      { view: 'perspective', x: 0, y: top, w, h: hh - top },
    ];
  }

  private paneAt([x, y]: Pt): Pane {
    const all = this.panes();
    return all.find((p) => x >= p.x && x < p.x + p.w && y >= p.y && y < p.y + p.h) ?? all[all.length - 1];
  }

  private scale(p: Pane): number {
    const [W, H] = this.host.frame();
    const room = p.view === 'perspective' ? 1.35 : 1.6;
    return (Math.min(p.w / (W * room), p.h / (H * room)) || 0.1) * this.cams[p.view].zoom;
  }

  /** Where a point of space is drawn in a pane; null behind Perspective's eye. */
  private to(p: Pane, v: readonly number[]): Pt | null {
    const s = this.scale(p);
    const cam = this.cams[p.view];
    const [mx, my] = [p.x + p.w / 2 + cam.x, p.y + p.h / 2 + cam.y];
    if (p.view !== 'perspective') { const f = FLAT[p.view]; return [mx + dot(v, f.across) * s, my - dot(v, f.up) * s]; }
    const [W, H] = this.host.frame();
    let at = v;
    if (this.orbit[0] || this.orbit[1]) {
      // Seen from the side the eye steps back, so that a plane as wide as the frame does not pass it.
      const back = W * 0.7 * Math.min(1, Math.hypot(Math.sin((this.orbit[0] * Math.PI) / 180), Math.sin((this.orbit[1] * Math.PI) / 360) * 1.4));
      at = plus(apply34(this.turned(), v), [0, 0, back]);
    }
    const q = project(at, [W, H]);
    return q && [mx + (q[0] - W / 2) * s, my + (q[1] - H / 2) * s];
  }

  /** Perspective's own turn: across first, then up or down. */
  private turned(): Mat34 { return mul34(rotation34(this.orbit[0], 0, 0), rotation34(0, this.orbit[1], 0)); }

  private matrix(b: SpaceBox): Mat34 { return spaceMatrix(b, this.host.frame()); }
  private pivot(b: SpaceBox): V3 { const [W, H] = this.host.frame(); return [(b.x + b.px) * W, (b.y + b.py) * H, (b.z + b.pz) * H]; }
  private middle(b: SpaceBox): V3 { return apply34(this.matrix(b), [0, 0, 0]); }
  private corner(b: SpaceBox, u: number, v: number): V3 { const [W, H] = this.host.frame(); return apply34(this.matrix(b), [(u * W) / 2, (v * H) / 2, 0]); }

  /** The directions arrows and rings go by: the space's, or with Obj the box's own. */
  private axes(b: SpaceBox): V3[] {
    if (!this.host.tools().objectSpace) return UNIT.map((u) => [...u] as V3);
    const m = mul34(rotation34(b.rx, b.ry, b.rz), rotation34(b.ox, b.oy, b.oz));
    return UNIT.map((u) => apply34(m, u));
  }

  /** The circle's size on screen, and in space round the pivot. */
  private ring(p: Pane, b: SpaceBox): { px: number; r: number } {
    const [W, H] = this.host.frame();
    const px = Math.max(26, Math.min(Math.abs(b.w) * W, Math.abs(b.h) * H, H) * this.scale(p) * 0.26);
    const depth = p.view === 'perspective' ? this.perPixel(p, this.pivot(b)) : 1 / this.scale(p);
    return { px, r: px * depth };
  }

  /** Space per screen pixel at a point. */
  private perPixel(p: Pane, at: V3): number {
    const [a, b] = [this.to(p, at), this.to(p, plus(at, UNIT[1], 1))];
    const d = a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0;
    // Seen from right above, up is no measure: the plain scale is.
    return d > this.scale(p) * 0.3 ? 1 / d : 1 / this.scale(p);
  }

  /** The arrow of an axis on screen: from the middle of the box, never shorter than can be held. */
  private arrow(p: Pane, b: SpaceBox, axis: Axis): { from: Pt; to: Pt; along: boolean } | null {
    const mid = this.middle(b);
    const from = this.to(p, mid);
    if (!from) return null;
    const { r } = this.ring(p, b);
    const tip = this.to(p, plus(mid, this.axes(b)[axis], r * 1.5));
    if (tip && Math.hypot(tip[0] - from[0], tip[1] - from[1]) >= 16) return { from, to: tip, along: true };
    // An axis that points at the eye gets a slanted arrow: up and right is away.
    const k = this.ring(p, b).px * 1.05;
    return { from, to: [from[0] + k * 0.74, from[1] - k * 0.67], along: false };
  }

  private ringPoints(p: Pane, b: SpaceBox, axis: Axis): (Pt | null)[] {
    const c = this.pivot(b);
    const { r } = this.ring(p, b);
    const ax = this.axes(b);
    const [e, f] = [ax[(axis + 1) % 3], ax[(axis + 2) % 3]];
    return Array.from({ length: 49 }, (_, i) => { const a = (i * Math.PI) / 24; return this.to(p, plus(plus(c, e, r * Math.cos(a)), f, r * Math.sin(a))); });
  }

  // Taking hold

  private hit(p: Pane, q: Pt): Hold | null {
    const b = this.host.box();
    const t = this.host.tools();
    const m = this.matrix(b);
    const pts = planeCorners(m, this.host.frame()).map((c) => this.to(p, c));
    const near = (a: Pt | null, d: number) => !!a && Math.hypot(a[0] - q[0], a[1] - q[1]) <= d;
    const piv = this.to(p, this.pivot(b));
    if (near(piv, 6)) return { kind: 'pivot' };
    const seen = pts.every((x) => x) ? (pts as Pt[]) : null;
    const small = seen ? Math.min(Math.hypot(seen[1][0] - seen[0][0], seen[1][1] - seen[0][1]), Math.hypot(seen[3][0] - seen[0][0], seen[3][1] - seen[0][1])) : 0;
    const squares = ([-1, 0, 1] as const).flatMap((u) => ([-1, 0, 1] as const).flatMap((v) => (u || v ? [{ u, v, at: this.to(p, this.corner(b, u, v)) }] : []))).flatMap((s) => (s.at ? [{ ...s, at: s.at }] : []));
    const sq = nearest(squares, (s) => s.at, q, Math.max(7, Math.min(reach(7), small / 3)));
    if (sq) return { kind: 'size', u: sq.u, v: sq.v };
    if (p.view === 'perspective') {
      const arrows = ([0, 1, 2] as const).flatMap((axis) => { const a = this.arrow(p, b, axis); return a ? [{ axis, at: a.to }] : []; });
      const a = nearest(arrows, (x) => x.at, q, reach(9));
      if (a) return { kind: 'arrow', axis: a.axis };
      if (t.rotate) {
        // The nearest place on each ring, between its drawn points too.
        const rings = ([0, 1, 2] as const).flatMap((axis) => { const pts = this.ringPoints(p, b, axis); return pts.slice(1).flatMap((to, i) => { const a = pts[i]; return a && to ? [{ axis, at: onLine(a, to, q) }] : []; }); });
        const r = nearest(rings, (x) => x.at, q, reach(6));
        if (r) return { kind: 'turn', axis: r.axis };
      }
    } else if (piv && t.rotate) {
      const { px } = this.ring(p, b);
      if (Math.abs(Math.hypot(piv[0] - q[0], piv[1] - q[1]) - px) <= Math.max(6, Math.min(reach(6), px / 3))) return { kind: 'turn', axis: FLAT[p.view].axis };
    }
    if (near(piv, Math.min(reach(6), 14))) return { kind: 'pivot' };
    if (seen) {
      let inside = false;
      for (let i = 0, j = 3; i < 4; j = i++) if ((seen[i][1] > q[1]) !== (seen[j][1] > q[1]) && q[0] < ((seen[j][0] - seen[i][0]) * (q[1] - seen[i][1])) / (seen[j][1] - seen[i][1]) + seen[i][0]) inside = !inside;
      if (inside) return { kind: 'move' };
      // On edge a plane is a line: that can be held too.
      for (let i = 0; i < 4; i++) {
        if (near(onLine(seen[i], seen[(i + 1) % 4], q), reach(5))) return { kind: 'move' };
      }
    }
    return null;
  }

  /**
   * Values of `n` numbers that put what `draw` draws under `target` (or as near as they can), from `start`:
   * a few steps of the straight way there, which perspective bends only a little.
   */
  private follow(draw: (v: number[]) => Pt | null, target: Pt, start: number[]): number[] {
    let v = start;
    for (let step = 0; step < 8; step++) {
      const at = draw(v);
      if (!at) return v;
      const e = [target[0] - at[0], target[1] - at[1]];
      if (Math.hypot(e[0], e[1]) < 1e-3) break;
      const eps = 0.5;
      const J = v.map((_, i) => { const w = draw(v.map((x, k) => (k === i ? x + eps : x))); return w ? [(w[0] - at[0]) / eps, (w[1] - at[1]) / eps] : [0, 0]; });
      if (v.length === 1) {
        const l = J[0][0] ** 2 + J[0][1] ** 2;
        if (l < 1e-10) return v;
        v = [v[0] + (e[0] * J[0][0] + e[1] * J[0][1]) / l];
      } else {
        const det = J[0][0] * J[1][1] - J[1][0] * J[0][1];
        // Two sizes that move the corner along one line cannot both be found: the longer one is.
        if (Math.abs(det) < 1e-3 * (Math.hypot(...J[0]) * Math.hypot(...J[1]) + 1e-9)) {
          const k = Math.hypot(...J[0]) >= Math.hypot(...J[1]) ? 0 : 1;
          const l = J[k][0] ** 2 + J[k][1] ** 2;
          if (l < 1e-10) return v;
          v = v.map((x, i) => (i === k ? x + (e[0] * J[k][0] + e[1] * J[k][1]) / l : x));
        } else v = [v[0] + (e[0] * J[1][1] - J[1][0] * e[1]) / det, v[1] + (J[0][0] * e[1] - e[0] * J[0][1]) / det];
      }
      if (!v.every(Number.isFinite)) return start;
    }
    return v;
  }

  /** The box a hold makes when the pointer is at `q`. */
  private result(gs: Gesture & { hold: Hold }, q: Pt, e: PointerEvent): SpaceBox {
    const [W, H] = this.host.frame();
    const t = this.host.tools();
    const { pane: p, b0, hold } = gs;
    const straight = this.host.held.has('straight', e, 'shift');
    const grid = (v: number, from: number) => (t.snap && v !== from ? Math.round(v / t.grid) * t.grid : v);
    const moved = (d: V3): SpaceBox => {
      const locks = [t.lockX, t.lockY, t.lockZ];
      if (t.objectSpace) { const ax = this.axes(b0); d = ax.reduce<V3>((s, a, i) => (locks[i] ? s : plus(s, a, dot(d, a))), [0, 0, 0]); } else d = d.map((v, i) => (locks[i] ? 0 : v)) as V3;
      return { ...b0, x: grid(b0.x * W + d[0], b0.x * W) / W, y: grid(b0.y * H + d[1], b0.y * H) / H, z: grid(b0.z * H + d[2], b0.z * H) / H };
    };
    const by: Pt = [q[0] - gs.from[0], q[1] - gs.from[1]];
    const drawn = (v: V3): Pt => { const a = this.to(p, v) ?? gs.from; return [a[0] + by[0], a[1] + by[1]]; };
    if (hold.kind === 'move') {
      if (straight) { if (Math.abs(by[0]) >= Math.abs(by[1])) by[1] = 0; else by[0] = 0; }
      const mid = this.middle(b0);
      // The two axes the view shows; in Perspective across and up at the box's depth, as the view is turned.
      const turned = this.turned();
      const [a, u] = p.view === 'perspective' ? ([[turned[0], turned[1], turned[2]], [turned[4], turned[5], turned[6]]] as V3[]) : [FLAT[p.view].across, FLAT[p.view].up];
      const [m, n] = this.follow((v) => this.to(p, plus(plus(mid, a, v[0]), u, v[1])), drawn(mid), [0, 0]);
      return moved(plus(plus([0, 0, 0], a, m), u, n));
    }
    if (hold.kind === 'arrow') {
      const a = this.axes(b0)[hold.axis];
      const mid = this.middle(b0);
      const arrow = this.arrow(p, b0, hold.axis)!;
      const d = arrow.along ? this.follow((v) => this.to(p, plus(mid, a, v[0])), drawn(mid), [0])[0] : ((by[0] * 0.74 - by[1] * 0.67) * this.perPixel(p, mid));
      return moved(plus([0, 0, 0], a, d));
    }
    if (hold.kind === 'pivot') {
      const at = this.pivot(b0);
      if (p.view === 'perspective') {
        const [m, n] = this.follow((v) => this.to(p, plus(at, [v[0], v[1], 0])), drawn(at), [0, 0]);
        return { ...b0, px: b0.px + m / W, py: b0.py + n / H };
      }
      const f = FLAT[p.view];
      const s = this.scale(p);
      const to = plus(plus(at, f.across, by[0] / s), f.up, -by[1] / s).map((v, i) => grid(v, at[i]));
      return { ...b0, px: to[0] / W - b0.x, py: to[1] / H - b0.y, pz: to[2] / H - b0.z };
    }
    if (hold.kind === 'turn') {
      let step = 0;
      if (p.view === 'perspective') {
        // Along the ring where it was taken: how far it runs on screen for a degree.
        const c = this.pivot(b0);
        const ax = this.axes(b0);
        const [e1, e2] = [ax[(hold.axis + 1) % 3], ax[(hold.axis + 2) % 3]];
        const { r } = this.ring(p, b0);
        const on = (a: number) => this.to(p, plus(plus(c, e1, r * Math.cos(a)), e2, r * Math.sin(a)));
        const [a0, a1] = [on(gs.at), on(gs.at + 0.02)];
        if (a0 && a1) { const d = [(a1[0] - a0[0]) / 0.02, (a1[1] - a0[1]) / 0.02]; const l = d[0] ** 2 + d[1] ** 2; if (l > 1) step = ((by[0] * d[0] + by[1] * d[1]) / l) * (180 / Math.PI); }
        // By the right hand with z toward the viewer: this space's own circle about x and y runs the other way.
        if (hold.axis !== 2) step = -step;
        gs.turned = step;
      } else {
        const c = this.to(p, this.pivot(b0))!;
        const angle = (v: Pt) => Math.atan2(-(v[1] - c[1]), v[0] - c[0]) * (180 / Math.PI);
        let d = angle(q) - angle(gs.last);
        if (d > 180) d -= 360;
        if (d < -180) d += 360;
        gs.turned += d * FLAT[p.view].sign;
        gs.last = q;
      }
      let deg = gs.turned;
      if (straight) deg = Math.round(deg / 15) * 15;
      else if (t.snap) deg = Math.round(deg / t.turnSnap) * t.turnSnap;
      if (this.host.held.has('orient', e, 'alt')) { const [ox, oy, oz] = turnedBy34([b0.ox, b0.oy, b0.oz], hold.axis, deg, t.objectSpace); return { ...b0, ox, oy, oz }; }
      const [rx, ry, rz] = turnedBy34([b0.rx, b0.ry, b0.rz], hold.axis, deg, t.objectSpace);
      return { ...b0, rx, ry, rz };
    }
    // Size: the held square under the pointer, the middle or the opposite side staying where it is.
    const { u, v } = hold;
    const centered = t.fromCenter !== e.altKey;
    const free = [!!u && !t.noScaleX, !!v && !t.noScaleY];
    const sized = (w: number, hh: number): SpaceBox => {
      const next = { ...b0, w: w / W, h: hh / H };
      if (centered) return next;
      const d = plus(this.corner(b0, -u, -v), this.corner(next, -u, -v), -1);
      return { ...next, x: next.x + d[0] / W, y: next.y + d[1] / H, z: next.z + d[2] / H };
    };
    const [w0, h0] = [b0.w * W, b0.h * H];
    const target = drawn(this.corner(b0, u, v));
    const draw = (b: SpaceBox) => this.to(p, this.corner(b, u, v));
    if (!free[0] && !free[1]) return b0;
    if (t.lockAspect !== e.shiftKey && w0 && h0) {
      const long = Math.max(Math.abs(w0), Math.abs(h0));
      const k = this.follow((x) => draw(sized((w0 * x[0]) / long, (h0 * x[0]) / long)), target, [long])[0] / long;
      return sized(w0 * k, h0 * k);
    }
    if (free[0] && free[1]) { const [w, hh] = this.follow((x) => draw(sized(x[0], x[1])), target, [w0, h0]); return sized(w, hh); }
    return free[0] ? sized(this.follow((x) => draw(sized(x[0], h0)), target, [w0])[0], h0) : sized(w0, this.follow((x) => draw(sized(w0, x[0])), target, [h0])[0]);
  }

  private static readonly LABEL: Record<Hold['kind'], string> = { move: 'Move track in space', arrow: 'Move track in space', turn: 'Turn track in space', pivot: 'Move rotation offset', size: 'Resize track' };

  private attach(): void {
    const c = this.canvas;
    const local = (e: { clientX: number; clientY: number }): Pt => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const zoomAt = (q: Pt, k: number) => {
      const p = this.paneAt(q);
      this.active = p.view;
      const cam = this.cams[p.view];
      const z = Math.min(64, Math.max(0.01, cam.zoom * k));
      // What is under the pointer stays under it.
      const [mx, my] = [q[0] - (p.x + p.w / 2) - cam.x, q[1] - (p.y + p.h / 2) - cam.y];
      this.cams[p.view] = { zoom: z, x: cam.x - mx * (z / cam.zoom - 1), y: cam.y - my * (z / cam.zoom - 1) };
      this.draw();
    };
    c.addEventListener('wheel', (e) => { e.preventDefault(); if (!this.gesture) zoomAt(local(e), Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
    enableFingers(c, {
      zoom: (k, at) => zoomAt([at[0], at[1]], k),
      pan: (dx, dy) => { const cam = this.cams[this.active]; this.cams[this.active] = { ...cam, x: cam.x + dx, y: cam.y + dy }; this.draw(); },
      cancel: () => this.cancel(),
    });
    c.addEventListener('pointerdown', (e) => {
      if (this.gesture || (e.button !== 0 && e.button !== 1)) return;
      c.focus({ preventScroll: true });
      const q = local(e);
      const pane = this.paneAt(q);
      this.active = pane.view;
      const hold = e.button === 1 ? null : this.hit(pane, q);
      const base = { id: e.pointerId, pane, from: q, last: q, b0: this.host.box() };
      if (hold) {
        let at = 0;
        if (hold.kind === 'turn' && pane.view === 'perspective') { let best = Infinity; const pts = this.ringPoints(pane, base.b0, hold.axis); pts.slice(1).forEach((to, i) => { const a = pts[i]; if (!a || !to) return; const x = onLine(a, to, q); const d = Math.hypot(x[0] - q[0], x[1] - q[1]); if (d < best) { best = d; at = ((i + Math.hypot(x[0] - a[0], x[1] - a[1]) / (Math.hypot(to[0] - a[0], to[1] - a[1]) || 1)) * Math.PI) / 24; } }); }
        this.gesture = { ...base, hold, turned: 0, at };
        this.host.begin();
      } else this.gesture = { ...base, hold: null, pan: e.button === 1 || pane.view !== 'perspective' };
      c.setPointerCapture(e.pointerId);
      e.preventDefault();
      this.draw();
    });
    c.addEventListener('pointermove', (e) => {
      const q = local(e);
      const gs = this.gesture;
      if (!gs) {
        const hit = this.hit(this.paneAt(q), q);
        c.style.cursor = !hit ? 'default' : hit.kind === 'move' || hit.kind === 'arrow' ? 'move' : hit.kind === 'turn' ? 'grab' : hit.kind === 'pivot' ? 'crosshair' : 'nwse-resize';
        return;
      }
      if (gs.id !== e.pointerId) return;
      if (gs.hold) { this.host.change(this.result(gs, q, e)); return; }
      const [dx, dy] = [q[0] - gs.last[0], q[1] - gs.last[1]];
      gs.last = q;
      if (gs.pan) { const cam = this.cams[gs.pane.view]; this.cams[gs.pane.view] = { ...cam, x: cam.x + dx, y: cam.y + dy }; }
      else this.orbit = [Math.max(-90, Math.min(90, this.orbit[0] + dy * 0.4)), this.orbit[1] - dx * 0.4];
      this.draw();
    });
    const end = (e: PointerEvent, keep: boolean) => {
      const gs = this.gesture;
      if (!gs || gs.id !== e.pointerId) return;
      if (!keep) { this.cancel(); return; }
      this.gesture = null;
      if (gs.hold) this.host.end(SpaceWorkspace.LABEL[gs.hold.kind]);
      this.draw();
    };
    c.addEventListener('pointerup', (e) => end(e, true));
    c.addEventListener('lostpointercapture', (e) => end(e, true));
    c.addEventListener('pointercancel', (e) => end(e, false));
    c.addEventListener('contextmenu', (e) => { e.preventDefault(); if (this.gesture) this.cancel(); this.host.menu(e.clientX, e.clientY); });
    c.addEventListener('keydown', (e) => {
      const at = ({ ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowDown: [1, -1], ArrowUp: [1, 1], PageDown: [2, -1], PageUp: [2, 1] } as Record<string, [Axis, 1 | -1]>)[e.key];
      if (!at || this.gesture) return;
      e.preventDefault();
      e.stopPropagation();
      const [W, H] = this.host.frame();
      const b = this.host.box();
      const d = at[1] * (this.host.tools().snap ? this.host.tools().grid : 1) * (e.shiftKey ? 10 : 1);
      this.host.begin();
      this.host.change({ ...b, x: b.x + (at[0] === 0 ? d / W : 0), y: b.y + (at[0] === 1 ? d / H : 0), z: b.z + (at[0] === 2 ? d / H : 0) });
      this.host.end('Move track in space');
    });
  }

  /** Ends a gesture as if it had not been; false when none was running. */
  cancel(): boolean {
    const gs = this.gesture;
    if (!gs) return false;
    this.gesture = null;
    if (gs.hold) this.host.cancel();
    this.draw();
    return true;
  }

  // Drawing

  draw(): void {
    const c = this.canvas;
    const [w, hh] = this.size();
    if (!w || !hh) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(hh * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(hh * dpr); }
    const g = this.g;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = theme.s.line;
    g.fillRect(0, 0, w, hh);
    const b = this.host.box();
    const others = this.host.others();
    for (const p of this.panes()) this.drawPane(p, b, others);
    this.host.zoomed(this.zoomPercent);
  }

  private line(p: Pane, pts: readonly (readonly number[])[], closed = false): void {
    const g = this.g;
    g.beginPath();
    let pen = false;
    for (const v of closed ? [...pts, pts[0]] : pts) {
      const q = this.to(p, v);
      if (!q) { pen = false; continue; }
      if (pen) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]);
      pen = true;
    }
    g.stroke();
  }

  private drawPane(p: Pane, b: SpaceBox, others: readonly Mat34[]): void {
    const g = this.g;
    const t = this.host.tools();
    const [W, H] = this.host.frame();
    g.save();
    g.beginPath();
    g.rect(p.x, p.y, p.w, p.h);
    g.clip();
    g.fillStyle = theme.s === DARK_SURFACES ? theme.s.input : theme.s.stage;
    g.fillRect(p.x, p.y, p.w, p.h);
    g.lineWidth = 1;
    // The frame: what the camera shows of z = 0.
    const frame: V3[] = [[-W / 2, H / 2, 0], [W / 2, H / 2, 0], [W / 2, -H / 2, 0], [-W / 2, -H / 2, 0]];
    if (p.view === 'front' || p.view === 'perspective') {
      const q = frame.map((v) => this.to(p, v));
      if (q.every((x) => x)) { g.fillStyle = theme.s.stageFrame; g.beginPath(); q.forEach((x, i) => (i ? g.lineTo(x![0], x![1]) : g.moveTo(x![0], x![1]))); g.fill(); }
    }
    if (p.view !== 'perspective') this.drawGrid(p, t);
    g.strokeStyle = theme.stageVeil(0.45);
    this.line(p, frame, true);
    if (p.view === 'perspective' && (this.orbit[0] || this.orbit[1])) {
      // Looked at from the side: the axes through the middle of the frame, so there is an up and an away.
      g.strokeStyle = theme.stageVeil(0.25);
      for (const u of UNIT) this.line(p, [plus([0, 0, 0], u, -H / 2), plus([0, 0, 0], u, H / 2)]);
    }
    g.setLineDash([3, 3]);
    g.strokeStyle = theme.stageVeil(0.35);
    for (const m of others) this.line(p, planeCorners(m, [W, H]), true);
    g.setLineDash([]);

    const m = this.matrix(b);
    // Its depth, faintly: front and back of the box the plane lies in the middle of.
    const deep = (DEFAULT_DEPTH * H) / 2;
    g.strokeStyle = theme.stageVeil(0.3);
    for (const z of [-deep, deep]) this.line(p, frame.map((v) => apply34(m, [v[0], v[1], z])), true);
    const quad = planeCorners(m, [W, H]);
    g.strokeStyle = theme.stage;
    this.line(p, quad, true);
    // The picture's top edge is the thicker one.
    g.lineWidth = 3;
    this.line(p, [quad[0], quad[1]]);
    g.lineWidth = 1;
    g.fillStyle = theme.s.stageInk;
    const big = handleSize(3.5);
    for (const u of [-1, 0, 1]) for (const v of [-1, 0, 1]) { const q = u || v ? this.to(p, this.corner(b, u, v)) : null; if (q) g.fillRect(q[0] - big, q[1] - big, big * 2, big * 2); }

    const hold = this.gesture?.hold && this.gesture.pane.view === p.view ? this.gesture.hold : null;
    const ink = (on: boolean) => { g.strokeStyle = on ? theme.ink : theme.s.stageInk; g.fillStyle = on ? theme.ink : theme.s.stageInk; g.lineWidth = on ? 2.5 : 1; };
    g.font = '10px system-ui, sans-serif';
    const piv = this.to(p, this.pivot(b));
    if (p.view === 'perspective') {
      for (const axis of [0, 1, 2] as const) {
        ink(hold?.kind === 'turn' && hold.axis === axis);
        g.setLineDash(AXIS_DASH[axis]);
        g.globalAlpha = t.rotate ? 1 : 0.35;
        g.beginPath();
        let pen = false;
        for (const q of this.ringPoints(p, b, axis)) { if (!q) { pen = false; continue; } if (pen) g.lineTo(q[0], q[1]); else g.moveTo(q[0], q[1]); pen = true; }
        g.stroke();
        g.setLineDash([]);
        g.globalAlpha = 1;
        const a = this.arrow(p, b, axis);
        if (!a) continue;
        const locked = [t.lockX, t.lockY, t.lockZ][axis];
        ink(hold?.kind === 'arrow' && hold.axis === axis);
        g.globalAlpha = locked ? 0.35 : 1;
        const l = Math.hypot(a.to[0] - a.from[0], a.to[1] - a.from[1]) || 1;
        const [dx, dy] = [(a.to[0] - a.from[0]) / l, (a.to[1] - a.from[1]) / l];
        g.beginPath(); g.moveTo(...a.from); g.lineTo(...a.to); g.stroke();
        const k = handleSize(6);
        g.beginPath(); g.moveTo(a.to[0] + dx * k, a.to[1] + dy * k); g.lineTo(a.to[0] - dy * k * 0.6, a.to[1] + dx * k * 0.6); g.lineTo(a.to[0] + dy * k * 0.6, a.to[1] - dx * k * 0.6); g.closePath(); g.fill();
        g.fillText(AXES[axis], a.to[0] + dx * (k + 6) - 3, a.to[1] + dy * (k + 6) + 4);
        g.globalAlpha = 1;
      }
    } else if (piv) {
      const { px } = this.ring(p, b);
      ink(hold?.kind === 'turn');
      g.globalAlpha = t.rotate ? 1 : 0.35;
      g.beginPath(); g.arc(piv[0], piv[1], px, 0, Math.PI * 2); g.stroke();
      g.globalAlpha = 1;
      const f = FLAT[p.view];
      const name = (v: V3) => AXES[v.findIndex((x) => x !== 0)];
      // The way the axes run in this view, z to the left where it is seen from the left.
      const side = f.across.some((x) => x < 0) ? -1 : 1;
      ink(false);
      g.beginPath(); g.moveTo(...piv); g.lineTo(piv[0] + side * px * 0.7, piv[1]); g.moveTo(...piv); g.lineTo(piv[0], piv[1] - px * 0.7); g.stroke();
      g.fillText(name(f.across), piv[0] + side * (px * 0.7 + 6) - 3, piv[1] + 4);
      g.fillText(name(f.up), piv[0] - 3, piv[1] - px * 0.7 - 4);
    }
    if (piv) { ink(hold?.kind === 'pivot'); g.beginPath(); g.arc(piv[0], piv[1], 4, 0, Math.PI * 2); g.stroke(); }
    g.fillStyle = theme.stageVeil(0.75);
    g.fillText(`${VIEW_LABEL[p.view]}${p.view === 'perspective' ? (this.orbit[0] || this.orbit[1] ? ' (turned: Fit goes back to the camera)' : ' (the camera)') : ''}`, p.x + 6, p.y + 13);
    g.restore();
  }

  private drawGrid(p: Pane, t: SpaceTools): void {
    if (!t.snap) return;
    const g = this.g;
    const s = this.scale(p) * Math.max(2, t.grid);
    if (s < 5) return;
    const o = this.to(p, [0, 0, 0])!;
    g.fillStyle = theme.stageVeil(0.25);
    for (let x = o[0] - Math.floor((o[0] - p.x) / s) * s; x < p.x + p.w; x += s) for (let y = o[1] - Math.floor((o[1] - p.y) / s) * s; y < p.y + p.h; y += s) g.fillRect(x, y, 1, 1);
  }
}
