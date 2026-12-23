// Le suivi : trouve la pièce tout seul, comprend quand elle part et quand elle est rattrapée, puis annonce la face.
// Toutes les vitesses sont en « diamètres de pièce par seconde » : la distance à la caméra ne compte pas.
import { fitSpin } from './spin.js';

const clip = (v, m) => Math.max(-m, Math.min(m, v)), LAUNCH = 18, STILL = 11;

/** Trajectoire du vol : y(t) en cloche, x(t) presque droit. at(t) : position ; when(y, côté) : instant de passage à cette hauteur (-1 montée, +1 descente). */
function arc(obs) {
  const n = obs.length, m = obs.reduce((s, o) => s + o.t, 0) / n, M = [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]]; let sx = 0, sxt = 0, st = 0; if (n < 4) return null;
  for (const o of obs) { const t = o.t - m, v = [1, t, t * t]; sx += o.x / n; sxt += o.x * t; st += t * t; for (let i = 0; i < 3; i++) { for (let j = 0; j < 3; j++) M[i][j] += v[i] * v[j]; M[i][3] += v[i] * o.y; } }
  for (let i = 0; i < 3; i++) { if (Math.abs(M[i][i]) < 1e-12) return null; for (let k = 0; k < 3; k++) if (k !== i) { const r = M[k][i] / M[i][i]; for (let j = i; j < 4; j++) M[k][j] -= r * M[i][j]; } }
  const [c, b, a] = [0, 1, 2].map(i => M[i][3] / M[i][i]), kx = sxt / st; if (!(a > 0)) return null;
  return { at: t => [sx + kx * (t - m), c + (b + a * (t - m)) * (t - m)], when: (y, side) => { const d = b * b - 4 * a * (c - y); return d < 0 ? null : m + (-b + side * Math.sqrt(d)) / (2 * a); } };
}
const off = (q, o, d) => { const [x, y] = q.at(o.t); return Math.hypot(x - o.x, y - o.y) / d; };

/** Garde la plus longue suite de mesures qui suit une même cloche (le reste : main, faux objets, pièce déjà rattrapée). */
function flightOnly(obs, d) {
  let best = null;
  for (let i = 0; i < Math.min(5, obs.length - 4); i++) for (let e = obs.length; e >= i + 5; e--) {
    if (best && e - i <= best.n) break; let L = obs.slice(i, e), q = arc(L), left = Math.floor(L.length * .25);
    while (q) { let w = 0, k = 0; L.forEach((o, j) => { const z = off(q, o, d); if (z > w) { w = z; k = j; } }); if (w < .35) break; if (!left-- || L.length < 6) { q = null; break; } L = L.filter((_, j) => j !== k); q = arc(L); }
    if (q && (!best || L.length > best.n)) best = { n: L.length, L, q };
  }
  return best;
}

/**
 * Suivi perdu en vol : parmi tous les candidats de toutes les images, cherche la seule cloche qui en relie le plus.
 * shots : [{t, L: [{x, y, d, s}]}] ; from : point de départ {t, x, y, d}. La pesanteur, comptée en diamètres, écarte les trajectoires impossibles.
 */
