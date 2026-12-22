// Suivi de deux pastilles de couleur sur l'image de la caméra.
const chroma = (r, g, b) => { const s = r + g + b + 1; return [r / s, g / s]; };

export class ColorTracker {
  constructor() { this.canvas = document.createElement('canvas'); this.ctx = this.canvas.getContext('2d', { willReadFrequently: true }); this.marks = []; }
  grab(video) {
    const w = 320, h = Math.round(320 * video.videoHeight / video.videoWidth) || 240;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    this.ctx.drawImage(video, 0, 0, w, h);
    this.img = this.ctx.getImageData(0, 0, w, h);
  }
  /** Mémorise la couleur touchée. Renvoie false si elle est trop terne pour être suivie. */
  pick(x, y) {
    const { data, width: w, height: h } = this.img; let r = 0, g = 0, b = 0, n = 0;
    for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
      const X = Math.round(x) + i, Y = Math.round(y) + j;
      if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
      const k = (Y * w + X) * 4; r += data[k]; g += data[k + 1]; b += data[k + 2]; n++;
    }
    r /= n; g /= n; b /= n;
    const max = Math.max(r, g, b), vivid = max > 50 && (max - Math.min(r, g, b)) / max > 0.35;
    if (vivid) this.marks.push({ x, y, c: chroma(r, g, b), css: `rgb(${r | 0},${g | 0},${b | 0})`, lum: r + g + b, ok: true, lost: 0, vx: 0, vy: 0 });
    return vivid;
  }
  update() { for (const m of this.marks) this.follow(m); return this.marks.length === 2 && this.marks.every((m) => m.ok); }
  follow(m) {
    const { data, width: w, height: h } = this.img;
    const scan = (cx, cy, rad, step) => {
      let sx = 0, sy = 0, sw = 0;
      const x0 = Math.max(0, cx - rad | 0), x1 = Math.min(w, cx + rad | 0), y0 = Math.max(0, cy - rad | 0), y1 = Math.min(h, cy + rad | 0);
      for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
        const k = (y * w + x) * 4, s = data[k] + data[k + 1] + data[k + 2] + 1;
        if (s < m.lum * 0.35) continue;
        const d = (data[k] / s - m.c[0]) ** 2 + (data[k + 1] / s - m.c[1]) ** 2;
        if (d < 0.003) { const q = 1 - d / 0.003; sx += x * q; sy += y * q; sw += q; }
      }
      return sw * step * step > 5 ? [sx / sw, sy / sw] : null;
    };
    let hit = scan(m.x + m.vx, m.y + m.vy, 22 + m.lost * 14, m.lost > 3 ? 2 : 1);
    if (hit) hit = scan(hit[0], hit[1], 14, 1) || hit; // recentrage sur la pastille
    if (hit) { m.vx = m.lost ? 0 : hit[0] - m.x; m.vy = m.lost ? 0 : hit[1] - m.y; [m.x, m.y] = hit; m.lost = 0; m.ok = true; }
    else { m.vx = m.vy = 0; m.lost++; m.ok = m.lost < 4; if (m.lost > 25) m.lost = 25; }
  }
}
