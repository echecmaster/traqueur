// Le suivi reste-t-il sur le bon stylo malgré des objets pièges ? node test/traps.mjs [autre tracker.js] [stylo]
const { PenTracker, toGray } = await import(process.argv[2] || '../tracker.js');
const W = 480, H = 320;
const PENS = { bleu: [35, 70, 190], noir: [35, 35, 40], rouge: [190, 40, 40], vert: [30, 130, 70], doigt: [205, 150, 120] };
function image(items, seed) { // items : [x, y, inclinaison, couleur]
  const c = new Uint8ClampedArray(W * H * 4); let n = seed * 7919 + 1; const rnd = () => (n = (n * 48271) % 2147483647) / 2147483647 - .5;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let p = [118 + 20 * Math.sin(x / 47), 112 + 16 * Math.sin(x / 47 + y / 90), 104]; if ((x > 330 && x < 338) || (y > 60 && y < 66 && x < 120)) p = [60, 50, 45];
    for (const [a, b, t, col] of items) { const s = Math.sin(t), k = Math.cos(t), u = (x - a) * k + (y - b) * s, v = -(x - a) * s + (y - b) * k; if (v > 0 && Math.abs(u) < Math.min(12, 4 + Math.sqrt(v) * 2.3)) { const l = .75 + .7 * Math.exp(-(((u + 4) / 3) ** 2)); p = col.map((q) => q * l + 8); } else if (v > -8 && v <= 0 && Math.abs(u) < 5) p = col.map((q) => q * .5); }
    const k = (y * W + x) * 4; for (let i = 0; i < 3; i++) c[k + i] = p[i] + rnd() * 16; c[k + 3] = 255;
  }
  return toGray(c, W, H);
}
const move = (t) => [230 + 95 * Math.sin(t * 2), 120 + 36 * Math.sin(t * 1.3) + 9 * Math.cos(t * 9), .15 + .25 * Math.sin(t * .8)];
let total = 0, bad = 0;
for (const [name, col] of Object.entries(PENS)) if (!process.argv[3] || process.argv[3] === name) for (const [other, col2] of Object.entries(PENS)) {
  if (name === other || name === 'doigt') continue; let wrong = 0, miss = 0, hidden = 0; const start = move(0); let T;
  for (let i = 0; i <= 180; i++) {
    const t = i / 30, p = move(t), gone = i > 80 && i < 110, trap = [300 - 60 * Math.sin(t * 1.1), 135 + 20 * Math.sin(t), -.1, col2], items = [trap]; if (!gone) items.push([...p, col]);
    const g = image(items, i + 1); if (!i) { T = new PenTracker(g, start[0], start[1], 16); T.remember?.(g); continue; }
    const ok = T.update(g); if (ok && i % 20 === 0) T.remember?.(g); if (gone) { if (ok && i > 82) hidden++; } else if (!ok) miss++; else if (Math.hypot(T.x - p[0], T.y - p[1]) > 12) wrong++;
  }
  total += 180; bad += wrong + hidden; console.log(`stylo ${name.padEnd(5)} piège ${other.padEnd(5)} : sur le mauvais objet ${String(wrong + hidden).padStart(3)}, perdu ${String(miss).padStart(3)} / 180`);
}
console.log(`=> mauvais objet : ${(100 * bad / total).toFixed(1)} % des images`);
