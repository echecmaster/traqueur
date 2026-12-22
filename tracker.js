// Suivi du bout du stylo, plus fin que le pixel, sans bibliothèque.
// Forme ET couleur doivent correspondre au stylo choisi au départ : on n'apprend jamais un nouvel objet en route.
// Une image = { d: luminance, c: RGBA d'origine, w, h }.

export function toGray(rgba, w, h) {
  const d = new Float32Array(w * h);
  for (let i = 0, k = 0; i < d.length; i++, k += 4) d[i] = .3 * rgba[k] + .59 * rgba[k + 1] + .11 * rgba[k + 2];
  return { d, c: rgba, w, h };
}
function half(g) {
  const w = g.w >> 1, h = g.h >> 1, d = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = 2 * y * g.w + 2 * x; d[y * w + x] = (g.d[i] + g.d[i + 1] + g.d[i + g.w] + g.d[i + g.w + 1]) / 4; }
  return { d, w, h };
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/** Motif centré en (x, y), tourné de `a` radians et agrandi de `z`. Le centre pèse plus que les bords, où passe le décor. */
function cut(g, x, y, r, a = 0, z = 1) {
  const n = 2 * r + 1, t = new Float32Array(n * n), w = new Float32Array(n * n), c = Math.cos(a) / z, s = Math.sin(a) / z;
  let W = 0, m = 0;
  for (let j = -r, k = 0; j <= r; j++) for (let i = -r; i <= r; i++, k++) {
    const X = clamp(x + c * i + s * j, 0, g.w - 1.001), Y = clamp(y - s * i + c * j, 0, g.h - 1.001), x0 = X | 0, y0 = Y | 0, u = X - x0, v = Y - y0, q = y0 * g.w + x0;
    t[k] = (g.d[q] * (1 - u) + g.d[q + 1] * u) * (1 - v) + (g.d[q + g.w] * (1 - u) + g.d[q + g.w + 1] * u) * v;
    w[k] = Math.exp(-(i * i + j * j) / (r * r * .9)); W += w[k]; m += w[k] * t[k];
  }
  m /= W; let e = 0; for (let k = 0; k < t.length; k++) { w[k] /= W; t[k] -= m; e += w[k] * t[k] * t[k]; }
  return { t, w, r, energy: Math.sqrt(e), floor: Math.max(1.5, Math.sqrt(e) * .3) };
}
/** Ressemblance pondérée (-1 à 1) entre un motif et l'image autour d'un pixel entier. */
function match(g, p, x, y) {
  const { t, w, r } = p; let W = 0, a = 0, aa = 0, b = 0, bb = 0, ab = 0;
  for (let j = -r, k = 0; j <= r; j++) {
    const Y = y + j; if (Y < 0 || Y >= g.h) { k += 2 * r + 1; continue; }
    for (let i = -r, q = Y * g.w + x - r; i <= r; i++, k++, q++) { if (x + i < 0 || x + i >= g.w) continue; const f = w[k], v = g.d[q], u = t[k]; W += f; a += f * v; aa += f * v * v; b += f * u; bb += f * u * u; ab += f * u * v; }
  }
  if (W < .65) return -1;
  a /= W; b /= W; const e = aa / W - a * a, f = bb / W - b * b;
  if (e < p.floor * p.floor || f < 1e-6) return -1; // zone unie : rien à reconnaître
  return (ab / W - a * b) / Math.sqrt(e * f);
}
/** Couleurs moyennes de 9 cases au cœur du motif. */
function palette(g, x, y, r, a = 0) {
  const o = [], q = r * .36, c = Math.cos(a), s = Math.sin(a), m = Math.max(1, r * .16 | 0);
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const X = Math.round(x + (c * i + s * j) * q), Y = Math.round(y + (-s * i + c * j) * q); let R = 0, G = 0, B = 0, n = 0;
    for (let v = -m; v <= m; v++) for (let u = -m; u <= m; u++) { const A = X + u, C = Y + v; if (A < 0 || C < 0 || A >= g.w || C >= g.h) continue; const k = (C * g.w + A) * 4; R += g.c[k]; G += g.c[k + 1]; B += g.c[k + 2]; n++; }
    o.push(n ? [R / n, G / n, B / n] : null);
  }
  return o;
}
/** Écart de couleur entre deux palettes, tolérant aux variations de lumière. 0 = identique. */
function colorGap(p, q) {
  let a = 0, b = 0; p.forEach((u, i) => { const v = q[i]; if (u && v) { a += u[0] + u[1] + u[2]; b += v[0] + v[1] + v[2]; } });
  const k = clamp((a + 60) / (b + 60), .65, 1.5), gaps = [];
  p.forEach((u, i) => { const v = q[i]; if (u && v) { const d = [0, 1, 2].map((c) => u[c] - v[c] * k), m = (d[0] + d[1] + d[2]) / 3; gaps.push(Math.hypot(d[0] - m, d[1] - m, d[2] - m) * 1.6 + Math.abs(m) * .5); } }); // la teinte compte plus que l'éclat
  gaps.sort((x, y) => x - y); const n = Math.max(1, Math.ceil(gaps.length * .7)); return gaps.slice(0, n).reduce((x, y) => x + y, 0) / n;
}
/** Meilleurs endroits où le motif ressemble à l'image, séparés les uns des autres. */
function peaks(g, p, cx, cy, R, count, pull = 0) {
  const all = []; cx = Math.round(cx); cy = Math.round(cy);
  for (let y = Math.max(0, cy - R); y <= Math.min(g.h - 1, cy + R); y += 2) for (let x = Math.max(0, cx - R); x <= Math.min(g.w - 1, cx + R); x += 2) {
    const s = match(g, p, x, y); if (s > .3) all.push({ x, y, s, v: s - pull * ((x - cx) ** 2 + (y - cy) ** 2) / (R * R) });
  }
  all.sort((a, b) => b.v - a.v); const out = [];
  for (const a of all) { if (out.every((b) => Math.hypot(a.x - b.x, a.y - b.y) > p.r * .7)) out.push(a); if (out.length >= count) break; }
  return out;
}
function climb(g, p, m, R) {
  let best = { x: m.x, y: m.y, s: -2 };
  for (let y = m.y - R; y <= m.y + R; y++) for (let x = m.x - R; x <= m.x + R; x++) { if (x < 0 || y < 0 || x >= g.w || y >= g.h) continue; const s = match(g, p, x, y); if (s > best.s) best = { x, y, s }; }
  return best;
}
function subpixel(g, p, m) {
  const q = (a, b, c) => { const d = a - 2 * b + c; return d < -1e-6 ? clamp((a - c) / (2 * d), -.5, .5) : 0; };
  return { s: m.s, x: m.x + q(match(g, p, m.x - 1, m.y), m.s, match(g, p, m.x + 1, m.y)), y: m.y + q(match(g, p, m.x, m.y - 1), m.s, match(g, p, m.x, m.y + 1)) };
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

const POSES = [[0, 1], [.2, 1], [-.2, 1], [.42, 1], [-.42, 1], [0, .84], [0, 1.2]]; // stylo penché, plus loin, plus près
const GAP = 34; // écart de couleur admis

export class PenTracker {
  /** r : demi-côté du motif suivi, en pixels de l'image. */
  constructor(g, x, y, r = 22) {
    Object.assign(this, { r, x, y, vx: 0, vy: 0, lost: 0, ok: true, score: 1, view: 0, back: null, scene: null });
    const h = half(g);
    this.views = POSES.map(([a, z]) => ({ fine: cut(g, x, y, r, a, z), coarse: cut(h, x / 2 - .25, y / 2 - .25, r >> 1, a, z), pal: palette(g, x, y, r, a) }));
  }
  /** Y a-t-il ailleurs dans l'image quelque chose qui ressemble au stylo ? 0 = non, 1 = jumeau parfait. */
  lookalike(g) {
    const h = half(g), v = this.views[0], R = Math.max(h.w, h.h); let worst = 0;
    for (const p of peaks(h, v.coarse, this.x / 2, this.y / 2, R, 6)) { if (Math.hypot(p.x * 2 - this.x, p.y * 2 - this.y) < this.r * 1.2) continue; const gap = colorGap(v.pal, palette(g, p.x * 2, p.y * 2, this.r)); if (gap < GAP * 1.2) worst = Math.max(worst, p.s); }
    return worst;
  }
  update(g) {
    const h = half(g), lost = this.lost > 0, speed = Math.hypot(this.vx, this.vy);
    const R = Math.round(Math.min(lost ? 34 + this.lost * 6 : 14 + speed * .7, Math.max(h.w, h.h))), cx = (this.x + this.vx * .8) / 2, cy = (this.y + this.vy * .8) / 2;
    // d'abord la dernière inclinaison vue, puis toutes si elle ne suffit plus
    let found = null; const order = [[this.view], this.views.map((_, i) => i).filter((i) => i !== this.view)];
    for (const group of order) {
      for (const i of group) {
        const v = this.views[i];
        for (const p of peaks(h, v.coarse, cx, cy, R, lost ? 3 : 2, lost ? .05 : .15)) {
          const c = climb(h, v.coarse, p, 1); if (c.s < .45) continue;
          const f = climb(g, v.fine, { x: c.x * 2, y: c.y * 2 }, 3), gap = colorGap(v.pal, palette(g, f.x, f.y, this.r));
          if (gap > (lost ? GAP * .85 : GAP)) continue; // bonne forme, mauvaise couleur : un autre objet
          if (this.scenery(g, f.x, f.y)) continue; // était déjà là quand le stylo était ailleurs
          const s = Math.max(f.s, c.s * .92), value = s - gap / GAP * .15 - .12 * ((f.x / 2 - cx) ** 2 + (f.y / 2 - cy) ** 2) / (R * R);
          if (!found || value > found.value) found = { ...f, s, value, i };
        }
      }
      if (found && found.s > .82) break;
    }
    if (!found || found.s < (lost ? (found.i >= POSES.length ? .74 : .66) : .5)) return this.miss();
    const f = { ...subpixel(g, this.views[found.i].fine, found), s: found.s };
    if (lost && this.lost > 2) { // après une vraie perte, il faut le revoir deux fois de suite au même endroit
      const b = this.back; this.back = f; if (!b || Math.hypot(b.x - f.x, b.y - f.y) > this.r * 1.5) { const x = this.back; this.miss(); this.back = x; return false; }
    }
    this.vx = lost ? 0 : f.x - this.x; this.vy = lost ? 0 : f.y - this.y; this.x = f.x; this.y = f.y; this.view = found.i; this.score = f.s; this.lost = 0; this.back = null; this.refresh(g); return this.ok = true;
  }
  /** Mémorise l'image entière pendant que le stylo est bien suivi, pour reconnaître ensuite le décor. */
  remember(full) { if (this.ok && this.score > .6) this.scene = { g: full, x: this.x, y: this.y }; }
  scenery(g, x, y) {
    const S = this.scene; if (!S) return false; const X = Math.round(x + (g.ox || 0)), Y = Math.round(y + (g.oy || 0)), r = this.r >> 1;
    if (Math.hypot(X - S.x, Y - S.y) < this.r * 2.2) return false; let d = 0, n = 0;
    for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) { const a = X + i, b = Y + j, u = Math.round(x) + i, v = Math.round(y) + j; if (a < 0 || b < 0 || a >= S.g.w || b >= S.g.h || u < 0 || v < 0 || u >= g.w || v >= g.h) continue; d += Math.abs(S.g.d[b * S.g.w + a] - g.d[v * g.w + u]); n++; }
    return n > 0 && d / n < 7;
  }
  /** Garde deux vues récentes du stylo (reflets, inclinaison), seulement si l'original s'y reconnaît encore. */
  refresh(g) {
    if (this.score > .9 || Math.hypot(this.vx, this.vy) > 4) return;
    const at = { x: Math.round(this.x), y: Math.round(this.y) }; let best = null;
    for (const v of this.views.slice(0, POSES.length)) { const f = climb(g, v.fine, at, 2); if (!best || f.s > best.s) best = { ...f, v }; }
    if (best.s < .6 || colorGap(this.views[0].pal, palette(g, best.x, best.y, this.r)) > GAP * .7) return;
    const f = subpixel(g, best.v.fine, best); // recalé sur l'original : pas de dérive
    this.views.push({ fine: cut(g, f.x, f.y, this.r), coarse: cut(half(g), f.x / 2 - .25, f.y / 2 - .25, this.r >> 1), pal: this.views[0].pal });
    if (this.views.length > POSES.length + 2) { this.views.splice(POSES.length, 1); if (this.view >= POSES.length) this.view = 0; }
  }
  miss() { this.lost++; this.vx *= .6; this.vy *= .6; this.back = null; this.score = 0; return this.ok = false; }
}

/** Choisit la taille de motif qui distingue le mieux le stylo du décor. */
export function lockPen(g, x, y) {
  const m = Math.min(g.w, g.h); let best = null;
  for (const k of [.022, .03, .04]) { const r = Math.max(11, Math.round(m * k)), t = new PenTracker(g, x, y, r), twin = t.lookalike(g); if (!best || twin < best.twin - .06) best = { pen: t, twin }; }
  return best;
}
