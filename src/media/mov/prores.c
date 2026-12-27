/*
 * ProRes frames (SMPTE RDD 36) to straight RGBA, 8 bits a channel (0.4.0).
 *
 * Rewritten in C from BananaV's decoder (crates/prores/src/decode.rs and lib.rs at b90f413, GPL-3.0-or-later; see
 * THIRD_PARTY_NOTICES.md): its order of headers, slices and codewords, its tables and its lossless alpha. Changed
 * here: the samples keep four times their 10-bit steps until they are colors, so nothing is rounded twice; the
 * inverse transform works on four columns at once; half-width chroma is interpolated; the picture ends as RGBA.
 *
 * Freestanding: no library, no imports. A frame is untrusted: every size is checked against the bytes there are,
 * and a slice that does not decode is left out (grey, or transparent where the frame has alpha) and counted.
 */

typedef unsigned char u8;
typedef unsigned short u16;
typedef short i16;
typedef unsigned int u32;
typedef int i32;
typedef unsigned long long u64;
typedef float f4 __attribute__((vector_size(16)));
typedef i32 i4 __attribute__((vector_size(16)));
typedef i16 s8 __attribute__((vector_size(16)));
typedef i16 s4 __attribute__((vector_size(8)));

#define EXPORT(name) __attribute__((export_name(#name))) name

/* What is wrong with a frame; `decode` returns one of these, or the number of slices left out. */
enum { NOT_PRORES = -1, BAD_HEADER = -2, TOO_LARGE = -3, NO_MEMORY = -4, NEWER = -5 };

extern u8 __heap_base;

static u32 heapEnd;
static u32 outAt, outWidth, outHeight, outAlpha, inAt;

static int grow(u32 end) {
  u32 have = __builtin_wasm_memory_size(0) * 65536u;
  if (end <= have) return 1;
  return __builtin_wasm_memory_grow(0, (end - have + 65535u) / 65536u) != (unsigned long)-1;
}

/* The largest frame: 8192 x 4320. */
#define MAX_PIXELS (8192u * 4320u)

static const u8 SCAN[64] = {
  0, 1, 8, 9, 2, 3, 10, 11, 16, 17, 24, 25, 18, 19, 26, 27, 4, 5, 12, 20, 13, 6, 7, 14, 21, 28, 29, 22, 15, 23, 30, 31,
  32, 33, 40, 48, 41, 34, 35, 42, 49, 56, 57, 50, 43, 36, 37, 44, 51, 58, 59, 52, 45, 38, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63 };
static const u8 SCAN_FIELDS[64] = {
  0, 8, 1, 9, 16, 24, 17, 25, 2, 10, 3, 11, 18, 26, 19, 27, 32, 40, 33, 34, 41, 48, 56, 49, 42, 35, 43, 50, 57, 58, 51, 59,
  4, 12, 5, 6, 13, 20, 28, 21, 14, 7, 15, 22, 29, 36, 44, 37, 30, 23, 31, 38, 45, 52, 60, 53, 46, 39, 47, 54, 61, 62, 55, 63 };

/* Rice order in bits 7 to 5, exp-Golomb order in bits 4 to 2, the switch between them in bits 1 and 0. */
#define FIRST_DC 0xB8
static const u8 DC[7] = { 0x04, 0x28, 0x28, 0x4D, 0x4D, 0x70, 0x70 };
static const u8 RUN[16] = { 0x06, 0x06, 0x05, 0x05, 0x04, 0x29, 0x29, 0x29, 0x29, 0x28, 0x28, 0x28, 0x28, 0x28, 0x28, 0x4C };
static const u8 LEVEL[10] = { 0x04, 0x0A, 0x05, 0x06, 0x04, 0x28, 0x28, 0x28, 0x28, 0x4C };

static u32 be16(const u8 *p) { return (u32)p[0] << 8 | p[1]; }
static u32 be32(const u8 *p) { return (u32)p[0] << 24 | (u32)p[1] << 16 | (u32)p[2] << 8 | p[3]; }

