// node sum.mjs fichiers… : résume les lignes JSON de flips.mjs.
import fs from 'node:fs'; const R = []; let ms = 0, k = 0;
for (const f of process.argv.slice(2)) for (const l of fs.readFileSync(f, 'utf8').split('\n')) if (l.startsWith('JSON')) { const j = JSON.parse(l.slice(4)); R.push(...j.R); ms += j.ms; k++; }
const pc = (a, b) => b ? `${(100 * a / b).toFixed(0)} % (${a}/${b})` : '-';
for (const fps of [30, 60]) {
  const A = R.filter(r => r.fps === fps), C = A.filter(r => r.call), ok = r => r.call === r.land, sure = r => Math.max(r.p, 1 - r.p), n = (L) => L.filter(ok).length, S = C.filter(r => sure(r) >= .8), flat = C.filter(r => r.nz > .3), st = A.filter(r => Math.abs(r.s) > 2), kn = C.filter(r => Math.abs(r.s) > 2), rd = A.filter(r => r.real);
  if (A.length) console.log(`${fps} i/s, ${A.length} lancers : détectés ${pc(C.length, A.length)}, annonce juste ${pc(n(C), C.length)}, à plat ${pc(n(flat), flat.length)}, départ connu ${pc(n(kn), kn.length)}, sûrs ≥80 % ${pc(n(S), S.length)}, vitesse à ±0,6 ${pc(C.filter(r => Math.abs(r.chz - r.hz) < .6).length, C.length)}, départ lu ${pc(st.filter(r => (r.s > 0) === (r.start === 'pile')).length, st.length)}, main lue ${pc(rd.filter(r => r.real === r.land).length, rd.length)}, suivi ${(100 * A.reduce((s, r) => s + r.seen, 0) / A.length).toFixed(0)} %`);
}
console.log(`${(ms / k).toFixed(1)} ms par image`);
