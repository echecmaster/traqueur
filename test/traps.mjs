// node traps.mjs vidéo… : vidéos SANS pièce de 1 ou 2 €. Combien de temps le suivi croit-il en voir une, et annonce-t-il des lancers ?
import { play } from './video.mjs'; import { loadEyes } from '../vision.js';
const eyes = await loadEyes(); let N = 0, L = 0, S = 0, C = 0;
for (const f of process.argv.slice(2)) {
  let n = 0, lock = 0, said = 0, call = null, calls = 0; await play(eyes, f, { to: 14, fps: 15 }, T => { n++; if (T.c) lock++; if (T.state === 'hold' && Math.abs(T.start) > 2) said++; if (T.call && T.call !== call) { call = T.call; calls++; } });
  N += n; L += lock; S += said; C += calls; console.log(`${f.split('/').pop()} : cercle posé ${(100 * lock / n).toFixed(0)} %, face annoncée ${(100 * said / n).toFixed(0)} %, faux lancers ${calls}`);
}
console.log(`TOTAL ${N} images : cercle ${(100 * L / N).toFixed(1)} %, face annoncée ${(100 * S / N).toFixed(1)} %, faux lancers ${C}`);