/* Bits, first one highest. Reading may run past `end` (16 zero bytes follow the frame): `over` tells. */
typedef struct { const u8 *p; u32 pos, end; } Bits;
static u32 peek(const Bits *b) {
  u64 v;
  __builtin_memcpy(&v, b->p + (b->pos >> 3), 8);
  v = __builtin_bswap64(v);
  return (u32)(v << (b->pos & 7) >> 32);
}
static int over(const Bits *b) { return b->pos > b->end; }

/* An adaptive codeword; ~0 where there is none. */
static inline u32 codeword(Bits *b, u32 book) {
  u32 v = peek(b);
  if (!v || over(b)) { b->pos = b->end + 1; return ~0u; }
  u32 q = (u32)__builtin_clz(v), sw = book & 3, rice = book >> 5, exp = book >> 2 & 7;
  if (q > sw) {
    u32 bits = exp + q - sw - 1;
    if (bits > 24) { b->pos = b->end + 1; return ~0u; }
    b->pos += q;
    v = peek(b) >> (31 - bits); /* its leading 1 and `bits` after it */
    b->pos += bits + 1;
    return v - (1u << exp) + ((sw + 1) << rice);
  }
  b->pos += q + 1;
  if (!rice) return q;
  v = peek(b) >> (32 - rice);
  b->pos += rice;
  return (q << rice) + v;
}

/* The coefficients of `blocks` (a power of two) blocks, times their weights; 0 where they do not fit. */
static int coefficients(const u8 *d, u32 size, u32 blocks, const u8 *scan, const float *weight, float *out) {
  __builtin_memset(out, 0, blocks * 64 * sizeof(float));
  if (!size) return 1;
  Bits b = { d, 0, size * 8 };
  u32 code = codeword(&b, FIRST_DC);
  i32 prev = (i32)(code >> 1) ^ -(i32)(code & 1);
  out[0] = (float)prev * weight[0];
  code = 5;
  i32 sign = 0;
  for (u32 i = 1; i < blocks; i++) {
    code = codeword(&b, DC[code < 6 ? code : 6]);
    if (code == ~0u) return 0;
    if (code) sign ^= -(i32)(code & 1); else sign = 0;
    prev += (((i32)code + 1) >> 1 ^ sign) - sign;
    out[i * 64] = (float)prev * weight[0];
  }
  if (over(&b)) return 0;
  u32 log2 = (u32)__builtin_ctz(blocks), mask = blocks - 1, max = 64u << log2, run = 4, level = 2, pos = mask;
  for (;;) {
    u32 left = b.end - b.pos;
    if (!left || (left < 32 && !(peek(&b) >> (32 - left)))) return 1;
    run = codeword(&b, RUN[run < 15 ? run : 15]);
    if (run >= max) return 0;
    pos += run + 1;
    if (pos >= max) return 0;
    level = codeword(&b, LEVEL[level < 9 ? level : 9]) + 1;
    if (!level) return 0;
    u32 minus = peek(&b) >> 31;
    b.pos++;
    if (over(&b)) return 0;
    u32 at = scan[pos >> log2];
    float v = (float)(i32)level * weight[at];
    out[(pos & mask) * 64 + at] = minus ? -v : v;
  }
}

/* cos(n pi / 16) / 2, and 1 / (2 sqrt 2) for the first. */
#define C0 0.35355339059327376f
#define C1 0.49039264020161522f
#define C2 0.46193976625564337f
#define C3 0.41573480615127262f
#define C5 0.27778511650980111f
#define C6 0.19134171618254489f
#define C7 0.09754516100806413f

