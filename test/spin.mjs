// node spin.mjs : contrôle du calcul de rotation seul, sur des mesures fabriquées et bruitées.
import { fitSpin } from '../spin.js';
let s = 7; const R = () => (s = (s * 16807) % 2147483647) / 2147483647, N = () => Math.sqrt(-2 * Math.log(R())) * Math.cos(6.283 * R());
for (const fps of [30, 60]) for (const [lo, hi] of [[2, 6], [6, 12], [12, 20]]) for (const know of [1, 0]) {
  let ok = 0, sure = 0, sok = 0, n = 150, ms = 0;
  for (let k = 0; k < n; k++) {
    const f = lo + (hi - lo) * R(), T = .35 + .3 * R(), side = R() < .5 ? 1 : -1, ph = .3 * N() + (side < 0 ? Math.PI : 0), at = t => Math.cos(ph + 6.2832 * f * t), obs = [], b = R() * 6;
    for (let t = R() / fps; t < T; t += 1 / fps) { const v = at(t); obs.push({ t, tilt: Math.min(1, Math.max(0, Math.abs(v) + .15 * N())), face: know * v * 2 * R() + .8 * N(), lum: .25 * Math.cos(12.566 * f * t + b) + .1 * N() }); }
    const q = performance.now(), r = fitSpin(obs, 0, side * 4, T); ms += performance.now() - q; const g = (r.p > .5) === (at(T) > 0); ok += g; if (Math.max(r.p, 1 - r.p) > .8) { sure++; sok += g; }
  }
  console.log(`${fps} images/s, ${lo}-${hi} tours/s, faces ${know ? 'un peu lisibles' : 'illisibles'} : juste ${(100 * ok / n).toFixed(0)} %, annoncé sûr ${(100 * sure / n).toFixed(0)} % dont juste ${(100 * sok / Math.max(1, sure)).toFixed(0)} %, ${(ms / n).toFixed(0)} ms`);
}