function bestArc(shots, from) {
  const d = from.d, F = shots.map(s => ({ t: s.t, L: s.L.filter(q => Math.abs(Math.log(q.d / d)) < .75).slice(0, 5) })).filter(s => s.L.length); if (F.length < 6) return null;
  let seed = 7, best = null; const rnd = n => (seed = seed * 48271 % 2147483647) % n, pick = () => { const f = F[rnd(F.length)]; return { t: f.t, ...f.L[Math.min(rnd(f.L.length), rnd(f.L.length))] }; };
  for (let k = 0; k < 6000; k++) {
    const p = [pick(), pick(), pick()].sort((a, b) => a.t - b.t); if (p[1].t - p[0].t < .05 || p[2].t - p[1].t < .05) continue;
    const s1 = (p[1].y - p[0].y) / (p[1].t - p[0].t), s2 = (p[2].y - p[1].y) / (p[2].t - p[1].t), a = (s2 - s1) / (p[2].t - p[0].t), G = 2 * a / d; if (G < 90 || G > 900) continue;
    const kx = (p[2].x - p[0].x) / (p[2].t - p[0].t); if (Math.abs(kx) > 14 * d || Math.abs(p[0].x + kx * (p[1].t - p[0].t) - p[1].x) > d * .5) continue;
    const at = t => [p[0].x + kx * (t - p[0].t), p[0].y + s1 * (t - p[0].t) + a * (t - p[0].t) * (t - p[1].t)], top = (p[0].t + p[1].t) / 2 - s1 / (2 * a), up = Math.sqrt(Math.max(0, (from.y - at(top)[1]) / a)), t0 = top - up, t1 = top + up;
    if (up < .1 || t0 - from.t < -(from.slack || .12) || t0 - from.t > (from.slack || .12) || Math.abs(at(t0)[0] - from.x) > d * 2.5) continue;
    let score = -.7 * Math.log(G / 380) ** 2, L = [];
    for (const f of F) { if (f.t < t0 - .005 || f.t > t1 + .04) continue; const [x, y] = at(f.t); let g = null, w = -.35; for (const q of f.L) { const e = Math.hypot(q.x - x, q.y - y) / d, v = 1 + .25 * clip(q.s, 2) - e * 1.2; if (e < .6 && v > w) { w = v; g = q; } } score += w; if (g) L.push({ t: f.t, ...g }); }
    if (L.length > 5 && (!best || score > best.score)) best = { score, L };
  }
  if (!best || best.score < 3) return null; const q = arc(best.L); return q && { L: best.L, q, n: best.L.length, score: best.score };
}

export class Tracker {
  constructor(eyes) { this.eyes = eyes; this.history = []; this.reset(); }
  reset() { this.state = 'search'; this.c = null; this.hits = []; this.tick = 0; this.log = []; this.start = 0; this.flight = null; this.call = null; this.real = null; this.sum = 0; this.nsum = 0; this.t = null; this.film = []; this.rest = null; }

  /** Une image. t en secondes. */
  step(data, w, h, t) {
    if (this.t !== null && (t < this.t || t - this.t > 1)) this.reset();
    if (this.t === t) return this; this.dt = this.t === null ? 1 / 30 : t - this.t; this.t = t; this.tick++; this.eyes.frame(data, w, h); this.w = w; this.h = h; this.keep(data, t);
    const o = this.c ? this.follow(t) : null; let seen = o;
    if (!this.c) seen = this.search(t);
    if (seen) this.see(seen, t); else this.miss(t);
    const a = this.rest; if (a && !this.flight && !a.tried && a.n > 5 && t - a.t > .8) { a.tried = true; if (!(this.state === 'caught' && this.call.t > a.t)) this.lost(a); }
    if (this.state === 'caught' && t - this.call.t > 15) { this.state = 'search'; this.call = null; }
    return this;
  }

  judge(q, bias = 0) { const r = this.eyes.read(q.x, q.y, q.d); return { ...q, ...r, score: clip(q.s, 4) + clip(r.coin, 4) * .8 + bias }; }

  /** Garde les images du vol (et les quelques-unes d'avant), pour pouvoir le relire. */
  keep(data, t) {
    const F = this.film, old = F.length >= (this.flight ? 80 : this.rest?.n > 5 ? 62 : 9) ? F.shift() : null; while (!this.flight && F.length > (this.rest?.n > 5 ? 62 : 9)) F.shift();
    const px = old && old.px.length === data.length ? old.px : new Uint8Array(data.length); px.set(data); F.push({ t, px });
  }
  /** Relit le vol en entier quand le suivi direct s'est trompé. */
  replay(f, slack = 0) {
    const F = this.film.filter(s => s.t > f.t0 - Math.max(.12, slack)), shots = []; if (F.length < 7) return null;
    for (const s of F) { this.eyes.frame(s.px, this.w, this.h); shots.push({ t: s.t, L: this.eyes.find(0, 0, this.w, this.h, 256, 8) }); }
    const g = bestArc(shots, { t: f.t0, x: f.x0, y: f.y0, d: f.d, slack }); if (g) for (const s of F) { this.eyes.frame(s.px, this.w, this.h); const o = g.L.find(o => o.t === s.t); if (o) Object.assign(o, this.eyes.read(o.x, o.y, Math.sqrt(o.d * f.d)), { v: 99 }); }
    return g;
  }