/* Eight values along the first index, four transforms side by side. */
static inline void idct4(f4 *r) {
  f4 a = (r[0] + r[4]) * C0, b = (r[0] - r[4]) * C0, c = r[2] * C2 + r[6] * C6, d = r[2] * C6 - r[6] * C2;
  f4 e0 = a + c, e1 = b + d, e2 = b - d, e3 = a - c;
  f4 o0 = r[1] * C1 + r[3] * C3 + r[5] * C5 + r[7] * C7;
  f4 o1 = r[1] * C3 - r[3] * C7 - r[5] * C1 - r[7] * C5;
  f4 o2 = r[1] * C5 - r[3] * C1 + r[5] * C7 + r[7] * C3;
  f4 o3 = r[1] * C7 - r[3] * C5 + r[5] * C3 - r[7] * C1;
  r[0] = e0 + o0; r[7] = e0 - o0; r[1] = e1 + o1; r[6] = e1 - o1; r[2] = e2 + o2; r[5] = e2 - o2; r[3] = e3 + o3; r[4] = e3 - o3;
}
static inline void turn(f4 *a, f4 *b, f4 *c, f4 *d) {
  f4 p = __builtin_shufflevector(*a, *b, 0, 4, 1, 5), q = __builtin_shufflevector(*a, *b, 2, 6, 3, 7);
  f4 r = __builtin_shufflevector(*c, *d, 0, 4, 1, 5), s = __builtin_shufflevector(*c, *d, 2, 6, 3, 7);
  *a = __builtin_shufflevector(p, r, 0, 1, 4, 5); *b = __builtin_shufflevector(p, r, 2, 3, 6, 7);
  *c = __builtin_shufflevector(q, s, 0, 1, 4, 5); *d = __builtin_shufflevector(q, s, 2, 3, 6, 7);
}

/* Four times the 10-bit sample, 0 to 4092: rounded once here, to a quarter of a 10-bit step. */
static inline f4 within(f4 v, float hi) { f4 top = { hi, hi, hi, hi }; return __builtin_wasm_min_f32x4(__builtin_wasm_max_f32x4(v, (f4){ 0 }), top); }
static inline void put(f4 left, f4 right, i16 *to) {
  i4 a = __builtin_convertvector(within(left * 4.0f + 2048.5f, 4092.0f), i4), b = __builtin_convertvector(within(right * 4.0f + 2048.5f, 4092.0f), i4);
  s8 v = __builtin_wasm_narrow_s_i16x8_i32x4(a, b);
  __builtin_memcpy(to, &v, 16);
}

/* A block's coefficients (rows of horizontal frequencies) as samples at `to`. */
static void block(const float *c, i16 *to, u32 stride) {
  f4 l[8], h[8];
  for (int v = 0; v < 8; v++) { __builtin_memcpy(&l[v], c + v * 8, 16); __builtin_memcpy(&h[v], c + v * 8 + 4, 16); }
  /* Down the columns, then, turned, along the rows. */
  idct4(l); idct4(h);
  turn(&l[0], &l[1], &l[2], &l[3]); turn(&l[4], &l[5], &l[6], &l[7]); turn(&h[0], &h[1], &h[2], &h[3]); turn(&h[4], &h[5], &h[6], &h[7]);
  f4 top[8] = { l[0], l[1], l[2], l[3], h[0], h[1], h[2], h[3] }, low[8] = { l[4], l[5], l[6], l[7], h[4], h[5], h[6], h[7] };
  idct4(top); idct4(low);
  turn(&top[0], &top[1], &top[2], &top[3]); turn(&top[4], &top[5], &top[6], &top[7]); turn(&low[0], &low[1], &low[2], &low[3]); turn(&low[4], &low[5], &low[6], &low[7]);
  for (int y = 0; y < 4; y++) { put(top[y], top[y + 4], to + y * stride); put(low[y], low[y + 4], to + (y + 4) * stride); }
}

/* Lossless alpha of a slice as 8 bits: differences, and runs of repeats. */
static void alphaPlane(const u8 *d, u32 size, u32 bits, u32 count, u8 *out) {
  Bits b = { d, 0, size * 8 };
  u32 mask = (1u << bits) - 1, val = mask, n = 0, small = bits == 16 ? 7 : 4;
#define EIGHT(v) (u8)(bits == 16 ? ((v) * 255u + 32895u) >> 16 : (v))
  while (n < count) {
    for (;;) {
      if (b.pos >= b.end) goto done;
      u32 v = peek(&b);
      if (v >> 31) { v = v << 1 >> (32 - bits); b.pos += bits + 1; val = (val + v) & mask; }
      else { v = v << 1 >> (32 - small); b.pos += small + 1; u32 m = (v + 2) >> 1; val = (v & 1 ? val - m : val + m) & mask; }
      out[n++] = EIGHT(val);
      if (n >= count || b.pos >= b.end) goto done;
      u32 more = peek(&b) >> 31;
      b.pos++;
      if (!more) break;
    }
    u32 v = peek(&b), k = v >> 28;
    b.pos += 4;
    if (!k) { k = v << 4 >> 21; b.pos += 11; }
    if (k > count - n) k = count - n;
    __builtin_memset(out + n, EIGHT(val), k);
    n += k;
  }
done:
  __builtin_memset(out + n, EIGHT(val), count - n);
}

