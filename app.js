import { loadEyes } from './vision.js';
import { Tracker } from './tracker.js';
import { DemoCamera } from './demo.js';

const $ = id => document.getElementById(id), NAME = { pile: 'PILE', face: 'FACE' }, LONG = 720;
const video = document.createElement('video'); video.muted = video.playsInline = true; video.setAttribute('playsinline', '');
const work = document.createElement('canvas'), wg = work.getContext('2d', { willReadFrequently: true });
let eyes = null, tracker = null, mode = 'home', stream = null, facing = 'environment', busy = false, demo = null, idle = null, url = null, turn = 0, shown = '', rate = 30, lastT = 0;

// ---------- textes ----------
function say(title, text = '', buttons = null) {
  const key = title + text; if (key !== shown) { shown = key; $('title').textContent = title; $('text').textContent = text; $('text').hidden = !text; }
  if (buttons) $('actions').replaceChildren(...buttons.map(([label, fn, main]) => { const b = document.createElement('button'); b.textContent = label; b.onclick = fn; if (main) b.className = 'main'; return b; }));
}
const pick = () => $('file').click(), quit = () => [['Accueil', home], ['Analyser une vidéo', pick]];
function home() {
  stop(); mode = 'home'; idle ||= new DemoCamera(); $('chart').hidden = $('score').hidden = true;
  say('Lance une pièce, je dis pile ou face', 'Pièce de 1 € ou 2 €. Je la trouve tout seul et je compte ses tours en l\'air. Rien ne quitte ton appareil.', [['Utiliser la caméra', camera, true], ['Voir la démo', startDemo], ['Analyser une vidéo', pick]]);
}
function stop() { turn++; stream?.getTracks().forEach(t => t.stop()); stream = demo = null; video.pause(); video.srcObject = null; video.removeAttribute('src'); if (url) URL.revokeObjectURL(url); url = null; }
function begin(m) { mode = m; tracker = new Tracker(eyes); shown = ''; $('chart').hidden = $('score').hidden = true; }

// ---------- sources ----------
const media = m => navigator.mediaDevices.getUserMedia({ video: { facingMode: m, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } });
function showLens() { $('front').setAttribute('aria-pressed', facing === 'user'); $('rear').setAttribute('aria-pressed', facing === 'environment'); $('front').disabled = $('rear').disabled = busy; }
async function camera() {
  if (busy) return; busy = true; showLens(); stop(); mode = 'open'; let note = '';
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    say('Autorise la caméra', 'Ton navigateur te pose la question.', []); await ready;
    try { stream = await media({ exact: facing }); } catch (e) { if (e.name === 'NotAllowedError') throw e; stream = await media({ ideal: facing }); }
    const got = stream.getVideoTracks()[0].getSettings().facingMode; // absent sur la plupart des ordinateurs
    if (facing === 'environment' && got !== 'environment') { facing = 'user'; note = 'arrière'; } else if (facing === 'user' && got === 'environment') { facing = 'environment'; note = 'avant'; }
    video.srcObject = stream; await video.play(); begin('camera'); if (note) $('text').dataset.note = `Pas de caméra ${note} sur cet appareil, j'utilise l'autre. `; else delete $('text').dataset.note;
    say('', '', quit()); pump(turn);
  } catch (e) {
    stop(); mode = 'error'; say('La caméra n\'est pas accessible', e.message === 'unsupported' ? 'Ouvre la page en https dans Chrome ou Safari.' : 'Autorise-la pour ce site dans les réglages du navigateur, puis réessaie.', [['Réessayer', camera, true], ['Voir la démo', startDemo], ['Analyser une vidéo', pick]]);
  } finally { busy = false; showLens(); }
}
for (const [id, m] of [['front', 'user'], ['rear', 'environment']]) $(id).onclick = () => { if (facing === m && stream) return; facing = m; camera(); };
async function startDemo() { stop(); await ready; begin('demo'); delete $('text').dataset.note; demo = new DemoCamera(); say('', '', [['Essayer avec ma pièce', camera, true], ['Accueil', home]]); }
$('file').onchange = async () => {
  const f = $('file').files[0]; $('file').value = ''; if (!f) return; stop(); await ready; begin('file'); delete $('text').dataset.note; url = URL.createObjectURL(f); video.src = url;
  try { await video.play(); say('', '', [['Revoir la vidéo', () => { begin('file'); say('', '', null); video.currentTime = 0; video.play(); pump(++turn); }], ['Utiliser la caméra', camera, true], ['Accueil', home]]); pump(turn); }
  catch { mode = 'error'; say('Je n\'arrive pas à lire cette vidéo', 'Essaie un fichier MP4 filmé avec ton téléphone.', [['Choisir une autre vidéo', pick, true], ['Accueil', home]]); }
};

