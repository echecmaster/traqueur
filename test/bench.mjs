// Mesure le taux de réussite dans un monde simulé : node test/bench.mjs [essais] [force]
import { DicePredictor, CupPath, newDie, stepDie, upFace, shakeGesture, hitLoudness, DT } from '../de/core.js';
const N = +process.argv[2] || 60;
const S = process.argv[3] ? [+process.argv[3]] : [0.4, 0.7, 1, 1.6];
function trial(strength, known, sound, noise = 0.0005) {
  const P = new DicePredictor(), start = 1 + Math.floor(Math.random() * 6);
  const truth = newDie(P.cfg, start), g = shakeGesture(strength), real = new CupPath(), seen = new CupPath();
  for (let t = 0; t < 3.6; t += 1 / 30) { const x = g(t); real.push(t, x); seen.push(t, x + (Math.random() - .5) * 2 * noise); }
  P.reset(0, known ? start : 0); P.useSound = sound;
  let last = -1, bad = 0;
  for (let t = DT; t < 3.5; t += DT) {
    stepDie(truth, real.at(t), P.cfg);
    const l = hitLoudness(truth.hit);
    if (l > 0.12 && t - last > 0.03) { P.hear(t + (Math.random() - .5) * .01, l); last = t; }
  }
  if (!truth.p.every(Number.isFinite) || Math.hypot(...truth.v) > .05 || Math.abs(truth.p[1] - .008) > .001) bad = 1;
  P.advance(3.5, seen);
  return { ok: P.prediction().face === upFace(truth.q), moved: start !== upFace(truth.q), bad, face: upFace(truth.q) };
}
for (const s of S) for (const [k, a] of [[1, 1], [1, 0], [0, 1], [0, 0]]) {
  const r = Array.from({ length: N }, () => trial(s, k, a)), m = (f) => (100 * r.filter((x) => x[f]).length / N).toFixed(0) + '%';
  console.log(`secousse ${s}  face départ ${k ? 'connue ' : 'inconnue'}  son ${a ? 'oui' : 'non'}  réussite ${m('ok')}  dé retourné ${m('moved')}  instable ${m('bad')}`);
}