  /** La pièce a quitté sa place sans qu'on voie de départ : un lancer trop brusque ? On relit la dernière seconde. */
  lost(a) {
    const f = { t0: a.t, x0: a.x, y0: a.y, d: a.d, start: a.start, lean: a.lean, obs: [], redo: true }, g = this.replay(f, .4); if (!g || g.score < 5 || g.n < 7) return;
    f.top = Math.min(...g.L.map(o => o.y)); f.tTop = g.L.find(o => o.y === f.top).t; if ((f.y0 - f.top) / f.d < 1.5 || g.L.at(-1).t - g.L[0].t < .15) return; if (this.state === 'caught') this.finish(null); this.announce(f, g);
  }
  /** Dernière place où la pièce était tranquille. */
  settle(o, t) {
    const a = this.rest, c = this.c; if (a && Math.hypot(o.x - a.x, o.y - a.y) < c.d * .8) { a.n++; a.x = o.x; a.y = o.y; a.t = t; a.tried = false; a.d = c.d; a.start = this.start; a.lean = a.lean * .8 + o.tilt * .2; }
    else if (!a || a.tried || a.n < 6) this.rest = { n: 1, x: o.x, y: o.y, t, d: c.d, start: this.start, lean: o.tilt };
  }

  /** Pas encore de pièce : on regarde toute l'image, tantôt fin, tantôt gros. */
  search(t) {
    const fl = this.flight, long = Math.max(this.w, this.h), out = []; const L = this.eyes.find(0, 0, this.w, this.h, 256, 4); if (!fl) L.push(...this.eyes.find(0, 0, this.w, this.h, 112, 3));
    for (const q of L) {
      if (q.s < (fl ? -1.2 : -.5) || q.d > long * .75 || (!fl && q.d < long * .046)) continue; let bias = 0;
      if (fl) { const k = Math.abs(Math.log(q.d / fl.d)); if (k > .5) continue; bias = -3 * k; }
      const r = this.judge(q, bias); if (r.coin > (fl ? -.5 : .9)) out.push(r);
    }
    out.sort((a, b) => b.score - a.score); const b = out[0]; if (!b) return null;
    if (fl) { this.lock(b, t); return b; }
    this.hits = this.hits.filter(k => t - k.t < .35 && Math.hypot(k.x - b.x, k.y - b.y) < b.d * 1.2 && Math.abs(Math.log(k.d / b.d)) < .4); this.hits.push({ ...b, t });
    if (this.hits.length < 3) return null; this.hits = []; this.lock(b, t); return b;
  }
  lock(b, t) { this.c = { x: b.x, y: b.y, d: b.d, vx: 0, vy: 0, t, trust: 1, sureness: 0, fresh: true }; }

  /** Pièce connue : petite fenêtre là où elle devrait être, puis toute l'image si besoin. */
  follow(t) {
    const c = this.c, dt = t - c.t, air = this.flight?.q, [px, py] = air ? air.at(t) : [c.x + c.vx * dt, c.y + c.vy * dt], long = Math.max(this.w, this.h), big = c.d * 4.6 > long, W = c.d * 4.6, whole = px => this.eyes.find(0, 0, this.w, this.h, px, 4), pick = (L, far) => {
      let best = null;
      for (const q of L) {
        const k = Math.abs(Math.log(q.d / c.d)), e = Math.min(Math.hypot(q.x - px, q.y - py), Math.hypot(q.x - c.x, q.y - c.y) + c.d * .3) / c.d; if (q.s < (this.flight ? -2.4 : -1.8) || k > .55) continue;
        const r = this.judge(q, -2.5 * k - e * (far ? .25 : .5)); if (r.coin < (this.flight && !far ? -4.5 : -1.5) || r.score < (far ? 1.5 : this.flight ? -5 : -1)) continue; if (!best || r.score > best.score) best = r;
      }
      return best;
    };
    return pick(big ? whole(Math.max(64, Math.round(28 / c.d * long / 8) * 8)) : this.eyes.find(px - W / 2, py - W / 2, W, W, 128, 3), false) || (this.state === 'hold' && this.tick % 2 ? null : pick(whole(big ? 112 : 256), true));
  }

