import { lockPen, toGray, snap } from './tracker.js';
import { Writer, homography, goodCorners } from './reader.js';
import { DemoCamera } from './demo.js';

const $ = (id) => document.getElementById(id), now = () => performance.now() / 1000;
const PW = 1.5, CORNERS = ['en haut à gauche', 'en haut à droite', 'en bas à droite', 'en bas à gauche'];
const INK = '#1c2f8c', MARGIN = '#d8456b';
const video = document.createElement('video'); video.muted = video.playsInline = true; video.setAttribute('playsinline', '');
const work = document.createElement('canvas'), wg = work.getContext('2d', { willReadFrequently: true });

let state = 'home', src = null, demo = null, stream = null, facing = 'user', pen = null, corners = [], toPage = null, writer = new Writer(), rest = null, since = 0, lastTime = -1, page = null, r = 22, busy = false, warned = false, trailRaw = [], idle = null, idle0 = 0, moved = false, origin = [0, 0], frames = 0;

// ---------- textes ----------
function say(title, text = '', buttons = []) {
  $('title').textContent = title; $('text').textContent = text; $('text').hidden = !text;
  $('actions').replaceChildren(...buttons.map(([label, fn, main]) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; if (main) b.className = 'main'; return b; }));
}
function home() {
  stop(); state = 'home'; $('desk').hidden = true; corners = []; idle = new DemoCamera(); idle0 = now() - 11;
  say('Écris sur une feuille, je devine', 'La caméra ne regarde que le haut de ton stylo, jamais la feuille. Rien ne quitte ton appareil.', [['Utiliser la caméra', camera, true], ['Voir la démo', startDemo]]);
}
function stop() { stream?.getTracks().forEach((t) => t.stop()); stream = src = demo = pen = null; }

// ---------- sources ----------
const media = (mode) => navigator.mediaDevices.getUserMedia({ video: { facingMode: mode, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } });
function showLens() { $('front').setAttribute('aria-pressed', facing === 'user'); $('rear').setAttribute('aria-pressed', facing === 'environment'); $('front').disabled = $('rear').disabled = busy; }
async function camera() {
  if (busy) return; busy = true; showLens(); stop(); $('desk').hidden = true; state = 'open'; let note = '';
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    say('Autorise la caméra', 'Ton navigateur te pose la question.');
    try { stream = await media({ exact: facing }); } // d'abord exactement celle demandée
    catch (e) { if (e.name === 'NotAllowedError') throw e; stream = await media({ ideal: facing }); }
    const got = stream.getVideoTracks()[0].getSettings().facingMode; // absent sur la plupart des ordinateurs
    if (facing === 'environment' && got !== 'environment') { facing = 'user'; note = 'Je ne trouve pas de caméra arrière sur cet appareil, j\'utilise l\'autre. Touche le bout du stylo.'; }
    else if (facing === 'user' && got === 'environment') { facing = 'environment'; note = 'Je ne trouve pas de caméra avant sur cet appareil, j\'utilise l\'autre. Touche le bout du stylo.'; }
    video.srcObject = stream; lastTime = -1; await video.play(); src = video; askTap(note);
  } catch (e) {
    stop(); say('La caméra n\'est pas accessible', e.message === 'unsupported' ? 'Ouvre la page en https dans Chrome ou Safari.' : 'Autorise-la pour ce site dans les réglages du navigateur, puis réessaie.', [['Réessayer', camera, true], ['Voir la démo', startDemo]]);
  } finally { busy = false; showLens(); }
}
for (const [id, mode] of [['front', 'user'], ['rear', 'environment']]) $(id).onclick = () => { if (facing === mode && stream) return; facing = mode; camera(); };
function startDemo() { stop(); demo = new DemoCamera(); src = demo.canvas; askTap(); const [x, y] = demo.cap(0); lock(x, y + 14); demo.t0 = now(); }

