// Du mouvement du capuchon aux lettres : redressement, découpage aux pauses, lecture par réseau de neurones.
import { NAMES, LAYERS, WEIGHTS } from './model.js';

/** Transformation projective qui envoie 4 points de l'image sur les 4 coins du rectangle w × h. */
export function homography(q, w, h) {
  const to = [[0, 0], [w, 0], [w, h], [0, h]], M = [];
  q.forEach(([x, y], i) => { const [u, v] = to[i]; M.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]); });
  for (let c = 0; c < 8; c++) {
    let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]]; if (Math.abs(M[c][c]) < 1e-12) return null;
    for (let r = 0; r < 8; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k < 9; k++) M[r][k] -= f * M[c][k]; }
  }
  const a = M.map((r, i) => r[8] / r[i]);
  return (x, y) => { const d = a[6] * x + a[7] * y + 1; return [(a[0] * x + a[1] * y + a[2]) / d, (a[3] * x + a[4] * y + a[5]) / d]; };
}
/** Les 4 coins relevés forment-ils un quadrilatère convexe assez grand ? min = plus petit écart admis, en pixels. */
export function goodCorners(q, min) {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [a, b, c] = [q[i], q[(i + 1) % 4], q[(i + 2) % 4]], z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]), l = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.hypot(c[0] - b[0], c[1] - b[1]);
    if (l < min || Math.abs(z) < l * m * .17 || (sign && Math.sign(z) !== sign)) return false; sign = Math.sign(z);
  }
  return true;
}

const N = 72, half = (u) => { const s = u & 0x8000 ? -1 : 1, e = (u >> 10) & 31, m = u & 1023; return e ? s * (1 + m / 1024) * 2 ** (e - 15) : s * m * 2 ** -24; };
const raw = Uint8Array.from(atob(WEIGHTS), (c) => c.charCodeAt(0)), W = Float32Array.from(new Uint16Array(raw.buffer), half);

/** Même calcul que features() dans train/synth.py. pts : [[t, x, y], ...] */
function features(pts) {
  const n = pts.length, d = new Float64Array(n); for (let i = 1; i < n; i++) d[i] = d[i - 1] + Math.hypot(pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
  const L = Math.max(d[n - 1], 1e-6), x = [], y = [], t = [];
  for (let k = 0, i = 0; k < N; k++) { const s = L * k / (N - 1); while (i < n - 2 && d[i + 1] < s) i++; const f = Math.min(1, Math.max(0, (s - d[i]) / Math.max(d[i + 1] - d[i], 1e-9))), g = (c) => pts[i][c] + (pts[i + 1][c] - pts[i][c]) * f; t.push(g(0)); x.push(g(1)); y.push(g(2)); }
  const x0 = Math.min(...x), x1 = Math.max(...x), y0 = Math.min(...y), y1 = Math.max(...y), e = Math.max(x1 - x0, y1 - y0, 1e-6), F = new Float32Array(6 * N);
  const grad = (a, k) => k === 0 ? a[1] - a[0] : k === N - 1 ? a[k] - a[k - 1] : (a[k + 1] - a[k - 1]) / 2;
  for (let k = 0; k < N; k++) {
    const u = grad(x, k), v = grad(y, k), l = Math.max(Math.hypot(u, v), 1e-6), s = Math.log((L / N) / Math.max(grad(t, k), 1e-3) / e + .05);
    F[k] = (x[k] - (x0 + x1) / 2) / e * 2; F[N + k] = (y[k] - (y0 + y1) / 2) / e * 2; F[2 * N + k] = u / l; F[3 * N + k] = v / l; F[4 * N + k] = Math.max(-3, Math.min(3, s)) / 2; F[5 * N + k] = -1 + 2 * k / (N - 1);
  }
  return { F, x, y, size: e };
}
function conv(l, x, n) {
  const out = new Float32Array(l.o * n), p = (l.k >> 1) * l.d, b = l.at + l.o * l.i * l.k;
  for (let o = 0; o < l.o; o++) for (let t = 0; t < n; t++) {
    let s = W[b + o];
    for (let k = 0; k < l.k; k++) { const u = t - p + k * l.d; if (u < 0 || u >= n) continue; for (let i = 0, w = l.at + o * l.i * l.k + k; i < l.i; i++, w += l.k) s += W[w] * x[i * n + u]; }
    out[o * n + t] = s;
  }
  return out;
}
/** Lit un tracé. ranks : [{name, p}] ('' = simple déplacement) ; pen : probabilité que le stylo soit posé. */
export function readLetter(pts) {
  const { F, x, y, size } = features(pts); let h = F;
  for (const l of LAYERS.slice(0, -2)) { h = conv(l, h, N); for (let i = 0; i < h.length; i++) if (h[i] < 0) h[i] = 0; }
  const [pl, cl] = LAYERS.slice(-2), pen = Array.from(conv(pl, h, N), (v) => 1 / (1 + Math.exp(-v))), c = h.length / N, g = new Float32Array(c * 6);
  for (let i = 0; i < c; i++) for (let k = 0; k < N; k++) g[i * 6 + (k * 6 / N | 0)] += h[i * N + k] / (N / 6);
  const v = Array.from(conv(cl, g, 1)), m = Math.max(...v), e = v.map((a) => Math.exp(a - m)), s = e.reduce((a, b) => a + b);
  return { ranks: e.map((p, i) => ({ name: NAMES[i], p: p / s })).sort((a, b) => b.p - a.p), pen, x, y, size };
}

/** Découpe le mouvement aux pauses. Coordonnées de page : hauteur du cadre = 1. */
export class Writer {
  constructor(pause = .55) { this.pause = pause; this.clear(); }
  clear() { this.pts = []; this.letters = []; this.still = true; }
  /** Ajoute un point ; renvoie la lettre qui vient de se terminer, s'il y en a une. */
  push(t, x, y) {
    const P = this.pts; P.push([t, x, y]);
    let i = P.length - 1; while (i > 0 && P[i][0] > t - this.pause) i--;
    if (t - P[0][0] < this.pause) return null;
    let x0 = 9e9, x1 = -9e9, y0 = 9e9, y1 = -9e9; for (let k = i; k < P.length; k++) { x0 = Math.min(x0, P[k][1]); x1 = Math.max(x1, P[k][1]); y0 = Math.min(y0, P[k][2]); y1 = Math.max(y1, P[k][2]); }
    if (Math.max(x1 - x0, y1 - y0) > .045) { this.still = false; return null; }
    const done = this.still ? null : this.finish(P.slice(0, i + 1)); this.still = true; this.pts = P.slice(-1); return done;
  }
  finish(p) {
    let a = 0; while (a < p.length - 2 && Math.hypot(p[a + 1][1] - p[0][1], p[a + 1][2] - p[0][2]) < .03) a++; // retire l'attente du début
    p = p.slice(a); let len = 0; for (let i = 1; i < p.length; i++) len += Math.hypot(p[i][1] - p[i - 1][1], p[i][2] - p[i - 1][2]);
    if (p.length < 5 || len < .12) return null;
    const r = readLetter(p); if (r.size < .09) return null;
    r.move = r.ranks[0].name === ''; r.ranks = r.ranks.filter((v) => v.name); r.pick = 0; this.letters.push(r); return r;
  }
}