  see(o, t) {
    const c = this.c, dt = Math.max(1e-3, t - c.t); let v = 0;
    if (!c.fresh) { const vx = (o.x - c.x) / dt, vy = (o.y - c.y) / dt; v = Math.hypot(vx, vy) / c.d; c.vx = c.vx * .25 + vx * .75; c.vy = c.vy * .25 + vy * .75; }
    c.fresh = false; c.d *= (o.d / c.d) ** (this.state === 'flight' ? .15 : .35); c.x = o.x; c.y = o.y; c.t = t; c.trust = c.trust * .85 + (o.coin > 0 ? .15 : 0); c.sureness = c.sureness * .9 + clip(o.coin, 5) * .1; c.face = o.face; c.tilt = o.tilt; c.two = (c.two ?? o.two) * .9 + o.two * .1; c.v = v;
    const k = { t, x: o.x, y: o.y, face: o.face, tilt: o.tilt, lum: o.lum, v, up: -c.vy / c.d }; this.log.push(k); while (this.log[0].t < t - 2.5) this.log.shift();
    if (this.state === 'search') { this.state = 'hold'; this.start = 0; }
    if (this.state === 'flight') return this.fly(k);
    if (c.trust < .35 || (this.state === 'hold' && c.d < Math.max(this.w, this.h) * .034)) { this.drop(); return; }
    // départ : deux images de suite rapides et vers le haut
    const p = this.log.at(-2);
    if (p && v > LAUNCH && k.up > v * .35 && p.v > LAUNCH * .55 && p.up > 0) return this.launch();
    if (v < STILL * 1.5) {
      const e = clip(o.face, 4) * o.tilt; this.start = clip(this.start * .9 + e * .35, 6); if (o.coin > 0) this.settle(o, t);
      if (this.state === 'caught' && t - this.call.t > .12) { this.sum += e; this.nsum++; if (this.nsum >= 6 && Math.abs(this.sum) > 7 && Math.abs(this.sum) > this.nsum * .7) this.reveal(this.sum > 0 ? 'pile' : 'face'); else if (this.nsum > 25) { this.sum *= .5; this.nsum = 8; } }
    }
  }

  launch() {
    let i = this.log.length - 1; while (i > 0 && this.log[i].v > STILL && this.log[i].t > this.t - .3) i--;
    const a = this.log[i], still = this.log.slice(Math.max(0, i - 6), i + 1).filter(o => o.v < STILL).map(o => o.tilt).sort((p, q) => p - q), lean = still.length > 2 ? still[still.length >> 1] : null; if (this.state === 'caught') this.finish(null);
    this.state = 'flight'; this.flight = { t0: a.t, x0: a.x, y0: a.y, d: this.c.d, start: this.start, lean, obs: this.log.slice(i + 1), top: Infinity, vmax: 0, slow: 0, n: 0 }; this.call = null; for (const o of this.flight.obs) this.gauge(o);
  }
  gauge(o) { const f = this.flight; if (o.y < f.top) { f.top = o.y; f.tTop = o.t; } f.vmax = Math.max(f.vmax, o.v); }

  fly(o) {
    const f = this.flight; f.obs.push(o); this.gauge(o); if (f.obs.length > 4) { const g = arc(f.obs.slice(-14)); f.q = g && f.obs.slice(-5).every(k => off(g, k, f.d) < .5) ? g : null; } const down = o.t > f.tTop + .03;
    // rattrapée : elle redescendait vite et elle s'arrête net
    const quick = f.obs.slice(-5).some(q => q.v > LAUNCH * .8 && q.t > f.tTop) && o.y - f.top > f.d * 1.3;
    if (down && o.v < Math.max(STILL, f.vmax * .16) && (quick || f.slow)) { if (!f.slow) f.rest = o; f.slow++; if (o.t - f.rest.t > .03 || f.slow > 2) return this.land(f.rest.t, f.rest); } else f.slow = 0;
    if (o.t - f.t0 > 1.8) return this.land(o.t);
    if (down && ++f.n % 6 === 1 && f.obs.length > 5) f.guess = fitSpin(f.obs, f.t0, f.start, Math.max(o.t, f.tTop * 2 - f.t0), f.lean);
  }

