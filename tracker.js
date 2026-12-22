// Suivi du bout du stylo, plus fin que le pixel, sans bibliothèque.
// Une image = { d: Float32Array de luminance, w, h }.

export function toGray(rgba, w, h) {
  const d = new Float32Array(w * h);
  for (let i = 0, k = 0; i < d.length; i++, k += 4) d[i] = .3 * rgba[k] + .59 * rgba[k + 1] + .11 * rgba[k + 2];
  return { d, w, h };
}
function half(g) {
  const w = g.w >> 1, h = g.h >> 1, d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = 2 * y * g.w + 2 * x; d[y * w + x] = (g.d[i] + g.d[i + 1] + g.d[i + g.w] + g.d[i + g.w + 1]) / 4; }
  return { d, w, h };
}
/** Découpe un motif centré en (x, y), même entre deux pixels, puis le normalise. */
function cut(g, x, y, r) {
  const n = 2 * r + 1, t = new Float32Array(n * n), x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0; let m = 0;
  const at = (X, Y) => g.d[Math.max(0, Math.min(g.h - 1, Y)) * g.w + Math.max(0, Math.min(g.w - 1, X))];
  for (let j = -r, k = 0; j <= r; j++) for (let i = -r; i <= r; i++, k++) {
    const X = x0 + i, Y = y0 + j;
    t[k] = (at(X, Y) * (1 - fx) + at(X + 1, Y) * fx) * (1 - fy) + (at(X, Y + 1) * (1 - fx) + at(X + 1, Y + 1) * fx) * fy; m += t[k];
  }
  m /= t.length; let s = 0; for (let k = 0; k < t.length; k++) { t[k] -= m; s += t[k] * t[k]; }
  s = Math.sqrt(s) || 1; for (let k = 0; k < t.length; k++) t[k] /= s;
  return { t, r, energy: s / Math.sqrt(t.length) };
}
/** Ressemblance (-1 à 1) entre un motif et l'image autour d'un pixel entier. */
function match(g, p, x, y, floor = 1.5) {
  const { t, r } = p; let sum = 0, sq = 0, dot = 0, st = 0, stt = 0, n = 0;
  for (let j = -r, k = 0; j <= r; j++) {
    const Y = y + j; if (Y < 0 || Y >= g.h) { k += 2 * r + 1; continue; }
    for (let i = -r; i <= r; i++, k++) { const X = x + i; if (X < 0 || X >= g.w) continue; const v = g.d[Y * g.w + X], q = t[k]; sum += v; sq += v * v; dot += v * q; st += q; stt += q * q; n++; }
  }
  if (n < t.length * .6) return -1;
  const e = sq - sum * sum / n, f = stt - st * st / n;
  if (e < n * floor * floor || f < 1e-6) return -1; // zone unie : rien à reconnaître
  return (dot - sum * st / n) / Math.sqrt(e * f);
}
/** Le doigt tombe rarement pile dessus : on recentre sur le relief le plus marqué autour. */
export function snap(g, x, y, r) {
  let best = 0, bx = x, by = y; const m = Math.max(4, r * .35 | 0);
  for (let v = -r; v <= r; v += 2) for (let u = -r; u <= r; u += 2) {
    const X = Math.round(x + u), Y = Math.round(y + v); if (X < m + 1 || Y < m + 1 || X >= g.w - m - 1 || Y >= g.h - m - 1) continue;
    let a = 0, b = 0, c = 0;
    for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) { const k = (Y + j) * g.w + X + i, dx = g.d[k + 1] - g.d[k - 1], dy = g.d[k + g.w] - g.d[k - g.w]; a += dx * dx; b += dy * dy; c += dx * dy; }
    const l = (a + b) / 2 - Math.sqrt((a - b) ** 2 / 4 + c * c), s = l * Math.exp(-(u * u + v * v) / (r * r)); // coin net, proche du doigt
    if (s > best) { best = s; bx = X; by = Y; }
  }
  return { x: bx, y: by, strength: Math.sqrt(best) / (2 * m + 1) };
}
function search(g, p, cx, cy, R, step) {
  let best = -2, bx = cx, by = cy;
  for (let y = cy - R; y <= cy + R; y += step) for (let x = cx - R; x <= cx + R; x += step) {
    if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue;
    const s = match(g, p, x, y, p.floor); if (s > best) { best = s; bx = x; by = y; }
  }
  return { s: best, x: bx, y: by };
}
function subpixel(g, p, m) {
  const q = (a, b, c) => { const d = a - 2 * b + c; return d < -1e-6 ? Math.max(-.5, Math.min(.5, (a - c) / (2 * d))) : 0; };
  return { s: m.s, x: m.x + q(match(g, p, m.x - 1, m.y), m.s, match(g, p, m.x + 1, m.y)), y: m.y + q(match(g, p, m.x, m.y - 1), m.s, match(g, p, m.x, m.y + 1)) };
}

export class PenTracker {
  /** r : demi-côté du motif suivi, en pixels de l'image. */
  constructor(g, x, y, r = 22) {
    this.r = r; this.x = x; this.y = y; this.vx = this.vy = 0; this.lost = 0; this.ok = true; this.score = 1; this.views = []; this.learn(g, x, y);
  }
  learn(g, x, y) {
    const v = { fine: cut(g, x, y, this.r), coarse: cut(half(g), x / 2 - .25, y / 2 - .25, this.r >> 1) };
    this.contrast ??= v.fine.energy;
    if (v.fine.energy < this.contrast * .6) return;
    v.fine.floor = v.coarse.floor = this.contrast * .3; this.views.push(v);
    if (this.views.length > 7) this.views.splice(1, 1); // la première vue, donnée par la personne, reste toujours
  }
  update(g) {
    const h = half(g), R = Math.min(90, (this.lost ? 30 + this.lost * 8 : 14 + Math.hypot(this.vx, this.vy) * .7)) | 0;
    const px = Math.round((this.x + this.vx * .8) / 2), py = Math.round((this.y + this.vy * .8) / 2); let best = null;
    for (const v of this.views) {
      let c = search(h, v.coarse, px, py, R, 2); c = search(h, v.coarse, c.x, c.y, 2, 1);
      if (!best || c.s > best.c.s) best = { c, v };
    }
    let m = null; // affinage en pleine résolution avec les vues les plus proches
    for (const v of this.views) { const f = search(g, v.fine, best.c.x * 2, best.c.y * 2, 3, 1); if (!m || f.s > m.s + (v === this.views[0] ? -.02 : .01)) m = { ...f, v }; }
    const f = subpixel(g, m.v.fine, m); this.score = f.s;
    this.ok = f.s > (this.lost ? .72 : .5);
    if (!this.ok) { this.lost++; this.vx *= .6; this.vy *= .6; return false; }
    this.vx = this.lost ? 0 : f.x - this.x; this.vy = this.lost ? 0 : f.y - this.y; this.x = f.x; this.y = f.y;
    // nouvelle vue seulement si l'aspect change et que l'image est nette
    if (!this.lost && f.s < .86 && f.s > .62 && Math.hypot(this.vx, this.vy) < 5) this.learn(g, f.x, f.y);
    this.lost = 0; return true;
  }
}
