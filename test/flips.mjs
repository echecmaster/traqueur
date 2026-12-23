// python flips.py 1 10 60 | node flips.mjs : passe des lancers simulés dans le vrai suivi et compare.
import { loadEyes } from '../vision.js'; import { Tracker } from '../tracker.js';
const eyes = await loadEyes(), it = process.stdin[Symbol.asyncIterator](), V = process.argv.includes('-v'); let buf = [], len = 0;
async function need(n) { while (len < n) { const { value, done } = await it.next(); if (done) return false; buf.push(value); len += value.length; } return true; }
async function take(n) { if (!await need(n)) return null; const a = buf.length === 1 ? buf[0] : Buffer.concat(buf); buf = [a.subarray(n)]; len -= n; return a.subarray(0, n); }
async function line() { let n = 1, a; for (;;) { if (!await need(n)) return null; a = buf.length === 1 ? buf[0] : Buffer.concat(buf); buf = [a]; const i = a.indexOf(10); if (i >= 0) return JSON.parse((await take(i + 1)).toString()); n = len + 1; } }
const R = []; let ms = 0, fr = 0; const dump = process.argv.includes('-d') ? process.argv[process.argv.indexOf('-d') + 1] : null, D = [];
for (let m; m = await line();) {
  const T = new Tracker(eyes); let start = null, call = null, real = null, off = 0, vis = 0, hit = 0;
  for (let i = 0; i < m.n; i++) { const px = await take(m.w * m.h * 4), t = i / m.fps, q = performance.now(); T.step(px, m.w, m.h, t); ms += performance.now() - q; fr++; if (T.state === 'hold' && t < m.t0) start = T.start; if (T.call && !call) call = T.call; if (T.real && !real) real = T.real; if (t > m.t0 && t < m.t1) { vis++; if (T.c?.t === t) hit++; } }
  const r = { ...m, ts: 0, s: start, call: call?.face, p: call?.p, chz: call?.hz, dt: call && call.t - m.t1, d0: call && call.t0 - m.t0, real, seen: hit / vis, nobs: call?.obs.length }; R.push(r);
  if (dump && call) D.push({ ...m, start0: m.start, call: { t: call.t, t0: call.t0, start: call.start, lean: call.lean, obs: call.obs } });
  if (V) console.log(`${m.start}->${m.land} ${m.hz.toFixed(1)} Hz |n|=${m.nz.toFixed(2)} d=${m.d | 0}  départ ${start?.toFixed(1)}  dit ${r.call ?? '-'} ${r.p?.toFixed(2)} (${r.chz?.toFixed(1)} Hz, départ ${r.d0?.toFixed(3)}, fin ${r.dt?.toFixed(3)})  lu ${real}  suivi ${(r.seen * 100) | 0} %`);
}
if (dump) (await import('node:fs')).writeFileSync(dump, JSON.stringify(D));
console.log('JSON' + JSON.stringify({ ms: ms / fr, R: R.map(({ ts, start, land, hz, nz, s, call, p, chz, dt, real, seen, fps }) => ({ start, land, hz, nz, s, call, p, chz, dt, real, seen, fps })) }));
