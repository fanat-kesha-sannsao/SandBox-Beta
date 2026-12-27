/**
 * 3D Source Alpha on the GPU (0.4.0). `core/space.ts` is the model and `spacePixel` the CPU reference this
 * mirrors. One program per number of planes that cross each other; a plane that crosses none is drawn by the
 * program for one.
 */
import { CROSSING_SAMPLES, MAX_TAPS, NEAR } from '../core/space.ts';

/** Planes one pass can order: their pictures are bound at once, and WebGL 2 promises 16 textures. */
export const MAX_MEETING = 12;
/** Planes a plane can be compared with where more than that cross (drawn one rank at a time, in order at each pixel's middle). */
export const MAX_RANKED = 128;

const f = (v: number) => (Number.isInteger(v) ? `${v}.0` : String(v));

/** `n` planes ordered in one pass, or with 0 one plane where it has rank `u_rank` among `u_count` others. */
export function spaceShader(n: number): string {
  const count = Math.max(1, n);
  const all = Array.from({ length: count }, (_, i) => i);
  return `#version 300 es
precision highp float;
precision highp int;
${all.map((i) => `uniform sampler2D u_tex${i};`).join('\n')}
uniform vec3 u_u[${count}];     // (x, y, 1) in frame px · row = the picture's place, times one over the depth
uniform vec3 u_v[${count}];
uniform vec3 u_q[${count}];     // one over the depth: the nearer, the larger
uniform float u_alpha[${count}];
uniform vec2 u_frame;
uniform float u_scale;
${n === 0 ? `uniform vec3 u_rows[${MAX_RANKED}];  // above 0 where this plane is the nearer\nuniform int u_count;\nuniform int u_rank;` : ''}
out vec4 o;

float inside(float d, float g) { return clamp(d / max(g, 1e-9) + 0.5, 0.0, 1.0); }

vec4 seen(sampler2D t, vec3 ru, vec3 rv, vec3 rq, float alpha, vec3 p) {
  float q = dot(rq, p);
  if (!(q > ${f(NEAR)} && q < ${f(1 / NEAR)})) return vec4(0.0);
  vec2 at = vec2(dot(ru, p), dot(rv, p)) / q;
  // How the picture's place changes across and down one render pixel.
  vec2 dx = (vec2(ru.x, rv.x) - at * rq.x) / q / u_scale;
  vec2 dy = (vec2(ru.y, rv.y) - at * rq.y) / q / u_scale;
  float cover = alpha * inside(min(at.x, u_frame.x - at.x), length(vec2(dx.x, dy.x))) * inside(min(at.y, u_frame.y - at.y), length(vec2(dx.y, dy.y)));
  if (cover <= 0.0) return vec4(0.0);
  ivec2 n = ivec2(clamp(ceil(vec2(length(dx), length(dy)) * u_scale - 0.01), 1.0, ${f(MAX_TAPS)}));
  vec4 c = vec4(0.0);
  for (int b = 0; b < n.y; b++) for (int a = 0; a < n.x; a++) {
    vec2 s = (vec2(a, b) + 0.5) / vec2(n) - 0.5;
    c += textureLod(t, (at + dx * s.x + dy * s.y) / u_frame, 0.0);
  }
  return c * (cover / float(n.x * n.y));
}

void main() {
  vec3 p = vec3(gl_FragCoord.xy / u_scale, 1.0);
${n === 0 ? `  int rank = 0;
  for (int i = 0; i < u_count; i++) if (dot(u_rows[i], p) > 0.0) rank++;
  if (rank != u_rank) discard;` : ''}
${count === 1 ? '  o = seen(u_tex0, u_u[0], u_v[0], u_q[0], u_alpha[0], p);' : `  vec4 c[${count}];
${all.map((i) => `  c[${i}] = seen(u_tex${i}, u_u[${i}], u_v[${i}], u_q[${i}], u_alpha[${i}], p);`).join('\n')}
  vec2 at[${CROSSING_SAMPLES.length}];
${CROSSING_SAMPLES.map(([x, y], i) => `  at[${i}] = vec2(${f(x)}, ${f(y)});`).join('\n')}
  o = vec4(0.0);
  for (int s = 0; s < ${CROSSING_SAMPLES.length}; s++) {
    vec3 ps = vec3(p.xy + at[s] / u_scale, 1.0);
    float d[${count}];
    for (int i = 0; i < ${count}; i++) d[i] = dot(u_q[i], ps);
    vec4 sum = vec4(0.0);
    int done = 0;
    // From the farthest; planes that lie in one in track order.
    for (int k = 0; k < ${count}; k++) {
      int far = -1;
      for (int i = 0; i < ${count}; i++) if ((done & (1 << i)) == 0 && (far < 0 || d[i] < d[far])) far = i;
      done |= 1 << far;
      sum = c[far] + sum * (1.0 - c[far].a);
    }
    o += sum / ${f(CROSSING_SAMPLES.length)};
  }`}
}`;
}
