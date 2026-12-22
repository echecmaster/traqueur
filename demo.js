// Démo : une caméra factice filme le haut d'un stylo qui écrit un mot. Le reste du site ne sait pas que c'est faux.
import { LETTERS } from './letters.js';
const WORDS = ['SALUT', 'BRAVO', 'MAGIE', 'LUNDI', 'STYLO', 'CHAT'];

export class DemoCamera {
  constructor() {
    this.canvas = document.createElement('canvas'); this.canvas.width = 960; this.canvas.height = 720; this.word = WORDS[Math.random() * WORDS.length | 0];
    this.keys = []; let t = 0, at = [.75, .5]; // [temps, x, y, levé]
    const go = (p, speed, up) => { const d = Math.hypot(p[0] - at[0], p[1] - at[1]); t += Math.max(.03, d / speed); at = p; this.keys.push([t, ...p, up]); }, wait = (s) => { t += s; this.keys.push([t, ...at, 0]); };
    this.keys.push([0, ...at, 0]); wait(1); for (const c of [[0, 0], [1.5, 0], [1.5, 1], [0, 1]]) { go(c, 1.3, 1); wait(c[0] + c[1] ? 1.2 : 2.2); }
    const n = this.word.length, step = 1.5 / n, s = Math.min(.5, step * .78);
    [...this.word].forEach((c, k) => {
      let first = true;
      for (const [curve, ...q] of LETTERS[c][0]) {
        let p = []; for (let i = 0; i < q.length; i += 2) p.push([step * k + step * .1 + q[i] * s * .85, .25 + q[i + 1] * s]);
        if (curve) p = p.flatMap((b, i) => { if (i === p.length - 1) return [b]; const a = p[i - 1] || b, c2 = p[i + 1], d = p[i + 2] || c2; return [0, .25, .5, .75].map((u) => [0, 1].map((j) => .5 * (2 * b[j] + (c2[j] - a[j]) * u + (2 * a[j] - 5 * b[j] + 4 * c2[j] - d[j]) * u * u + (3 * b[j] - a[j] - 3 * c2[j] + d[j]) * u ** 3))); });
        go(p[0], .9, 1); if (first) { wait(.9); first = false; } for (const v of p.slice(1)) go(v, .55, 0);
      }
      wait(1);
    });
    this.end = t; this.t0 = null; this.draw(0);
  }
  pose(t) {
    const K = this.keys; let i = 0; while (i < K.length - 2 && K[i + 1][0] < t) i++;
    const a = K[i], b = K[i + 1], f = Math.max(0, Math.min(1, (t - a[0]) / Math.max(b[0] - a[0], 1e-6))), l = b[3] ? Math.sin(Math.PI * f) : 0;
    return [a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f, l];
  }
  /** Position du capuchon : la caméra est en face, donc droite et gauche sont inversées. */
  cap(t) { const [x, y, l] = this.pose(t), z = 1 / (1.15 - y * .22); return [480 - (x - .75) * 330 * z, 250 + y * 190 * z - l * 16]; }
  draw(t) {
    const g = this.canvas.getContext('2d'), [x, y] = this.cap(t);
    if (!this.cloth) { this.cloth = document.createElement('canvas'); this.cloth.width = 960; this.cloth.height = 720; const c = this.cloth.getContext('2d'); const w = c.createLinearGradient(0, 0, 960, 200); for (let i = 0; i <= 9; i++) w.addColorStop(i / 9, i % 2 ? '#8d9a8b' : '#7c897b'); c.fillStyle = w; c.fillRect(0, 0, 960, 720); const d = c.getImageData(0, 0, 960, 720); for (let i = 0; i < d.data.length; i += 4) { const n = (Math.random() - .5) * 14; for (let k = 0; k < 3; k++) d.data[i + k] += n; } c.putImageData(d, 0, 0); }
    g.drawImage(this.cloth, 0, 0); g.save(); g.translate(x, y); g.rotate(-.24 + (x - 480) / 2600);
    const b = g.createLinearGradient(-17, 0, 17, 0); b.addColorStop(0, '#10204f'); b.addColorStop(.3, '#4a6fe0'); b.addColorStop(.45, '#1f3fae'); b.addColorStop(1, '#0c183c');
    g.fillStyle = b; g.beginPath(); g.roundRect(-17, 0, 34, 150, [14, 14, 0, 0]); g.fill(); g.fillStyle = '#e8e9ec'; g.fillRect(-16, 146, 32, 500); g.fillStyle = '#d9dce4'; g.beginPath(); g.roundRect(9, 16, 8, 104, 4); g.fill(); g.fillStyle = '#0b1230'; g.beginPath(); g.roundRect(-8, -10, 16, 13, 4); g.fill(); g.restore();
  }
}
