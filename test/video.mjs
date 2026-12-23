// node video.mjs fichier [début fin] [filtre ffmpeg] [-v] : passe une vraie vidéo dans le suivi. Module réutilisé par real.mjs.
import { spawn, spawnSync } from 'node:child_process'; import { loadEyes } from '../vision.js'; import { Tracker } from '../tracker.js';
export async function play(eyes, file, { from = 0, to = 1e3, vf = '', fps = 0, slow = 1 } = {}, each) {
  const f = `${vf ? vf + ',' : ''}scale=w='min(iw,720)':h=-2:flags=area${fps ? `,fps=${fps}` : ''}`, info = spawnSync('ffmpeg', ['-v', 'info', '-ss', from, '-i', file, '-vf', f, '-frames:v', '1', '-f', 'null', '-']).stderr.toString().split('Output #0')[1], [, w, h] = info.match(/, (\d+)x(\d+)/).map(Number), rate = +info.match(/([\d.]+) fps/)[1];
  const p = spawn('ffmpeg', ['-v', 'error', '-ss', from, '-to', to, '-i', file, '-vf', f, '-pix_fmt', 'rgba', '-f', 'rawvideo', '-']), n = w * h * 4, T = new Tracker(eyes); let i = 0, a = Buffer.alloc(0);
  for await (const b of p.stdout) { a = Buffer.concat([a, b]); while (a.length >= n) { const t = from + i / rate; T.step(a.subarray(0, n), w, h, t / slow); each(T, t, w, h, i); a = a.subarray(n); i++; } }
  return T;
}
if (process.argv[1].endsWith('video.mjs')) {
  const [f, a, b, vf] = process.argv.slice(2).filter(x => x[0] !== '-' || x === '-'), eyes = await loadEyes(); let last = '';
  await play(eyes, f, { from: +(a ?? 0), to: +(b ?? 1e3), vf }, (T, t, w, h) => { const s = `${T.state} ${T.start > 2 ? 'PILE' : T.start < -2 ? 'FACE' : '?'}`; if (s !== last || process.argv.includes('-v')) console.log(t.toFixed(2), s, T.c ? `x=${(T.c.x / w).toFixed(2)} y=${(T.c.y / h).toFixed(2)} d=${(T.c.d / w).toFixed(2)} face=${T.c.face?.toFixed(1)} tilt=${T.c.tilt?.toFixed(2)} v=${T.c.v?.toFixed(0)} ${T.c.two > 0 ? '2€' : '1€'}` : ''); last = s; });
}