typedef struct {
  u32 w, h, full, alphaBits, stride, chromaStride;
  const u8 *scan;
  const u8 *lumaMatrix, *chromaMatrix;
  i16 *y, *cb, *cr;
  u8 *a;
} Frame;

/* One slice of `mbs` macroblocks at macroblock (mx, my) of a picture whose rows are every `step`-th from `first`. */
static int slice(const Frame *f, const u8 *d, u32 size, u32 mx, u32 my, u32 mbs, u32 first, u32 step, u32 rows) {
  static float c[32 * 64];
  static i16 px[16 * 128];
  static u8 al[16 * 128];
  if (size < 6) return 0;
  u32 hdr = d[0] >> 3, q = d[1], ys = be16(d + 2), us = be16(d + 4);
  if (hdr < 6 || hdr + ys + us > size) return 0;
  u32 rest = size - hdr - ys - us, vs = rest;
  if (hdr > 7) { vs = be16(d + 6); if (vs > rest) return 0; }
  u32 as = rest - vs;
  if (q < 1) q = 1; else if (q > 224) q = 224;
  q = q > 128 ? (q - 96) << 2 : q;
  const u8 *part = d + hdr;
  for (int p = 0; p < 3; p++) {
    u32 bytes = p == 0 ? ys : p == 1 ? us : vs, wide = p == 0 || f->full, blocks = mbs * (wide ? 4 : 2);
    const u8 *m = p ? f->chromaMatrix : f->lumaMatrix;
    float weight[64];
    /* The coefficients are four times the orthonormal transform's. */
    for (int i = 0; i < 64; i++) weight[i] = (float)(m[i] * q) * 0.25f;
    if (!coefficients(part, bytes, blocks, f->scan, weight, c)) return 0;
    part += bytes;
    u32 width = mbs * (wide ? 16 : 8);
    for (u32 b = 0; b < blocks; b++) {
      u32 x, y;
      if (p == 0) { x = (b >> 2) * 16 + (b & 1) * 8; y = (b >> 1 & 1) * 8; }
      else if (wide) { x = (b >> 2) * 16 + (b >> 1 & 1) * 8; y = (b & 1) * 8; }
      else { x = (b >> 1) * 8; y = (b & 1) * 8; }
      block(c + b * 64, px + y * width + x, width);
    }
    i16 *plane = p == 0 ? f->y : p == 1 ? f->cb : f->cr;
    u32 stride = p == 0 ? f->stride : f->chromaStride, x0 = mx * (wide ? 16 : 8), n = x0 >= stride ? 0 : width < stride - x0 ? width : stride - x0;
    for (u32 r = 0; r < 16 && my * 16 + r < rows; r++) __builtin_memcpy(plane + (first + (my * 16 + r) * step) * stride + x0, px + r * width, n * 2);
  }
  if (f->alphaBits) {
    u32 width = mbs * 16, x0 = mx * 16, n = width < f->w - x0 ? width : f->w - x0;
    if (as) alphaPlane(part, as, f->alphaBits, width * 16, al); else __builtin_memset(al, 255, width * 16);
    for (u32 r = 0; r < 16 && my * 16 + r < rows; r++) __builtin_memcpy(f->a + (first + (my * 16 + r) * step) * f->w + x0, al + r * width, n);
  }
  return 1;
}

