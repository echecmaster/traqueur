// Le calcul : à partir de ce que la caméra a vu pendant le vol, retrouve la vitesse de rotation et la face à l'arrivée.
// Modèle : cosinus signé n(t) = A cos(φ + 2π f t) + C ; n > 0 = pile visible, |n| = inclinaison. Tous les (f, φ, A, C) plausibles votent.

export const K = { sig: .12, cap: 8, face: .13, mid: .8, start: .45, lum: .3, soft: .25, temp: .5, lean: .2, sf: 4.8 }; // réglés sur des lancers simulés enregistrés
const PHASES = 60, COS = Float64Array.from({ length: PHASES }, (_, i) => Math.cos(i / PHASES * 2 * Math.PI)), SIN = Float64Array.from({ length: PHASES }, (_, i) => Math.sin(i / PHASES * 2 * Math.PI));
const SHAPES = [[1, 0, 0], [.85, 0, -.3], [.7, .25, -1], [.7, -.25, -1], [.45, .5, -2.2], [.45, -.5, -2.2]], FMAX = 24;
const clip = (v, m) => v < -m ? -m : v > m ? m : v, TAB = Float64Array.from({ length: 1281 }, (_, i) => -Math.log(1 + Math.exp(-(i - 640) / 100))), soft = v => TAB[(v * 100 + 640.5) | 0]; // log-vraisemblance, |v| < 6,4

/** Part de la clarté expliquée par un éclat à chaque demi-tour de fréquence f (moindres carrés avec dérive lente). */
function flash(obs, f, t0) {
  const M = [0, 1, 2, 3].map(() => new Float64Array(5)), n = obs.length; let m = 0, tot = 0, tm = 0; for (const o of obs) { m += o.lum / n; tm += o.t / n; }
  for (const o of obs) {
    const a = 4 * Math.PI * f * (o.t - t0), v = [1, (o.t - tm) * 4, Math.cos(a), Math.sin(a)], y = clip(o.lum - m, .6); tot += y * y;
    for (let i = 0; i < 4; i++) { for (let j = 0; j < 4; j++) M[i][j] += v[i] * v[j]; M[i][4] += v[i] * y; }
  }
  const b = M.map(r => r[4]); for (let i = 0; i < 4; i++) M[i][i] += .02 * n;
  for (let i = 0; i < 4; i++) for (let k = i + 1; k < 4; k++) { const q = M[k][i] / M[i][i]; for (let j = i; j < 5; j++) M[k][j] -= q * M[i][j]; }
  const s = [0, 0, 0, 0]; for (let i = 3; i >= 0; i--) { let v = M[i][4]; for (let j = i + 1; j < 4; j++) v -= M[i][j] * s[j]; s[i] = v / M[i][i]; }
  return clip((s[0] * b[0] + s[1] * b[1] + s[2] * b[2] + s[3] * b[3]) / (tot + 1e-3 * n), .97);
}

/**
 * obs : [{t, face, tilt, lum}] vus en vol ; t0 : départ ; start : logit de la face de départ (+ = pile) ; tEnd : arrivée.
 * lean : inclinaison de la pièce sur le pouce (1 = de face), si connue.
 * Renvoie {p : probabilité de pile, hz, turns, at(t)}.
 */
export function fitSpin(obs, t0, start, tEnd, lean = null) {
  const n = obs.length, T = Math.max(.12, obs[n - 1].t - t0), df = Math.min(.2, .05 / T), F = Math.ceil(FMAX / df) + 1, LL = new Float64Array(F * PHASES * SHAPES.length); let best = -1e9, bi = 0;
  const S = clip(start, 6) * K.start, mean = obs.reduce((a, o) => a + clip(o.face, 4), 0) / n * (n > 7 ? K.mid : 0), tt = Float64Array.from(obs, o => o.t - t0), ti = Float64Array.from(obs, o => o.tilt), fa = Float64Array.from(obs, o => clip(clip(o.face, 4) - mean, 5) / .3), c = new Float64Array(n), s = new Float64Array(n);
  for (let i = 0; i < F; i++) {
    const f = i * df, w = 2 * Math.PI * f, bright = n >= 7 ? -K.lum * n * Math.log(1 - flash(obs, f, t0)) : 0, pf = -.5 * ((f - 9.5) / K.sf) ** 2; // un pouce donne 4 à 16 tours/s ; à 60 images/s, f et 30 - f donnent les mêmes images
    for (let q = 0; q < n; q++) { c[q] = Math.cos(w * tt[q]); s[q] = Math.sin(w * tt[q]); }
    for (let j = 0; j < PHASES; j++) for (let k = 0; k < SHAPES.length; k++) {
      const [A, C, pr] = SHAPES[k], n0 = A * COS[j] + C; let L = bright + pf + pr + soft(S * clip(n0 / .3, 1)) - (lean === null ? (n0 * n0 < .12 ? 1 : 0) : .5 * Math.min(9, ((Math.abs(n0) - lean) / K.lean) ** 2));
      for (let q = 0; q < n; q++) {
        const v = A * (COS[j] * c[q] - SIN[j] * s[q]) + C, u = v < 0 ? -v : v, e = (ti[q] - u) / K.sig, z = e * e;
        L += -.5 * (z < K.cap ? z : K.cap) + K.face * TAB[(fa[q] * (v > .3 ? .3 : v < -.3 ? -.3 : v) * 100 + 640.5) | 0];
      }
      const id = (i * PHASES + j) * SHAPES.length + k; LL[id] = L; if (L > best) { best = L; bi = id; }
    }
  }
  let pile = 0, all = 0; const top = [[-1e9, bi], [-1e9, bi]]; // meilleure rotation finissant côté face, côté pile
  for (let id = 0; id < LL.length; id++) {
    const d = (LL[id] - best) * K.temp; if (d < -12) continue; const g = Math.exp(d), [A, C] = SHAPES[id % SHAPES.length], j = (id / SHAPES.length | 0) % PHASES, f = (id / SHAPES.length / PHASES | 0) * df;
    const end = A * Math.cos(j / PHASES * 2 * Math.PI + 2 * Math.PI * f * (tEnd - t0)) + C, side = top[+(end > 0)]; if (LL[id] > side[0]) { side[0] = LL[id]; side[1] = id; }
    all += g; pile += g / (1 + Math.exp(-end / K.soft));
  }
  bi = top[+(pile / all > .5)][1]; // la courbe montrée finit du côté annoncé
  const [A, C] = SHAPES[bi % SHAPES.length], ph = ((bi / SHAPES.length | 0) % PHASES) / PHASES * 2 * Math.PI, hz = (bi / SHAPES.length / PHASES | 0) * df;
  return { p: pile / all, hz, turns: hz * (tEnd - t0), at: t => A * Math.cos(ph + 2 * Math.PI * hz * (t - t0)) + C };
}
