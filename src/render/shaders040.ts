/**
 * 0.4.0's video effects on the GPU: a body for every `run` of `core/effects040.ts`, whose CPU
 * functions these mirror step by step. They go behind the head of `shaders026.ts` and are compiled
 * when first used.
 */
import { SWEEP } from '../core/effects040.ts';

const MAIN = (body: string, before = '') => `${before}
void main() {
  vec2 p = gl_FragCoord.xy / u_scale;
  ${body}
}`;

const LINE = `
float line(float x, int a, int b) { float i = floor(x), t = x - i; float u = 2.0 * hash3(int(i), a, b) - 1.0, v = 2.0 * hash3(int(i) + 1, a, b) - 1.0; return u + (v - u) * t * t * (3.0 - 2.0 * t); }`;

export const BODIES_040: Record<string, string> = {
  filmlook: MAIN(`
  vec4 s = over(u_in0, p + vec2(u_p[9], u_p[10]));
  if (s.a <= 1e-6) { o = vec4(0.0); return; }
  vec3 v = s.rgb / s.a * vec3(u_p[0], u_p[1], u_p[2]);
  float g = luma(v), n = 0.0;
  // The middle of the frame pixel this belongs to: a small preview shows the grain of the full picture.
  vec2 at = floor(p) + 0.5;
  if (u_p[11] > 0.0) {
    vec2 q = at / u_p[13], i = floor(q), f = q - i;
    ivec2 c = ivec2(i);
    float top = mix(cell(c), cell(c + ivec2(1, 0)), f.x), low = mix(cell(c + ivec2(0, 1)), cell(c + ivec2(1, 1)), f.x);
    n = clamp(u_p[11] + u_p[12] * 3.0 * mix(top, low, f.y), 0.0, 1.0);
  }
  vec3 e = pow(clamp((g + (v - g) * u_p[3]) * u_p[4] + u_p[5], 0.0, 1.0), vec3(u_p[6], u_p[7], u_p[8]));
  vec3 a = 1.0 - (1.0 - e) * (1.0 - n);
  for (int k = 0; k < int(u_p[15]); k++) {
    vec4 m = row(2 * k), l = row(2 * k + 1);
    float d = m.w == 1.0 ? abs(at.x - m.x) : distance(at, m.xy);
    a = mix(a, vec3(l.x), clamp(m.z + 0.5 - d, 0.0, 1.0) * l.y);
  }
  o = premul(a, s.a);`, `
float cell(ivec2 c) { int f = int(u_p[14]); return hash3(c.x, c.y, f) + hash3(c.x, c.y, f + 65536) + hash3(c.x, c.y, f + 131072) - 1.5; }`),
  sweep: MAIN(`
  vec4 a = vec4(0.0);
  vec2 c = vec2(u_p[2], u_p[3]), d = p - c;
  for (int k = 0; k < ${SWEEP}; k++) {
    float t = (float(k) + 0.5) / ${SWEEP}.0;
    vec2 q;
    if (u_p[0] < 0.5) q = c + d * (1.0 - u_p[4] * t);
    else if (u_p[0] < 1.5) { float r = u_p[4] * (t - 0.5); q = c + vec2(cos(r) * d.x - sin(r) * d.y, sin(r) * d.x + cos(r) * d.y); }
    else q = p + c * (t - 0.5);
    a += over(u_in0, q) / ${SWEEP}.0;
  }
  o = u_p[1] >= 1.0 ? a : mix(own(u_in1), a, u_p[1]);`),
  softlight: MAIN(`
  vec4 c = own(u_in0);
  vec3 l = own(u_in1).rgb * vec3(u_p[0], u_p[1], u_p[2]);
  vec3 lit = c.a > 0.0 ? c.rgb + l - c.rgb * l / c.a : vec3(0.0);
  o = vec4(clamp(c.rgb + (lit - c.rgb) * u_p[3], 0.0, c.a), c.a);`),
  selfwarp: MAIN(`
  vec4 m = own(u_in1);
  o = over(u_in0, p + vec2(u_p[0] * (value(m, u_p[4]) - u_p[2]), u_p[1] * (value(m, u_p[5]) - u_p[3])));`, `
float value(vec4 m, float k) { return k > 2.5 ? luma(m.rgb) : k > 1.5 ? m.b : k > 0.5 ? m.g : m.r; }`),
  rings: MAIN(`
  vec2 d = p - vec2(u_p[0], u_p[1]);
  float r = length(d);
  o = over(u_in0, r < 1e-3 ? p : p + d * (u_p[2] * sin(u_p[3] * r + u_p[4]) * exp(-u_p[5] * r) / r));`),
  placed: MAIN(`
  vec2 c = vec2(u_p[4], u_p[5]), d = p - c - vec2(u_p[6], u_p[7]);
  o = over(u_in0, c + vec2(u_p[0] * d.x + u_p[1] * d.y, u_p[2] * d.x + u_p[3] * d.y));`),
  shear: MAIN(`
  float x = u_p[0] * pull(p.y, 50), y = u_p[1] * pull(p.x, 51);
  vec4 a = vec4(0.0);
  for (int k = 0; k < ${SWEEP}; k++) {
    float t = 1.0 - u_p[3] * ((float(k) + 0.5) / ${SWEEP}.0);
    a += (over(u_in0, p + vec2(x * t, 0.0)) + over(u_in0, p + vec2(0.0, y * t))) / ${2 * SWEEP}.0;
  }
  o = mix(own(u_in0), a, u_p[6]);`, `${LINE}
float bands(float v, int axis, int at) { return 0.7 * line(v / u_p[2], axis, at) + 0.3 * line(3.1 * v / u_p[2], axis + 2, at); }
float pull(float v, int axis) { int at = int(u_p[4]); return mix(bands(v, axis, at), bands(v, axis, at + 1), u_p[5] * u_p[5] * (3.0 - 2.0 * u_p[5])); }`),
};