// ---------- étapes ----------
function askTap(note) {
  state = 'tap'; pen = null; page = null; $('desk').hidden = true;
  say('Touche le bout du haut de ton stylo', note || 'Cale bien l\'appareil, face à toi. Tiens ton stylo comme pour écrire, son bout visible à l\'image.', [['Accueil', home]]);
}
function lock(x, y) {
  const w = srcW(), h = srcH(), g = grab(0, 0, w, h); r = Math.max(14, Math.round(Math.min(w, h) * .03));
  const s = snap(g, x, y, Math.round(r * .8));
  if (s.strength < 4) return askTap('Je ne distingue rien à cet endroit. Ajoute de la lumière, puis touche le bout du stylo.');
  const found = lockPen(g, s.x, s.y); pen = found.pen; r = pen.r; pen.remember(g); $('desk').hidden = false;
  calibrate(found.twin > .8 ? 'Attention, un autre objet à l\'image ressemble beaucoup à ton stylo. Écarte-le si tu peux. Puis déplace la pointe jusqu\'au coin et ne bouge plus.' : undefined);
}
function calibrate(note) {
  state = 'corners'; corners = []; toPage = null; page = null; rest = null; since = now(); moved = false; origin = [pen.x, pen.y]; erase(); askCorner(note);
}
function askCorner(note) {
  say(`Pose la pointe ${CORNERS[corners.length]}`, note || (corners.length ? 'Ne bouge plus une seconde, comme pour le premier coin.' : 'Imagine sur ta feuille un cadre grand comme une carte postale. Déplace la pointe jusqu\'à ce coin, puis ne bouge plus une seconde.'), demo ? [['Quitter la démo', home]] : [['Rechoisir le stylo', () => askTap()], ['Accueil', home]]);
}
function write() {
  state = 'write'; erase(); warned = false;
  say(demo ? 'Le stylo de la démo écrit un mot' : 'Écris un mot en majuscules', demo ? 'Le site ne voit que le capuchon, comme avec ta caméra.' : 'De gauche à droite dans le cadre, 4 à 6 grandes lettres. Marque une pause d\'une seconde après chaque lettre, sans bouger le téléphone.', demo ? [['Quitter la démo', home]] : [['Refaire le cadre', () => calibrate()], ['Rechoisir le stylo', () => askTap()], ['Accueil', home]]);
}
function erase() { writer.clear(); trailRaw = []; showWord(); }

// ---------- images ----------
const srcW = () => src.videoWidth || src.width, srcH = () => src.videoHeight || src.height;
function grab(x, y, w, h) { if (work.width < w || work.height < h) { work.width = Math.max(work.width, w); work.height = Math.max(work.height, h); } wg.drawImage(src, x, y, w, h, 0, 0, w, h); return toGray(wg.getImageData(0, 0, w, h).data, w, h); }
function track() {
  const W = srcW(), H = srcH(), m = r * 2 + (pen.lost ? 90 + pen.lost * 14 : 60 + Math.hypot(pen.vx, pen.vy) * 2), x = Math.max(0, Math.floor(pen.x - m)), y = Math.max(0, Math.floor(pen.y - m)), w = Math.min(W - x, Math.ceil(2 * m)), h = Math.min(H - y, Math.ceil(2 * m));
  const g = grab(x, y, w, h); g.ox = x; g.oy = y; pen.x -= x; pen.y -= y; const ok = pen.update(g); pen.x += x; pen.y += y;
  if (ok && ++frames % 20 === 0) pen.remember(grab(0, 0, W, H)); return ok;
}
function step(t) {
  if (!src || !pen) return;
  if (demo) { const d = t - demo.t0; demo.draw(d); if (d > demo.end + 1.2 && state === 'write') { state = 'over'; const got = text(); say(got === demo.word ? `Lu : ${got}` : `Lu : ${got || 'rien'}`, `Le stylo avait écrit ${demo.word}.`, [['Essayer avec mon stylo', camera, true], ['Une autre démo', startDemo], ['Accueil', home]]); } }
  else { if (video.readyState < 2 || video.currentTime === lastTime) return; lastTime = video.currentTime; }
  const ok = track();
  if (!ok) {
    if (pen.lost === 12 && state !== 'over') { warned = true; $('text').textContent = 'J\'ai perdu le stylo. Remets son bout à l\'image, je le chercherai. Sinon, choisis-le à nouveau.'; }
    if (pen.lost > 3) rest = null; return;
  }
  if (warned && pen.ok) { warned = false; state === 'write' ? $('text').textContent = 'C\'est bon, je le revois. Continue.' : askCorner(); }
  trailRaw.push([t, pen.x, pen.y]); while (trailRaw.length && trailRaw[0][0] < t - 2) trailRaw.shift();
  if (state === 'corners') return corner(t);
  if (state !== 'write') return;
  let [x, y] = toPage(pen.x, pen.y); if (!(Math.abs(x) < 6 && Math.abs(y) < 6)) return;
  if (page) { const k = Math.min(1, .35 + Math.hypot(x - page[0], y - page[1]) * 14); x = page[0] + (x - page[0]) * k; y = page[1] + (y - page[1]) * k; } // calme les tremblements, laisse passer les gestes
  page = [x, y]; if (writer.push(t, x, y)) showWord();
}
function corner(t) {
  const tol = Math.min(srcW(), srcH()) * .006, far = Math.min(srcW(), srcH()) * .035;
  moved ||= Math.hypot(pen.x - origin[0], pen.y - origin[1]) > far; // sinon l'attente pendant la lecture passerait pour un coin
  if (!rest || Math.hypot(pen.x - rest.x, pen.y - rest.y) > tol) { rest = { x: pen.x, y: pen.y, n: 1 }; since = t; return; }
  rest.x += (pen.x - rest.x) / ++rest.n; rest.y += (pen.y - rest.y) / rest.n;
  const last = corners[corners.length - 1]; if (!moved || t - since < (last ? .7 : 1.2) || (last && Math.hypot(rest.x - last[0], rest.y - last[1]) < far)) return;
  corners.push([rest.x, rest.y]); navigator.vibrate?.(40); rest = null;
  if (corners.length < 4) return askCorner();
  if (!goodCorners(corners, far)) return calibrate('Le cadre est trop petit ou déformé à l\'image. Rapproche ou surélève le téléphone, puis recommence, plus grand.');
  toPage = homography(corners, PW, 1); write();
}

