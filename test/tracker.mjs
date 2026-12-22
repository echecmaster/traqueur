// Précision du suivi sur la caméra factice de la démo, sans navigateur : node test/tracker.mjs
import { PenTracker, toGray } from '../tracker.js';
const W = 480, H = 320, noise = Float32Array.from({ length: W * H }, () => (Math.random() - .5) * 12);
function frame(cx, cy, tilt, dark) {
  const d = new Float32Array(W * H), c = Math.cos(tilt), s = Math.sin(tilt);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x - cx) * c + (y - cy) * s, v = -(x - cx) * s + (y - cy) * c; let g = dark ? 32 + 8 * Math.sin(x / 40) : 140 + 12 * Math.sin(x / 50);
    if (v > 0 && Math.abs(u) < Math.min(13, 5 + Math.sqrt(v) * 2.4)) g = 45 + 130 * Math.exp(-(((u + 5) / 3) ** 2)); if (v > -9 && v <= 0 && Math.abs(u) < 6) g = 95;
    d[y * W + x] = g + noise[(y * W + x + (cx * 977 | 0)) % (W * H)] + (Math.random() - .5) * 6;
  }
  const rgba = new Uint8ClampedArray(W * H * 4); for (let i = 0; i < d.length; i++) rgba.fill(d[i], i * 4, i * 4 + 3);
  return toGray(rgba, W, H);
}
for (const dark of [false, true]) {
  const p = (i) => { const t = i / 30; return [240 + 90 * Math.sin(t * 2.1) + 14 * Math.sin(t * 13), 120 + 40 * Math.sin(t * 1.3) + 10 * Math.cos(t * 11), .2 + .2 * Math.sin(t * .9)]; };
  const T = new PenTracker(frame(...p(0), dark), ...p(0).slice(0, 2)); let e = 0, lost = 0; const n = 150;
  for (let i = 1; i <= n; i++) { const q = p(i); if (!T.update(frame(...q, dark))) lost++; e += (T.x - q[0]) ** 2 + (T.y - q[1]) ** 2; }
  console.log(dark ? 'fond sombre' : 'fond clair', 'erreur', Math.sqrt(e / n).toFixed(2), 'px, images perdues', lost, '/', n);
}
