// node toss.mjs reel.mp4 : le vrai lancer du reel (dollar canadien, pas une pièce d'euro), à vitesse réelle puis au ralenti x8.
import { play } from './video.mjs'; import { loadEyes } from '../vision.js';
const eyes = await loadEyes(), vf = 'crop=350:530:5:75', V = process.argv.includes('-v');
for (const o of [{ from: 3.6, to: 6, slow: 1 }, { from: 8, to: 14.5, slow: 7.5 }]) {
  let last = ''; const T = await play(eyes, process.argv[2], { ...o, vf }, (T, t) => { if (T.state !== last || V) console.log(t.toFixed(2), T.state, T.start.toFixed(1), T.c ? `y=${T.c.y | 0} d=${T.c.d | 0} face=${T.c.face?.toFixed(1)} tilt=${T.c.tilt?.toFixed(2)} v=${T.c.v?.toFixed(0)}` : ''); last = T.state; });
  const c = T.call; console.log(c ? `départ ${c.start.toFixed(1)}, dit ${c.face} ${c.sure.toFixed(2)}, ${c.hz.toFixed(1)} tours/s, ${c.turns.toFixed(1)} tours, ${c.time.toFixed(2)} s, ${c.obs.length} images` : 'pas de lancer vu', '| référence du reel : départ pile (tails), 9,6 tours/s, arrivée face (heads)');
}