// ---------- analyse ----------
function analyse(src, w, h, t) {
  const k = Math.min(1, LONG / Math.max(w, h)), W = Math.round(w * k), H = Math.round(h * k); if (work.width !== W || work.height !== H) { work.width = W; work.height = H; }
  wg.drawImage(src, 0, 0, W, H); tracker.step(wg.getImageData(0, 0, W, H).data, W, H, t); if (lastT && t > lastT) rate += (1 / Math.max(.004, t - lastT) - rate) * .05; lastT = t; tell();
}
function pump(id) {
  const go = t => { if (id !== turn) return; if (video.videoWidth && (t !== lastT)) analyse(video, video.videoWidth, video.videoHeight, t); next(); };
  const next = () => { if (id !== turn) return; if (video.requestVideoFrameCallback) video.requestVideoFrameCallback((n, m) => go(mode === 'file' ? m.mediaTime : (m.captureTime ?? n) / 1000)); else requestAnimationFrame(() => go(mode === 'file' ? video.currentTime : performance.now() / 1000)); };
  lastT = 0; rate = 30; next();
}
// Une chose ronde et brillante n'est pas encore une pièce : cercle pointillé tant que la face n'est pas lue.
const sureOf = T => T.state !== 'hold' || Math.abs(T.start) > 2 || T.real, maybe = T => T.c.sureness > 2.5;
function tell() {
  const T = tracker, note = $('text').dataset.note || '', pct = p => `${Math.min(99, Math.round(p * 100))} %`;
  if (T.state === 'search') say(T.history.length ? 'À toi de relancer' : 'Montre-moi une pièce', note + 'Tiens-la bien visible, dans une bonne lumière. Je la trouve tout seul.');
  else if (T.state === 'hold') {
    const s = Math.abs(T.start) > 2 ? (T.start > 0 ? 'pile' : 'face') : null, l = T.history.at(-1);
    if (T.real && l?.real === T.real) say(`C'est bien ${NAME[T.real]}${l.said === l.real ? '' : ', je me suis trompé'}`, l.said === l.real ? 'Relance quand tu veux.' : `J'avais annoncé ${l.said}. Relance quand tu veux.`);
    else if (s) say(`Départ : ${NAME[s]}`, note + 'Lance-la bien droit et rattrape-la à plat dans ta main, sans sortir de l\'image.'); else if (maybe(T)) say('Je lis la face', note + 'Garde-la une seconde, un côté vers la caméra.'); else say('Montre-moi une pièce', note + 'Tiens-la bien visible, dans une bonne lumière. Je la trouve tout seul.');
  } else if (T.state === 'flight') { T.real = null; const g = T.flight.guess; say(g ? `Ça part vers ${NAME[g.p > .5 ? 'pile' : 'face']}` : 'Elle tourne…', 'Je compte les tours.'); }
  else if (T.state === 'caught') { const c = T.call; say(c.sure < .6 ? `${NAME[c.face]}, sans certitude` : NAME[c.face], c.sure < .6 ? 'Elle tournait trop vite pour ta caméra. Ouvre la main, je vérifie.' : `Sûr à ${pct(c.sure)}. Ouvre la main, je vérifie.`); }
  if (T.call && T.call !== $('chart').call) { const c = T.call; $('chart').call = c; $('chart').hidden = false; $('facts').textContent = `${c.turns.toFixed(1).replace('.', ',')} tours en ${c.time.toFixed(2).replace('.', ',')} s, vus sur ${c.obs.length} images`; navigator.vibrate?.(60); drawSpin(c); }
  const n = T.history.length; if (n !== $('score').n) { $('score').n = n; const K = T.history.filter(x => x.real), good = K.filter(x => x.real === x.said).length; $('score').hidden = !K.length; const ol = document.createElement('ol'); ol.append(...K.slice(-8).map(x => { const li = document.createElement('li'); li.className = x.said === x.real ? 'ok' : 'no'; li.textContent = x.said; return li; })); $('score').replaceChildren(`${good} bonne${good > 1 ? 's' : ''} annonce${good > 1 ? 's' : ''} sur ${K.length}`, ol); }
}