/* One picture (a frame, or a field); the bytes it took, or a negative reason. `bad` counts slices left out. */
static i32 picture(const Frame *f, const u8 *p, u32 size, u32 first, u32 step, u32 *bad, u32 *slices) {
  if (size < 8) return BAD_HEADER;
  u32 hdr = p[0] >> 3, own = be32(p + 1), log2 = p[7] >> 4;
  if (hdr < 8 || log2 > 3 || own > size) return BAD_HEADER;
  u32 rows = f->h > first ? (f->h + step - 1 - first) / step : 0, across = (f->w + 15) / 16, down = (rows + 15) / 16;
  u32 perRow = (across >> log2) + (u32)__builtin_popcount(across & ((1u << log2) - 1)), count = perRow * down;
  if (hdr + count * 2 > size) return BAD_HEADER;
  const u8 *index = p + hdr;
  u32 at = hdr + count * 2, i = 0;
  for (u32 y = 0; y < down; y++) {
    u32 mbs = 1u << log2;
    for (u32 x = 0; x < across; x += mbs, i++) {
      while (across - x < mbs) mbs >>= 1;
      u32 n = be16(index + i * 2);
      if (at + n > size) { *bad += count - i; *slices += count; return (i32)own; }
      if (!slice(f, p + at, n, x, y, mbs, first, step, rows)) ++*bad;
      at += n;
    }
  }
  *slices += count;
  return (i32)own;
}

static inline f4 four(const i16 *p) { s4 v; __builtin_memcpy(&v, p, 8); return __builtin_convertvector(v, f4); }

/* The planes as RGBA. `kr`, `kb`: the matrix's weights of red and blue. */
static void colors(const Frame *f, u8 *out, float kr, float kb) {
  /* Samples are four times 10-bit: luma 256 to 3760, chroma 2048 more or less 1792. */
  const float ky = 255.0f / 3504.0f, cr = 2 * (1 - kr) * 255 / 3584.0f, cb = 2 * (1 - kb) * 255 / 3584.0f, kg = 1 - kr - kb, gr = -cr * kr / kg, gb = -cb * kb / kg;
  static i16 wide[2][8192 + 8], light[8192 + 8];
  for (u32 y = 0; y < f->h; y++) {
    const i16 *Y = f->y + y * f->stride, *U = f->cb + y * f->chromaStride, *V = f->cr + y * f->chromaStride;
    const u8 *A = f->a ? f->a + y * f->w : 0;
    u8 *o = out + y * f->w * 4;
    __builtin_memcpy(light, Y, f->w * 2);
    for (int p = 0; p < 2; p++) {
      const i16 *c = p ? V : U;
      if (f->full) { __builtin_memcpy(wide[p], c, f->w * 2); continue; }
      /* A half-width sample lies on the even one of its two pixels; the odd one is between it and the next. */
      u32 last = f->chromaStride - 1;
      for (u32 k = 0; k < last; k++) { wide[p][k * 2] = c[k]; wide[p][k * 2 + 1] = (i16)((c[k] + c[k + 1] + 1) >> 1); }
      wide[p][last * 2] = wide[p][last * 2 + 1] = c[last];
    }
    for (u32 x = 0; x < f->w; x += 4) {
      f4 yy = (four(light + x) - 256.0f) * ky + 0.5f, uu = four(wide[0] + x) - 2048.0f, vv = four(wide[1] + x) - 2048.0f;
      i4 r = __builtin_convertvector(within(yy + vv * cr, 255.0f), i4), g = __builtin_convertvector(within(yy + uu * gb + vv * gr, 255.0f), i4), b = __builtin_convertvector(within(yy + uu * cb, 255.0f), i4);
      i4 a = { 255, 255, 255, 255 };
      u32 n = f->w - x < 4 ? f->w - x : 4;
      if (A) for (u32 i = 0; i < n; i++) a[i] = A[x + i];
      i4 v = r | g << 8 | b << 16 | a << 24;
      __builtin_memcpy(o + x * 4, &v, n * 4);
    }
  }
}

/* Room for a frame of `size` bytes; where to put it, or 0. */
u32 EXPORT(room)(u32 size) {
  inAt = ((u32)&__heap_base + 15) & ~15u;
  if (size > 0x20000000u || !grow(inAt + size + 32)) return 0;
  heapEnd = (inAt + size + 32 + 15) & ~15u;
  return inAt;
}

