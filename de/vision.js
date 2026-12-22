// Exécute les deux petits réseaux (trouver le dé, lire sa face) en JavaScript pur.
function half(u) { const s = u & 0x8000 ? -1 : 1, e = (u >> 10) & 31, m = u & 1023; return e === 0 ? s * m * 2 ** -24 : s * (1 + m / 1024) * 2 ** (e - 15); }

export function loadNets(buffer) {
  const n = new DataView(buffer).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n)));
  const w = Float32Array.from(new Uint16Array(buffer, 4 + n), half);
  for (const net of Object.values(head)) for (const l of net) { const size = l.i * l.o * l.k * l.k; l.w = w.subarray(l.at, l.at + size); l.b = w.subarray(l.at + size, l.at + size + l.o); }
  return head;
}
/** x : canaux séparés [c][h][w]. */
export function run(net, x, h, w) {
  for (const l of net) {
    const p = l.k >> 1, W = w + 2 * p, H = h + 2 * p; let src = x;
    if (p) { src = new Float32Array(l.i * W * H); for (let c = 0; c < l.i; c++) for (let y = 0; y < h; y++) src.set(x.subarray((c * h + y) * w, (c * h + y + 1) * w), (c * H + y + p) * W + p); }
    const ow = Math.floor((W - l.k) / l.s) + 1, oh = Math.floor((H - l.k) / l.s) + 1, out = new Float32Array(l.o * ow * oh), s = l.s;
    for (let o = 0; o < l.o; o++) {
      const at = o * oh * ow; out.fill(l.b[o], at, at + ow * oh);
      for (let i = 0; i < l.i; i++) {
        const q = (o * l.i + i) * l.k * l.k, base = i * W * H, k = l.w;
        if (l.k === 1) { const a = k[q]; for (let j = 0; j < ow * oh; j++) out[at + j] += a * src[base + j]; continue; }
        const a = k[q], b = k[q + 1], c = k[q + 2], d = k[q + 3], e = k[q + 4], f = k[q + 5], g = k[q + 6], m = k[q + 7], n = k[q + 8];
        for (let y = 0; y < oh; y++) {
          let r = base + y * s * W, r1 = r + W, r2 = r1 + W, z = at + y * ow;
          for (let u = 0; u < ow; u++, r += s, r1 += s, r2 += s) out[z++] += a * src[r] + b * src[r + 1] + c * src[r + 2] + d * src[r1] + e * src[r1 + 1] + f * src[r1 + 2] + g * src[r2] + m * src[r2 + 1] + n * src[r2 + 2];
        }
      }
      if (l.relu) for (let j = at; j < at + ow * oh; j++) if (out[j] < 0) out[j] = 0;
    }
    x = out; h = oh; w = ow;
  }
  return { x, h, w };
}
export function toPlanes(rgba, n) { const x = new Float32Array(n * 3); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) x[c * n + i] = rgba[i * 4 + c] / 255 - .5; return x; }

/** Dés possibles dans une image RGBA : [{x, y, size, score}] en pixels, du plus sûr au moins sûr. */
export function findDice(nets, rgba, w, h, min = .35, max = 3) {
  const r = run(nets.find, toPlanes(rgba, w * h), h, w), n = r.w * r.h, found = [];
  const s = (j) => 1 / (1 + Math.exp(-r.x[j]));
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    const j = y * r.w + x, v = s(j); if (v < min) continue;
    let top = true, sx = 0, sy = 0, sw = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= r.w || Y >= r.h) continue; const q = s(Y * r.w + X); if (q > v) top = false; sx += X * q; sy += Y * q; sw += q; }
    if (top) found.push({ x: sx / sw * 8 + 3.5, y: sy / sw * 8 + 3.5, size: 20 * Math.exp(r.x[n + j]), score: v });
  }
  return found.sort((a, b) => b.score - a.score).slice(0, max);
}
/** Lit la face sur une vignette RGBA 48×48. p[0] = « pas un dé ». */
export function readFace(nets, rgba) {
  const r = run(nets.read, toPlanes(rgba, 48 * 48), 48, 48), n = r.w * r.h, v = Array.from({ length: 7 }, (_, c) => { let a = 0; for (let j = 0; j < n; j++) a += r.x[c * n + j]; return a / n; });
  const m = Math.max(...v), e = v.map((a) => Math.exp(a - m)), t = e.reduce((a, b) => a + b); return e.map((a) => a / t);
}