// ---------- dessin ----------
function fit(c) { const d = Math.min(devicePixelRatio || 1, 2), w = Math.round(c.clientWidth * d), h = Math.round(c.clientHeight * d); if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } return [c.getContext('2d'), w, h, d]; }
function drawSpin(c) {
  const [g, w, h, d] = fit($('spin')), L = 44 * d, X = t => L + (t - c.t0) / c.time * (w - L - 14 * d), Y = v => h / 2 - v * (h / 2 - 12 * d); g.clearRect(0, 0, w, h);
  g.font = `${13 * d}px "Gill Sans","Trebuchet MS",sans-serif`; g.fillStyle = '#a9bfbd'; g.textBaseline = 'middle'; g.fillText('pile', 9 * d, Y(.75)); g.fillText('face', 9 * d, Y(-.75)); g.strokeStyle = '#2b5557'; g.lineWidth = d; g.beginPath(); g.moveTo(L, h / 2); g.lineTo(w, h / 2); g.stroke();
  g.strokeStyle = '#d9b25f'; g.lineWidth = 2.5 * d; g.lineJoin = 'round'; g.beginPath(); for (let i = 0; i <= 300; i++) { const t = c.t0 + c.time * i / 300; g.lineTo(X(t), Y(c.at(t))); } g.stroke();
  g.fillStyle = '#eef2f0'; for (const o of c.obs) { g.beginPath(); g.arc(X(o.t), Y(o.tilt * Math.sign(c.at(o.t))), 2.4 * d, 0, 7); g.fill(); }
  g.fillStyle = '#d9b25f'; g.beginPath(); g.arc(X(c.t), Y(c.p > .5 ? 1 : -1), 6 * d, 0, 7); g.fill();
}
let angle = 0, seen = performance.now();
function drawCoin(now) {
  const T = tracker, dt = Math.min(.05, (now - seen) / 1000); seen = now; let side = null, spin = false;
  if (mode === 'home' || mode === 'open' || mode === 'error' || !T) side = null; else if (T.state === 'flight') spin = true; else if (T.state === 'caught') side = T.call.face; else if (T.state === 'hold') side = T.real || (Math.abs(T.start) > 2 ? (T.start > 0 ? 'pile' : 'face') : null);
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches; angle = spin && !calm ? angle + dt * 22 : 0; const g = $('coin').getContext('2d'), q = spin ? Math.max(.06, Math.abs(Math.cos(angle))) : 1; g.clearRect(0, 0, 240, 240);
  const two = T?.c?.two === undefined ? drawCoin.two ?? true : (drawCoin.two = T.c.two > 0), ring = two ? '#cfd4d3' : '#d9b25f', core = two ? '#d9b25f' : '#cfd4d3'; g.save(); g.translate(120, 120); g.scale(1, q);
  g.fillStyle = ring; g.beginPath(); g.arc(0, 0, 116, 0, 7); g.fill(); g.strokeStyle = '#0c2729'; g.globalAlpha = .35; g.lineWidth = 3; g.beginPath(); g.arc(0, 0, 108, 0, 7); g.stroke(); g.globalAlpha = 1; g.fillStyle = core; g.beginPath(); g.arc(0, 0, 82, 0, 7); g.fill(); g.fillStyle = '#2a2413'; g.textAlign = 'center'; g.textBaseline = 'middle';
  if (!spin) { g.font = `700 ${side ? 44 : 60}px "Gill Sans","Trebuchet MS",sans-serif`; g.fillText(side ? NAME[side] : two ? '2 €' : '1 €', 0, 4); } g.restore();
}
function drawCam(now) {
  const [g, w, h, d] = fit($('cam')); g.clearRect(0, 0, w, h); let src = null, sw = 0, sh = 0;
  if (mode === 'home') { idle.draw(now / 1000); src = idle.canvas; } else if (demo) { demo.draw(now / 1000); src = demo.canvas; analyse(src, 540, 720, now / 1000); } else if (video.videoWidth && ['camera', 'file'].includes(mode)) { src = video; }
  if (!src) return; sw = src.videoWidth || src.width; sh = src.videoHeight || src.height;
  const k = mode === 'camera' ? Math.max(w / sw, h / sh) > 1.6 * Math.min(w / sw, h / sh) ? Math.min(w / sw, h / sh) : Math.max(w / sw, h / sh) : Math.min(w / sw, h / sh), x = (w - sw * k) / 2, y = (h - sh * k) / 2; g.save(); if (mode === 'camera' && facing === 'user') { g.translate(w, 0); g.scale(-1, 1); } g.drawImage(src, x, y, sw * k, sh * k);
  if (mode !== 'home' && tracker?.w) {
    const T = tracker, q = sw * k / T.w, P = o => [x + o.x * q, y + o.y * q], path = T.state === 'flight' ? T.flight.obs : T.state === 'caught' ? T.call.obs : []; g.lineCap = g.lineJoin = 'round';
    if (path.length > 1) { g.strokeStyle = '#d9b25f'; g.lineWidth = 3 * d; g.beginPath(); for (const o of path) g.lineTo(...P(o)); g.stroke(); }
    if (T.c && T.state !== 'search' && T.t - T.c.t < .12 && (sureOf(T) || maybe(T))) { const [a, b] = P(T.c), known = sureOf(T); g.strokeStyle = known ? '#fff' : '#ffffff88'; g.lineWidth = (known ? 3 : 2) * d; g.setLineDash(known ? [] : [5 * d, 8 * d]); g.beginPath(); g.arc(a, b, Math.max(12 * d, T.c.d * q * .62), 0, 7); g.stroke(); g.setLineDash([]); }
  }
  g.restore();
}
function loop(now) { requestAnimationFrame(loop); if (document.hidden) return; drawCam(now); drawCoin(now); }
addEventListener('resize', () => { if ($('chart').call && !$('chart').hidden) drawSpin($('chart').call); });
const ready = loadEyes().then(e => { eyes = e; }); ready.catch(() => say('Ton navigateur est trop ancien', 'Mets à jour Chrome ou Safari, puis recharge la page.', []));
window.app = { get tracker() { return tracker; }, get demo() { return demo; }, get rate() { return rate; } };
home(); showLens(); requestAnimationFrame(loop);