/* Decodes the frame put at `room`; `matrix` is the H.273 number the file gives, for frames that give none. */
i32 EXPORT(decode)(u32 size, u32 matrix) {
  const u8 *in = (const u8 *)inAt;
  __builtin_memset((u8 *)in + size, 0, 32);
  if (size < 28 || be32(in + 4) != 0x69637066u) return NOT_PRORES;
  const u8 *d = in + 8;
  u32 left = size - 8, hdr = be16(d);
  if (be16(d + 2) > 1) return NEWER;
  Frame f = { .w = be16(d + 8), .h = be16(d + 10), .full = (d[12] & 0xc0) == 0xc0 };
  u32 interlace = d[12] >> 2 & 3, alphaInfo = d[17] & 15, q = d[19], pixels = f.w * f.h;
  if (!f.w || !f.h || hdr < 20 || hdr > left || interlace == 3) return BAD_HEADER;
  if (f.w > 8192 || (u64)f.w * f.h > MAX_PIXELS) return TOO_LARGE;
  static u8 four[64];
  __builtin_memset(four, 4, 64);
  f.lumaMatrix = f.chromaMatrix = four;
  u32 at = 20;
  if (q & 2) { if (at + 64 > hdr) return BAD_HEADER; f.lumaMatrix = f.chromaMatrix = d + at; at += 64; }
  if (q & 1) { if (at + 64 > hdr) return BAD_HEADER; f.chromaMatrix = d + at; }
  f.alphaBits = alphaInfo == 1 ? 8 : alphaInfo == 2 ? 16 : 0;
  f.scan = interlace ? SCAN_FIELDS : SCAN;
  f.stride = f.w;
  f.chromaStride = f.full ? f.w : (f.w + 1) / 2;
  u32 chroma = f.chromaStride * f.h;
  u64 need = (u64)heapEnd + (u64)pixels * 2 + (u64)chroma * 4 + (f.alphaBits ? pixels : 0) + (u64)pixels * 4 + 64;
  if (need > 0x7fffffffu || !grow((u32)need)) return NO_MEMORY;
  f.y = (i16 *)heapEnd; f.cb = f.y + pixels; f.cr = f.cb + chroma;
  u32 end = (u32)(f.cr + chroma);
  if (f.alphaBits) { f.a = (u8 *)end; __builtin_memset(f.a, 0, pixels); end += pixels; }
  outAt = (end + 15) & ~15u;
  /* What no slice fills is grey, and transparent where there is alpha. */
  for (u32 i = 0; i < pixels + chroma * 2; i++) f.y[i] = 2048;
  u32 bad = 0, slices = 0, fields = interlace ? 2 : 1;
  const u8 *p = d + hdr;
  left -= hdr;
  for (u32 k = 0; k < fields; k++) {
    u32 first = interlace == 1 ? k : interlace == 2 ? 1 - k : 0;
    i32 took = picture(&f, p, left, first, fields, &bad, &slices);
    if (took < 0) { if (!k) return took; bad++; break; }
    if ((u32)took > left) took = (i32)left;
    p += took; left -= (u32)took;
  }
  if (slices && bad >= slices) return BAD_HEADER;
  u32 own = d[16], m = own == 1 || own == 5 || own == 6 || own == 9 || own == 10 ? own : matrix;
  if (m == 0 || m == 2) m = f.h >= 720 ? 1 : 6;
  if (m == 9 || m == 10) colors(&f, (u8 *)outAt, 0.2627f, 0.0593f);
  else if (m == 5 || m == 6) colors(&f, (u8 *)outAt, 0.299f, 0.114f);
  else colors(&f, (u8 *)outAt, 0.2126f, 0.0722f);
  outWidth = f.w; outHeight = f.h; outAlpha = f.alphaBits != 0;
  return (i32)bad;
}
u32 EXPORT(pixels)(void) { return outAt; }
u32 EXPORT(width)(void) { return outWidth; }
u32 EXPORT(height)(void) { return outHeight; }
u32 EXPORT(hasAlpha)(void) { return outAlpha; }
