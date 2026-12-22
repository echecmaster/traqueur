// Conditions proches de la caméra : échelle, inclinaison et matière inconnues du prédicteur.
// node test/camera.mjs [essais] [force] [hauteur en m]
import { DicePredictor, CupPath, newDie, newQuirks, quirkyCup, stepDie, upFace, shakeGesture, hitLoudness, DT, LIFT } from '../de/core.js';
const [N, force, lift] = [+process.argv[2] || 60, +process.argv[3] || 1, +process.argv[4] || 0];
for (const sigma of process.argv[5] ? process.argv[5].split(',').map(Number) : [1, 0]) {
  let ok = 0, conf = 0, moved = 0, wild = 0;
  for (let n = 0; n < N; n++) {
    const P = new DicePredictor({ mode: 'auto', sigma: sigma || 1 }), start = 1 + Math.floor(Math.random() * 6), d = newDie(P.cfg, start), k = newQuirks(P.cfg), c = { ...P.cfg, bounce: k.bounce, friction: k.friction };
    const g = shakeGesture(force), g2 = shakeGesture(force), real = new CupPath(), seen = new CupPath(), noise = () => (Math.random() - .5) * .002;
    for (let t = 0; t < 3.6; t += 1 / 30) { const x = g(t), y = lift ? Math.max(0, lift * Math.min(1, t / .4, Math.max(0, 2.7 - t) / .4) + Math.min(1, Math.max(0, 2.5 - t)) * g2(t) * .6) : 0; real.push(t, x, y); seen.push(t, x + noise(), Math.max(0, y + noise())); }
    P.reset(0, start); P.useSound = sigma > 0; let last = -1;
    for (let t = DT; t < 3.5; t += DT) { stepDie(d, quirkyCup(real.at(t), k), c); const l = hitLoudness(d.hit); if (l > .12 && t - last > .03) { P.hear(t, l); last = t; } }
    P.advance(3.5, seen); const r = P.prediction(), f = upFace(d.q); ok += r.face === f; conf += Math.max(...r.p); moved += f !== start; if (!d.p.every((v) => Math.abs(v) < .3)) wild++;
  }
  const pc = (v) => Math.round(100 * v / N) + ' %';
  console.log(`force ${force} hauteur ${lift} son ${sigma ? 'σ=' + sigma : 'non'} : réussite ${pc(ok)}, annoncé ${pc(conf)}, dé retourné ${pc(moved)}, aberrant ${wild}`);
}