// ---------- lettres ----------
const text = () => writer.letters.filter((l) => l.space || !l.move).map((l) => l.space ? ' ' : l.ranks[l.pick].name).join('');
function showWord() {
  $('word').replaceChildren(...writer.letters.filter((l) => l.space || !l.move).map((l) => {
    if (l.space) return document.createElement('i');
    const b = document.createElement('button'), c = l.ranks[l.pick]; b.textContent = c.name; if (l.pick === 0 && c.p < .6) b.className = 'unsure';
    b.title = 'Toucher pour corriger'; b.setAttribute('aria-label', `${c.name}, toucher pour essayer ${l.ranks[(l.pick + 1) % 4].name}`); b.onclick = () => { l.pick = (l.pick + 1) % 4; showWord(); }; return b;
  }));
  $('hint').textContent = text().trim() ? 'Une lettre est fausse ? Touche-la pour voir l\'idée suivante.' : 'Les lettres apparaîtront ici.';
}
$('space').onclick = () => { writer.letters.push({ space: true }); showWord(); };
$('undo').onclick = () => { let l; do l = writer.letters.pop(); while (l?.move); showWord(); };
$('clear').onclick = erase;

// ---------- dessin ----------
const view = { k: 1, x: 0, y: 0, flip: false };
function fit(c) { const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return [c.getContext('2d'), w, h, d]; }
function paintCam() {
  const [g, w, h, d] = fit($('cam')); g.clearRect(0, 0, w, h);
  if (!src || !srcW()) { if (state !== 'home') return; const t = now() - idle0; if (t > idle.end) idle0 = now() - 11; idle.draw(t); const k = Math.max(w / 960, h / 720); g.drawImage(idle.canvas, Math.max(w - 960 * k, Math.min(0, w / 2 - idle.cap(t)[0] * k)), Math.max(h - 720 * k, Math.min(0, h * .3 - 260 * k)), 960 * k, 720 * k); return; }
  const k = Math.max(w / srcW(), h / srcH()), flip = !demo && facing === 'user'; let x = (w - srcW() * k) / 2, y = (h - srcH() * k) / 2;
  if (pen) y = Math.max(h - srcH() * k, Math.min(0, h * .4 - pen.y * k)); // garde le stylo bien visible
  Object.assign(view, { k, x, y, flip, d }); g.save(); if (flip) { g.translate(w, 0); g.scale(-1, 1); } g.drawImage(src, x, y, srcW() * k, srcH() * k);
  const P = (a, b) => [x + a * k, y + b * k];
  if (corners.length && (state === 'corners' || state === 'write')) { g.strokeStyle = g.fillStyle = '#fff'; g.lineWidth = 2 * d; g.beginPath(); corners.forEach((c, i) => g[i ? 'lineTo' : 'moveTo'](...P(...c))); if (corners.length === 4) g.closePath(); g.stroke(); for (const c of corners) { g.beginPath(); g.arc(...P(...c), 4 * d, 0, 7); g.fill(); } }
  if (pen) {
    const [a, b] = P(pen.x, pen.y); g.strokeStyle = pen.lost > 3 ? MARGIN : '#fff'; g.lineWidth = 3 * d; g.beginPath(); g.arc(a, b, 20 * d, 0, 7); g.stroke();
    if (state === 'corners' && rest && moved) { g.strokeStyle = MARGIN; g.lineWidth = 6 * d; g.beginPath(); g.arc(a, b, 20 * d, -Math.PI / 2, -Math.PI / 2 + Math.min(1, (now() - since) / (corners.length ? .7 : 1.2)) * Math.PI * 2); g.stroke(); }
  }
  g.restore();
}
function paintDesk() {
  if ($('desk').hidden || !pen) return; const flip = view.flip;
  { const c = $('zoom'), g = c.getContext('2d'), s = r * 5, h = s * .75; g.save(); g.fillStyle = '#262a35'; g.fillRect(0, 0, 360, 270); if (flip) { g.translate(360, 0); g.scale(-1, 1); } g.drawImage(src, pen.x - s / 2, pen.y - h / 2, s, h, 0, 0, 360, 270); g.strokeStyle = pen.lost > 3 ? MARGIN : '#fff'; g.lineWidth = 2; g.strokeRect(180 - 72, 135 - 72, 144, 144); g.beginPath(); g.moveTo(180, 121); g.lineTo(180, 149); g.moveTo(166, 135); g.lineTo(194, 135); g.stroke(); g.restore(); }
  { const [g, w, h, d] = fit($('path')); g.clearRect(0, 0, w, h); const T = trailRaw; if (T.length > 2) {
    const X = T.map((p) => flip ? -p[1] : p[1]), Y = T.map((p) => p[2]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), k = Math.min(w * .8 / Math.max(x1 - x0, r), h * .8 / Math.max(y1 - y0, r)), t = T[T.length - 1][0]; g.lineWidth = 2 * d; g.lineCap = 'round'; g.strokeStyle = INK;
    const at = (i) => [w / 2 + (X[i] - (x0 + x1) / 2) * k, h / 2 + (Y[i] - (y0 + y1) / 2) * k];
    for (let i = 1; i < T.length; i++) { g.globalAlpha = Math.max(.08, 1 - (t - T[i][0]) / 2); g.beginPath(); g.moveTo(...at(i - 1)); g.lineTo(...at(i)); g.stroke(); } g.globalAlpha = 1; g.fillStyle = MARGIN; g.beginPath(); g.arc(...at(T.length - 1), 4 * d, 0, 7); g.fill(); } }
  paintInk();
}
function paintInk() {
  const [g, w, h, d] = fit($('ink')); g.clearRect(0, 0, w, h); const row = h / 5;
  g.lineWidth = d; for (let i = 1; i < 20; i++) { g.strokeStyle = i % 4 ? '#e6e8f4' : '#b9b3dd'; g.beginPath(); g.moveTo(0, i * row / 4); g.lineTo(w, i * row / 4); g.stroke(); } g.strokeStyle = MARGIN; g.beginPath(); g.moveTo(24 * d, 0); g.lineTo(24 * d, h); g.stroke(); // réglure Seyès
  let x0 = 0, x1 = PW, y0 = 0, y1 = 1; for (const l of writer.letters) if (!l.space && !l.move) { x0 = Math.min(x0, ...l.x); x1 = Math.max(x1, ...l.x); y0 = Math.min(y0, ...l.y); y1 = Math.max(y1, ...l.y); }
  const k = Math.min((w - 44 * d) / (x1 - x0), (h - 16 * d) / (y1 - y0)), ox = 34 * d - x0 * k, oy = (h - (y1 - y0) * k) / 2 - y0 * k, P = (x, y) => [ox + x * k, oy + y * k], moves = $('moves').checked;
  g.lineCap = g.lineJoin = 'round';
  for (const l of writer.letters) { if (l.space) continue; for (let i = 1; i < l.x.length; i++) { const down = !l.move && l.pen[i] > .5 && l.pen[i - 1] > .5; if (!down && !moves) continue; g.strokeStyle = down ? INK : '#efb6c5'; g.lineWidth = (down ? 3.2 : 1.5) * d; g.beginPath(); g.moveTo(...P(l.x[i - 1], l.y[i - 1])); g.lineTo(...P(l.x[i], l.y[i])); g.stroke(); } }
  if (state === 'write' && writer.pts.length > 1) { g.strokeStyle = '#8d9ad0'; g.lineWidth = 2 * d; g.beginPath(); writer.pts.forEach((p, i) => g[i ? 'lineTo' : 'moveTo'](...P(p[1], p[2]))); g.stroke(); }
}
$('cam').addEventListener('click', (e) => {
  if (state !== 'tap' || !src || !srcW()) return; const b = $('cam').getBoundingClientRect(); let x = (e.clientX - b.left) * view.d; if (view.flip) x = $('cam').width - x;
  lock((x - view.x) / view.k, ((e.clientY - b.top) * view.d - view.y) / view.k);
});
function loop() { requestAnimationFrame(loop); step(now()); document.querySelector('.scene').classList.toggle('tap', state === 'tap'); paintCam(); paintDesk(); }
showWord(); home(); loop();
