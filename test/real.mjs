// node real.mjs DOSSIER_VIDEOS : vraies vidéos de pièces de 2 € retournées à la main, faces notées à l'œil. Part des images où la face lue est la bonne.
import { play } from './video.mjs'; import { loadEyes } from '../vision.js';
const D = process.argv[2] + '/', half = 'crop=iw:ih*0.48:0:0', low = 'crop=iw:ih*0.48:0:ih*0.52', only = process.argv[3];
const SET = [
  ['De2MKWmymUM', 0, 2.9, 1], ['De2MKWmymUM', 5.6, 9.5, -1], ['Df4TQvEIeHB', 0, 6.4, 1], ['Df4TQvEIeHB', 11.6, 13.9, -1], ['DgAzqyiNLJ4', 0, 1.2, 1], ['DgAzqyiNLJ4', 4, 9.2, -1], ['Ddf6umMKuk1', 2.8, 4.1, 1], ['Ddf6umMKuk1', 5, 5.7, -1],
  ['DdHkJdljFh_', 5, 9, -1, half], ['DdHkJdljFh_', 5, 9, -1, low], ['DdHkJdljFh_', 36.2, 39, 1, half], ['DdHkJdljFh_', 36.2, 39, 1, low]];
const eyes = await loadEyes(); let G = 0, B = 0, N = 0;
for (const [f, from, to, want, vf] of SET) {
  if (only && !f.startsWith(only)) continue; let n = 0, seen = 0, good = 0, bad = 0, two = 0; await play(eyes, `${D}${f}.mp4`, { from, to, vf }, T => { n++; if (T.c?.t === T.t) { seen++; two += T.c.two > 0; } if (T.start * want > 2) good++; else if (T.start * want < -2) bad++; });
  G += good; B += bad; N += n; console.log(`${f} ${want > 0 ? 'pile' : 'face'} ${from}-${to}s : suivie ${(100 * seen / n) | 0} %, bonne face ${(100 * good / n) | 0} %, mauvaise ${(100 * bad / n) | 0} %, dite 2 € ${(100 * two / (seen || 1)) | 0} %`);
}
console.log(`TOTAL bonne ${(100 * G / N).toFixed(1)} %, mauvaise ${(100 * B / N).toFixed(1)} %, pas encore dit ${(100 * (N - G - B) / N).toFixed(1)} %`);
