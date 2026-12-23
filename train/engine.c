// Moteur de calcul : découpe d'image et convolutions, en WebAssembly SIMD. Compilé par train/export.py.
#include <wasm_simd128.h>
extern unsigned char __heap_base;

__attribute__((export_name("heap"))) int heap(void) { return ((int)&__heap_base + 255) & ~255; }

static inline int cl(int v, int m) { return v < 0 ? 0 : v > m ? m : v; }

// Découpe le rectangle (x0, y0, cote pas `sx`, `sy` par pixel de sortie) de deux images RGBA ; sortie HWC, `ch` = 3 ou 4 (4e : différence avec l'image d'avant).
__attribute__((export_name("crop"))) void crop(const unsigned char *a, const unsigned char *b, int W, int H, float x0, float y0, float sx, float sy, float *o, int w, int h, int ch) {
  int nx = cl((int)(sx + .999f), 6), ny = cl((int)(sy + .999f), 6); if (nx < 1) nx = 1; if (ny < 1) ny = 1;
  int lin = sx < 1.6f; float k = 1.f / (nx * ny);
  int st = ch == 3 ? 4 : ch; // les vignettes gardent une place pour le relief
  for (int y = 0; y < h; y++) for (int x = 0; x < w; x++, o += st) {
    float s[4] = {0, 0, 0, 0}, p = 0;
    for (int j = 0; j < ny; j++) for (int i = 0; i < nx; i++) {
      float fx = x0 + (x + (i + .5f) / nx) * sx - .5f, fy = y0 + (y + (j + .5f) / ny) * sy - .5f;
      if (fx < 0) fx = 0; if (fy < 0) fy = 0;
      if (lin) {
        int X = cl((int)fx, W - 1), Y = cl((int)fy, H - 1), X1 = cl(X + 1, W - 1), Y1 = cl(Y + 1, H - 1); float u = fx - (int)fx, v = fy - (int)fy;
        const unsigned char *q[4] = {a + 4 * (Y * W + X), a + 4 * (Y * W + X1), a + 4 * (Y1 * W + X), a + 4 * (Y1 * W + X1)}; float g[4] = {(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v};
        for (int e = 0; e < 4; e++) { for (int c = 0; c < 3; c++) s[c] += g[e] * q[e][c]; if (ch == 4) { const unsigned char *r = b + (q[e] - a); p += g[e] * (r[0] + r[1] + r[2]); } }
      } else {
        const unsigned char *q = a + 4 * (cl((int)(fy + .5f), H - 1) * W + cl((int)(fx + .5f), W - 1)); s[0] += q[0]; s[1] += q[1]; s[2] += q[2];
        if (ch == 4) { const unsigned char *r = b + (q - a); p += r[0] + r[1] + r[2]; }
      }
    }
    for (int c = 0; c < 3; c++) o[c] = s[c] * k / 127.5f - 1;
    if (ch == 4) { float d = ((s[0] + s[1] + s[2]) - p) * k / 6 + 128; o[3] = (d < 0 ? 0 : d > 255 ? 255 : d) / 127.5f - 1; }
  }
}

// Ajoute à une vignette n x n (4 canaux par pixel, 3 remplis) le canal « relief » : contraste local, fenêtre 9 x 9, bords répétés.
__attribute__((export_name("relief"))) void relief(float *o, int n) {
  static float g[64 * 64], m[64 * 64], q[64 * 64];
  for (int i = 0; i < n * n; i++) g[i] = (o[i * 4] + o[i * 4 + 1] + o[i * 4 + 2]) / 3;
  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) { float s = 0, t = 0; for (int d = -4; d < 5; d++) { float v = g[y * n + cl(x + d, n - 1)]; s += v; t += v * v; } m[y * n + x] = s; q[y * n + x] = t; }
  for (int y = 0; y < n; y++) for (int x = 0; x < n; x++) {
    float s = 0, t = 0; for (int d = -4; d < 5; d++) { int k = cl(y + d, n - 1) * n + x; s += m[k]; t += q[k]; }
    s /= 81; t = t / 81 - s * s; float v = (g[y * n + x] - s) / (__builtin_sqrtf(t > 0 ? t : 0) + .03f); o[(y * n + x) * 4 + 3] = (v < -3 ? -3 : v > 3 ? 3 : v) / 1.5f;
  }
}

// Convolution k x k. Poids rangés par blocs de 8 sorties : [bloc][ky][kx][entrée][8]. `co` multiple de 8.
__attribute__((export_name("conv"))) void conv(const float *in, int h, int w, int ci, float *out, int co, int k, int st, int dil, int pad, const float *wt, const float *bias, int relu) {
  int oh = (h + 2 * pad - dil * (k - 1) - 1) / st + 1, ow = (w + 2 * pad - dil * (k - 1) - 1) / st + 1; const v128_t zero = wasm_f32x4_splat(0);
  for (int y = 0; y < oh; y++) for (int x = 0; x < ow; x++) for (int b = 0; b < co; b += 8) {
    const float *q = wt + b * k * k * ci; v128_t s0 = wasm_v128_load(bias + b), s1 = wasm_v128_load(bias + b + 4);
    for (int j = 0; j < k; j++) { int yy = y * st - pad + j * dil; if (yy < 0 || yy >= h) { q += k * ci * 8; continue; }
      for (int i = 0; i < k; i++) { int xx = x * st - pad + i * dil; if (xx < 0 || xx >= w) { q += ci * 8; continue; }
        const float *p = in + (yy * w + xx) * ci;
        for (int c = 0; c < ci; c++, q += 8) { v128_t v = wasm_v128_load32_splat(p + c); s0 = wasm_f32x4_add(s0, wasm_f32x4_mul(v, wasm_v128_load(q))); s1 = wasm_f32x4_add(s1, wasm_f32x4_mul(v, wasm_v128_load(q + 4))); } } }
    if (relu) { s0 = wasm_f32x4_max(s0, zero); s1 = wasm_f32x4_max(s1, zero); }
    float *o = out + (y * ow + x) * co + b; wasm_v128_store(o, s0); wasm_v128_store(o + 4, s1);
  }
}
