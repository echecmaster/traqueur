// Vérifie que le lecteur JavaScript donne les mêmes réponses que PyTorch : node test/reader.mjs
import { readFileSync } from 'fs'; import { readLetter } from '../reader.js';
const ref = JSON.parse(readFileSync(new URL('reference.json', import.meta.url))); let ok = 0, worst = 0;
for (const r of ref) { const o = readLetter(r.p.map((p, i) => [i / 30, ...p])); ok += o.ranks[0].name === r.name; worst = Math.max(worst, Math.abs(o.ranks[0].p - Math.max(...r.out)), ...o.pen.map((v, i) => Math.abs(v - r.pen[i]))); }
console.log(`${ok}/${ref.length} lettres justes, écart maximal avec PyTorch ${worst.toFixed(4)}`); if (worst > .05) process.exit(1);