  miss(t) {
    const c = this.c, f = this.flight;
    if (f) {
      if (c && t - c.t > .05) this.c = null; const last = f.obs.at(-1), t1 = last?.t ?? f.t0, down = t1 > f.tTop + .03; if (down ? t - t1 > .14 : t - t1 > .9) this.land(t1 + (down ? .015 : 0)); return;
    }
    if (c) {
      // partie d'un coup : trop vite pour deux images nettes
      if (this.state !== 'search' && t - c.t > .05 && this.log.at(-1)?.v > LAUNCH && this.log.at(-1).up > LAUNCH * .5) { this.launch(); this.c = null; return; }
      if (t - c.t > .4) this.drop();
    }
  }
  drop() { this.c = null; this.hits = []; this.log = []; if (this.state === 'hold') { this.state = 'search'; this.start = 0; } }

  /** Fin du vol. rest : endroit où la pièce s'est arrêtée, si on l'a vu. */
  land(end, rest) {
    const f = this.flight; this.flight = null; const rise = (f.y0 - f.top) / f.d, back = () => { this.state = this.c ? 'hold' : 'search'; };
    if (end - f.t0 < .13 || rise < 1.5) return back();  // simple geste, pas un lancer
    const all = f.obs.filter(o => !rest || o.t <= rest.t); let g = flightOnly(all, f.d); const span = this.film.filter(s => s.t > f.t0 && s.t <= end).length;
    if (!g || g.n < span * .55) { const r = this.replay(f); if (r && (!g || r.n > g.n * 1.3)) { g = r; f.top = Math.min(...r.L.map(o => o.y)); f.tTop = r.L.find(o => o.y === f.top).t; f.redo = true; } }
    if (!g || g.L.at(-1).t - g.L[0].t < .1) return back();
    this.announce(f, g);
  }

  announce(f, g) {
    // La cloche donne l'instant exact du départ et de la réception, plus fin que l'écart entre deux images.
    let obs = g.L, q = g.q; const step = (i) => { const [x, y] = q.at(obs.at(i).t), [X, Y] = q.at(obs.at(i - 1).t); return Math.hypot(obs.at(i).x - obs.at(i - 1).x, obs.at(i).y - obs.at(i - 1).y) / Math.hypot(x - X, y - Y); }; let still = null;
    while (obs.length > 5 && obs.at(-1).t > f.tTop + .05 && step(-1) < .72) { still = obs.at(-1); obs = obs.slice(0, -1); q = arc(obs) || q; }  // déjà dans la main
    const a = obs[0].t, z = obs.at(-1).t, after = still || f.obs.find(o => o.t > z && o.v < STILL * 1.5 && o.t < z + .25), hand = after ? after.y : f.y0, u = q.when(f.y0, -1), v = q.when(hand, 1);
    const t0 = u === null ? Math.max(f.t0, a - .02) : Math.min(a, Math.max(u, a - .1)), t1 = v === null ? z + .012 : Math.max(z - .004, Math.min(v, after ? after.t : z + .35)); // entre la dernière image en l'air et la première dans la main
    const s = fitSpin(obs, t0, f.start, t1, f.lean); this.call = { t: t1, p: s.p, face: s.p > .5 ? 'pile' : 'face', sure: Math.max(s.p, 1 - s.p), hz: s.hz, turns: s.turns, redo: !!f.redo, start: f.start, lean: f.lean, obs, t0, at: s.at, time: t1 - t0 };
    this.state = 'caught'; this.real = null; this.sum = 0; this.nsum = 0; this.start = 0; this.rest = null;
  }
  reveal(face) { this.finish(face); this.state = 'hold'; this.start = clip(this.sum, 5); this.real = face; }
  finish(face) { if (this.call && !this.call.done) { this.call.done = true; this.call.real = face; this.history.push({ said: this.call.face, sure: this.call.sure, real: face }); } }
}
