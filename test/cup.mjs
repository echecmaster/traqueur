// Précision du suivi du gobelet sur images dessinées : node test/cup.mjs
import { CupTracker } from '../de/cup.js';
const W = 320, H = 240;
function frame(cx, cy, cup, table, hand, vx = 0, die = false) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let c = table; const u = x - cx, v = y - cy, half = 24 + (v + 32) * .12;
    if (die) { if (Math.abs(x - 160) < 6 && Math.abs(y - 150) < 6) c = [235, 230, 220]; }
    else if (v > -32 && v < 32) { const k = Math.max(0, Math.min(1, (half + Math.abs(vx) / 2 - Math.abs(u)) / (Math.abs(vx) + 1))), sh = .75 + .35 * Math.cos((u + 8) / 20); c = c.map((a, i) => a * (1 - k) + cup[i] * sh * k); }
    if (!die && hand && Math.hypot((u - 14) / 26, (v + 34) / 20) < 1) c = [205, 150, 120]; // la main tient le haut
    for (let i = 0; i < 3; i++) d[(y * W + x) * 4 + i] = c[i] + (Math.random() - .5) * 16;
  }
  return { data: d, width: W, height: H };
}
const cups = { bleu: [30, 60, 160], rouge: [180, 30, 25], blanc: [235, 235, 232], noir: [35, 35, 38], carton: [190, 150, 105], vert: [40, 130, 60] }, tables = { bois: [150, 105, 70], blanche: [225, 222, 215], sombre: [60, 60, 65] };
for (const [tn, t] of Object.entries(tables)) for (const [cn, c] of Object.entries(cups)) {
  const tr = CupTracker.learn(frame(160, 130, c, t, true), frame(0, 0, c, t, false, 0, true), { x: 160, y: 150, size: 12 });
  if (!tr) { console.log(tn, cn, 'NON REPÉRÉ'); continue; }
  const x0 = tr.x, y0 = tr.y; let e = 0, lost = 0, px = 160;
  for (let i = 1; i <= 75; i++) { const s = i / 30, x = 160 + 55 * Math.sin(2 * Math.PI * 1.8 * s) * Math.min(1, s * 2), y = 130 - 25 * Math.abs(Math.sin(2 * Math.PI * 1.1 * s)); if (!tr.update(frame(x, y, c, t, true, (x - px) * .5))) lost++; px = x; e += (tr.x - x0 - x + 160) ** 2 + (tr.y - y0 - y + 130) ** 2; }
  console.log(tn.padEnd(8), cn.padEnd(7), 'erreur', Math.sqrt(e / 75).toFixed(1), 'px  perdu', lost, ' taille', tr.w + 'x' + tr.h);
}
