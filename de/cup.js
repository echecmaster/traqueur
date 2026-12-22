// Suivi du gobelet par ses couleurs, sans pastille : on apprend ses teintes à l'endroit
// où le dé vient de disparaître, puis on suit cette masse de couleur image par image.
const BINS = 4096, bin = (d, k) => (d[k] >> 4 << 8) | (d[k + 1] >> 4 << 4) | d[k + 2] >> 4;

function spread(h) { // étale un peu l'histogramme pour tolérer les reflets et le bruit
  const o = new Float32Array(BINS), D = [[0, 0, 0, 1], [1, 0, 0, .5], [-1, 0, 0, .5], [0, 1, 0, .5], [0, -1, 0, .5], [0, 0, 1, .5], [0, 0, -1, .5], [1, 1, 1, .5], [-1, -1, -1, .5]];
  for (let i = 0; i < BINS; i++) if (h[i]) for (const [a, b, c, w] of D) { const r = (i >> 8) + a, g = (i >> 4 & 15) + b, u = (i & 15) + c; if (r >= 0 && r < 16 && g >= 0 && g < 16 && u >= 0 && u < 16) o[r << 8 | g << 4 | u] += h[i] * w; }
  return o;
}

export class CupTracker {
  /** img : ImageData avec le gobelet ; before : image d'avant (dé visible) ; die : {x, y, size}. */
  static learn(img, before, die) {
    const { data: d, width: w, height: h } = img, b = before.data, r = Math.max(6, die.size * .9), t = new CupTracker();
    let fg = new Float32Array(BINS), n = 0;
    for (let y = Math.max(0, die.y - r | 0); y < Math.min(h, die.y + r); y++) for (let x = Math.max(0, die.x - r | 0); x < Math.min(w, die.x + r); x++) { fg[bin(d, (y * w + x) * 4)]++; n++; }
    const bg = new Float32Array(BINS); let m = 0;
    for (let i = 0; i < w * h; i++) { bg[bin(b, i * 4)]++; m++; }
    const B = spread(bg);
    const changed = (i) => Math.abs(d[i * 4] - b[i * 4]) + Math.abs(d[i * 4 + 1] - b[i * 4 + 1]) + Math.abs(d[i * 4 + 2] - b[i * 4 + 2]) > 45;
    for (let pass = 0; pass < 4; pass++) { // la zone grandit : on y apprend les autres teintes du gobelet
      const F = spread(fg); t.like = new Float32Array(BINS);
      for (let i = 0; i < BINS; i++) { const p = F[i] / n, q = B[i] / m; t.like[i] = p > .002 ? p / (p + .5 * q + .002) : 0; }
      const mask = t.region(img, die.x, die.y, Math.max(8, r)); if (!mask) return null;
      t.mask = mask; if (pass === 3) break;
      fg = new Float32Array(BINS); n = 0;
      const { x0, x1, y0, y1 } = mask;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * w + x; if (mask.on[i] && (changed(i) || t.like[bin(d, i * 4)] > .6)) { fg[bin(d, i * 4)]++; n++; } }
      if (n < 40) return null;
    }
    const { x0, x1, y0, y1, area } = t.mask;
    if (area < die.size * die.size * 2) return null;
    Object.assign(t, { x: (x0 + x1) / 2, y: (y0 + y1) / 2, w: x1 - x0 + 1, h: y1 - y0 + 1, area, vx: 0, vy: 0, lost: 0, ok: true });
    const c = t.centroid(img, t.x, t.y, 1); if (!c) return null; t.x = c.x; t.y = c.y; t.full = c.sum; return t;
  }
  region(img, sx, sy, r) { // plus grande tache connexe de la bonne couleur autour du point de départ
    const { data: d, width: w, height: h } = img, on = new Uint8Array(w * h), st = [];
    for (let y = Math.max(0, sy - r | 0); y < Math.min(h, sy + r); y += 2) for (let x = Math.max(0, sx - r | 0); x < Math.min(w, sx + r); x += 2) { const i = y * w + x; if (this.like[bin(d, i * 4)] > .35) { on[i] = 1; st.push(i); } }
    if (!st.length) return null;
    let x0 = w, x1 = 0, y0 = h, y1 = 0, area = 0;
    while (st.length) {
      const i = st.pop(), x = i % w, y = i / w | 0; area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1], [2, 0], [-2, 0], [0, 2], [0, -2]]) { const X = x + a, Y = y + b; if (X < 0 || Y < 0 || X >= w || Y >= h) continue; const j = Y * w + X; if (!on[j] && this.like[bin(d, j * 4)] > .35) { on[j] = 1; st.push(j); } }
    }
    return { on, x0, x1, y0, y1, area };
  }
  centroid(img, cx, cy, grow) {
    const { data: d, width: w, height: h } = img, rx = this.w / 2 * 1.12 * grow, ry = this.h / 2 * 1.12 * grow; let sx = 0, sy = 0, sum = 0;
    for (let y = Math.max(0, cy - ry | 0); y < Math.min(h, cy + ry); y += 2) for (let x = Math.max(0, cx - rx | 0); x < Math.min(w, cx + rx); x += 2) { const p = this.like[bin(d, (y * w + x) * 4)]; if (p > .3) { sx += x * p; sy += y * p; sum += p; } }
    return sum > 8 ? { x: sx / sum, y: sy / sum, sum } : null;
  }
  update(img) {
    let x = this.x + this.vx * .8, y = this.y + this.vy * .8, c = null; const grow = this.lost ? 1.8 : 1.15;
    for (let i = 0; i < 8; i++) { c = this.centroid(img, x, y, i < 3 ? grow : 1); if (!c) break; const m = Math.hypot(c.x - x, c.y - y); x = c.x; y = c.y; if (m < .3 && i > 3) break; }
    this.ok = !!c && c.sum > this.full * .3;
    if (this.ok) { this.vx = this.lost ? 0 : x - this.x; this.vy = this.lost ? 0 : y - this.y; this.x = x; this.y = y; this.lost = 0; } else { this.lost++; this.vx = this.vy = 0; }
    return this.ok;
  }
}
