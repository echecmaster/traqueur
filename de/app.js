import { DicePredictor, CupPath, newDie, stepDie, upFace, shakeGesture, hitLoudness, DT } from './core.js';
import { ColorTracker } from './tracker.js';
import { Ears } from './ears.js';
import { CupScene } from './scene.js';

const $ = (id) => document.getElementById(id);
const PIP = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const dieSvg = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="1" width="22" height="22" rx="5" fill="none" stroke="currentColor" stroke-width="1.5"/>${PIP[n].map((i) => `<circle cx="${6.5 + (i % 3) * 5.5}" cy="${6.5 + Math.floor(i / 3) * 5.5}" r="2" fill="currentColor"/>`).join('')}</svg>`;
const now = () => performance.now() / 1000;

const LAG = 0.15;          // la simulation suit avec un léger retard, le temps que l'image et le son arrivent
const CAM_LATENCY = 0.06;  // délai typique d'une webcam
const STILL = 1.1, MAX_ROLL = 30;

let state = 'home', demo = false, startFace = null, pred, path, twin, fake, result = null;
let truth, truthT = 0, gesture = null, drag = null, lift = 0, lastClick = 0;
let video, tracker, ears, stream, audio, facing = 'environment', base = null, cup = { x: 0, y: 0, a: 0 }, lastFrame = -1;
let t0 = 0, moving = false, stillSince = 0, lastPose = null, heard = 0, busy = false;

const cfg = () => { const H = +$('height').value, k = H / 0.095; return { height: H, rOpen: 0.038 * k, rBase: 0.029 * k, die: +$('die').value, mode: $('mode').value }; };

// ---------- textes et boutons ----------
function show(title, text, buttons = []) {
  $('title').textContent = title; $('text').textContent = text; $('text').hidden = !text;
  $('actions').className = 'row'; $('actions').replaceChildren(...buttons.map(([label, fn, main]) => {
    const b = document.createElement('button'); b.textContent = label; b.onclick = fn; if (main) b.className = 'main'; return b;
  }));
}
function faceButtons(fn, selected) {
  const row = document.createElement('div'); row.className = 'row faces';
  for (let n = 1; n <= 6; n++) { const b = document.createElement('button'); b.innerHTML = dieSvg(n); b.setAttribute('aria-label', `Face ${n}`); b.setAttribute('aria-pressed', n === selected); b.onclick = () => fn(n); row.append(b); }
  $('actions').prepend(row);
}
function bars(p) {
  const top = p ? p.indexOf(Math.max(...p)) : -1, max = p ? Math.max(0.35, ...p) : 1;
  if (!$('bars').children.length) $('bars').innerHTML = [1, 2, 3, 4, 5, 6].map((n) => `<div class="bar"><span></span><i></i>${dieSvg(n)}</div>`).join('');
  [...$('bars').children].forEach((b, i) => { b.classList.toggle('top', i === top); b.children[0].textContent = p ? Math.round(p[i] * 100) + ' %' : ''; b.children[1].style.height = (p ? p[i] / max * 80 : 0) + 'px'; });
}
const key = () => demo ? 'de-score-demo' : 'de-score-reel';
const readScore = () => { try { return JSON.parse(localStorage.getItem(key())) || { ok: 0, n: 0 }; } catch { return { ok: 0, n: 0 }; } };
function score(add) {
  const s = readScore();
  if (add !== undefined) { s.n++; if (add) s.ok++; try { localStorage.setItem(key(), JSON.stringify(s)); } catch { /* stockage bloqué */ } }
  $('score').textContent = s.n ? `${demo ? 'Démo' : 'Vrai dé'} : ${s.ok} bonne${s.ok > 1 ? 's' : ''} réponse${s.ok > 1 ? 's' : ''} sur ${s.n} (${Math.round(100 * s.ok / s.n)} %). Le hasard ferait 17 %.` : 'Au hasard, on tombe juste 17 % du temps.';
}

// ---------- étapes ----------
function home() {
  state = 'home'; demo = false; stopCamera(); build(false); bars(null); score();
  show('Devine le dé avant de lever le gobelet', 'La caméra suit deux pastilles de couleur collées sur le gobelet, le micro écoute les chocs du dé, et une simulation en déduit la face. Rien ne quitte ton appareil.',
    [['Utiliser la caméra et le micro', startCamera, true], ['Essayer la démo', startDemo]]);
}
function build(withFake) {
  const c = cfg();
  for (const v of [twin, fake]) if (v) { v.r.dispose(); v.r.forceContextLoss(); v.r.domElement.remove(); }
  pred = new DicePredictor(c, 160); twin = new CupScene($('right'), pred.cfg); fake = withFake ? new CupScene($('left'), pred.cfg, true) : null;
  path = new CupPath(); cup = { x: 0, y: 0, a: 0 };
}
function startDemo() {
  demo = true; build(true); $('left').className = 'view drag'; $('tagL').textContent = 'Le gobelet de la démo'; score();
  audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume();
  prepare();
}
function prepare() {
  result = null; bars(null); lift = 0; path = new CupPath(); cup = { x: 0, y: 0, a: 0 }; gesture = drag = null;
  if (demo) {
    startFace = 1 + Math.floor(Math.random() * 6); truth = newDie(pred.cfg, startFace); truthT = now();
    path.push(truthT - 1, 0); path.push(truthT, 0); begin();
    show(`Le dé part sur ${startFace}. Fais glisser le gobelet`, 'Glisse-le de gauche à droite avec la souris ou le doigt, puis arrête-toi. Doucement, la prédiction est bonne ; plus tu secoues fort, plus elle devient incertaine.',
      [['Secouer doucement', () => auto(0.7), true], ['Secouer fort', () => auto(1.6)], ['Quitter la démo', home]]);
  } else { startFace = null; askFace(); }
}
function askFace() {
  state = 'face';
  show('Quelle face est visible avant de couvrir le dé ?', 'C\'est l\'information la plus utile : sans elle, la prédiction ne vaut guère mieux que le hasard. Couvre ensuite le dé et pose le gobelet.',
    [['Le dé est couvert, commencer', begin, true], ['Refaire les pastilles', pickMarks], ['Accueil', home]]);
  faceButtons((n) => { startFace = n; askFace(); }, startFace); $('actions').querySelector('.main').disabled = !startFace;
}
function begin() {
  state = 'roll'; t0 = now(); moving = false; stillSince = t0; lastPose = null; heard = 0; base = null;
  if (!demo) { path = new CupPath(); cup = { x: 0, y: 0, a: 0 }; path.push(t0 - 1, 0); path.push(t0 - CAM_LATENCY - 0.001, 0); if (ears) ears.poll(); }
  pred.reset(t0, startFace); pred.useSound = demo || !!ears;
  if (!demo) show('Bouge le gobelet, puis arrête-toi', 'Garde les deux pastilles visibles et évite de parler. La réponse arrive une seconde après l\'arrêt.', [['Annuler', () => { startFace = null; askFace(); }]]);
}
function auto(strength) { if (state !== 'roll' || gesture) return; const g = shakeGesture(strength); gesture = { g, t: now(), x: cup.x }; }
function finish() {
  result = pred.prediction(); state = 'reveal'; bars(result.p);
  const pc = Math.round(result.p[result.face - 1] * 100), sure = pc >= 60 ? 'Prédiction solide.' : pc >= 35 ? 'Prédiction incertaine.' : 'Presque un pari : le dé a trop roulé.';
  if (demo) show(`Je dis ${result.face}`, `La simulation donne ${pc} % à cette face. ${sure}`, [['Lever le gobelet', revealDemo, true]]);
  else { show(`Je dis ${result.face}`, `La simulation donne ${pc} % à cette face. ${sure} ${ears ? `${heard} choc${heard > 1 ? 's' : ''} entendu${heard > 1 ? 's' : ''}. ` : ''}Lève le gobelet et touche la vraie face.`, [['Ne pas compter ce lancer', prepare]]); faceButtons(verdict); }
}
function revealDemo() { state = 'lift'; lift = 0.001; verdict(upFace(truth.q)); }
function verdict(n) {
  const ok = n === result.face; score(ok); if (!demo) state = 'done';
  show(ok ? `Gagné, c'est bien ${n}` : `Raté, c'était ${n}`, ok ? '' : `J'avais dit ${result.face}, et je donnais ${Math.round(result.p[n - 1] * 100)} % à la face ${n}.`, [['Encore un lancer', prepare, true], [demo ? 'Quitter la démo' : 'Accueil', home]]);
}

// ---------- caméra et micro ----------
async function startCamera() {
  if (busy) return; busy = true; demo = false; score();
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('unsupported');
    audio ||= new (window.AudioContext || window.webkitAudioContext)(); audio.resume();
    show('Autorise la caméra et le micro', 'Ton navigateur te pose la question.');
    const v = { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } };
    const a = { echoCancellation: false, noiseSuppression: false, autoGainControl: false };
    stopCamera();
    try { stream = await navigator.mediaDevices.getUserMedia({ video: v, audio: a }); }
    catch { stream = await navigator.mediaDevices.getUserMedia({ video: v }); } // sans micro, on continue avec l'image seule
    ears = stream.getAudioTracks().length ? new Ears(audio, stream) : null;
    video = $('video'); video.srcObject = stream; await video.play();
    video.hidden = $('overlay').hidden = false; $('tagL').textContent = ears ? 'Le vrai gobelet' : 'Le vrai gobelet (sans micro)'; build(false); pickMarks();
  } catch (e) {
    stopCamera();
    show('La caméra n\'est pas accessible', e.message === 'unsupported' ? 'Ouvre la page en https dans un navigateur récent comme Chrome ou Safari.' : 'Autorise la caméra pour ce site dans les réglages du navigateur, ferme les autres applications qui l\'utilisent, puis réessaie.',
      [['Réessayer', startCamera, true], ['Essayer la démo', startDemo]]);
  } finally { busy = false; }
}
function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop()); stream = ears = tracker = null; $('video').hidden = $('overlay').hidden = true; $('left').className = 'view'; $('tagL').textContent = 'Le vrai gobelet';
}
function pickMarks(note) {
  state = 'pick'; tracker = new ColorTracker(); $('left').classList.add('pick'); pickText(typeof note === 'string' ? note : '');
}
function pickText(note = '') {
  const n = tracker.marks.length;
  show(n ? 'Touche maintenant la pastille du bas' : 'Touche la pastille du haut du gobelet', note || (n ? 'Près du bord posé sur la table, d\'une autre couleur que la première.' : 'Colle deux pastilles vives de couleurs différentes : une tout en haut, une tout en bas. Filme de face, caméra immobile.'),
    [['Changer de caméra', () => { facing = facing === 'environment' ? 'user' : 'environment'; startCamera(); }], ['Accueil', home]]);
}
$('overlay').addEventListener('click', (e) => {
  if (state !== 'pick' || !tracker?.img) return;
  const c = $('overlay'), r = c.getBoundingClientRect(), k = Math.min(r.width / c.width, r.height / c.height);
  const x = (e.clientX - r.left - (r.width - c.width * k) / 2) / k * 320 / c.width, y = (e.clientY - r.top - (r.height - c.height * k) / 2) / k * 320 / c.width;
  if (x < 0 || y < 0 || x >= 320 || y >= tracker.canvas.height) return;
  const a = tracker.marks[0];
  if (a && Math.hypot(a.x - x, a.y - y) < 20) return pickText('Trop près de la première. Touche la pastille du bas, ou rapproche la caméra.');
  if (!tracker.pick(x, y)) return pickText('Cette couleur est trop terne pour être suivie. Choisis une pastille vive (rouge, vert, bleu) et bien éclairée.');
  if (tracker.marks.length < 2) return pickText();
  const [m, b] = tracker.marks;
  if (Math.hypot(m.c[0] - b.c[0], m.c[1] - b.c[1]) < 0.09) return pickMarks('Les deux couleurs se ressemblent trop. Prends-en deux bien différentes, puis touche celle du haut.');
  $('left').classList.remove('pick'); startFace = null; askFace();
});
function cameraStep(t) {
  if (!tracker || video.readyState < 2 || video.currentTime === lastFrame) return;
  lastFrame = video.currentTime; tracker.grab(video); const ok = tracker.update(), o = $('overlay');
  if (o.width !== video.videoWidth) { o.width = video.videoWidth; o.height = video.videoHeight; }
  const g = o.getContext('2d'), k = o.width / 320; g.clearRect(0, 0, o.width, o.height); g.lineWidth = 3 * k / 2;
  for (const m of tracker.marks) { g.strokeStyle = m.ok ? '#f6efe0' : '#e2483b'; g.beginPath(); g.arc(m.x * k, m.y * k, 11 * k, 0, 7); g.stroke(); g.fillStyle = m.css; g.beginPath(); g.arc(m.x * k, m.y * k, 3 * k, 0, 7); g.fill(); }
  if (tracker.marks.length === 2) { const [a, b] = tracker.marks; g.strokeStyle = '#f6efe0aa'; g.beginPath(); g.moveTo(a.x * k, a.y * k); g.lineTo(b.x * k, b.y * k); g.stroke(); }
  if (state !== 'roll') return;
  if (!ok) { $('text').textContent = 'Je ne vois plus une des pastilles. Remets-la face à la caméra.'; return; }
  const [a, b] = tracker.marks, ang = Math.atan2(-(b.x - a.x), b.y - a.y), len = Math.hypot(a.x - b.x, a.y - b.y);
  base ||= { x: b.x, y: b.y, a: ang, m: pred.cfg.height * 0.85 / len }; // l'écart entre pastilles donne l'échelle
  const raw = { x: (b.x - base.x) * base.m, y: Math.max(0, (base.y - b.y) * base.m), a: ang - base.a };
  const s = Math.hypot(raw.x - cup.x, raw.y - cup.y) < 0.002 ? 0.35 : 0.85; // lisse les tremblements, pas les gestes
  for (const i of ['x', 'y', 'a']) cup[i] += (raw[i] - cup[i]) * s;
  path.push(t - CAM_LATENCY, cup.x, cup.y, cup.a);
}

// ---------- démo ----------
$('left').addEventListener('pointerdown', (e) => { if (demo && state === 'roll' && !gesture) { drag = { x: e.clientX, from: cup.x, to: cup.x }; try { $('left').setPointerCapture(e.pointerId); } catch { /* pointeur déjà relâché */ } } });
$('left').addEventListener('pointermove', (e) => { if (drag) drag.to = Math.max(-.09, Math.min(.09, drag.from + (e.clientX - drag.x) / $('left').clientWidth * .3)); });
for (const n of ['pointerup', 'pointercancel']) $('left').addEventListener(n, () => { drag = null; });
function click(force) {
  const t = audio.currentTime, len = 0.05, b = audio.createBuffer(1, audio.sampleRate * len, audio.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (audio.sampleRate * .006));
  const s = audio.createBufferSource(), f = audio.createBiquadFilter(), g = audio.createGain(); s.buffer = b; f.type = 'bandpass'; f.frequency.value = 2200 + Math.random() * 1500; f.Q.value = 1.5; g.gain.value = force * .8;
  s.connect(f).connect(g).connect(audio.destination); s.start(t);
}
const demoWave = [];
function demoStep(t) {
  if (gesture) { cup.x = gesture.x + gesture.g(t - gesture.t) - gesture.x * Math.min(1, (t - gesture.t) / 2.5); if (t - gesture.t > 2.6) gesture = null; }
  else if (drag) cup.x += Math.max(-.025, Math.min(.025, (drag.to - cup.x) * .5));
  path.push(t, cup.x);
  if (t - truthT > 0.5) truthT = t - 0.5;
  let loud = 0;
  while (truthT + DT <= t) { // le « vrai » dé, que le prédicteur ne voit pas : il n'en reçoit que les bruits
    truthT += DT; stepDie(truth, path.at(truthT), pred.cfg); const l = hitLoudness(truth.hit); loud = Math.max(loud, l);
    if (l > 0.12 && truthT - lastClick > 0.03) { lastClick = truthT; pred.hear(truthT + (Math.random() - .5) * .01, l); heard++; click(l); }
  }
  demoWave.push(loud > .12 ? loud : 0); if (demoWave.length > 200) demoWave.shift();
}
function drawWave() {
  const c = $('wave'), w = c.clientWidth, h = c.clientHeight, d = demo ? demoWave : ears?.wave || []; if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const g = c.getContext('2d'); g.clearRect(0, 0, w, h); if (!d.length) return; g.fillStyle = '#f6efe0'; const max = demo ? 200 : 400;
  d.forEach((v, i) => { const H = Math.max(1, v * h * .85); g.fillRect((i + max - d.length) / max * w, h - H, Math.max(1, w / max - 1), H); });
}

// ---------- boucle ----------
let tick = 0, prevT = now();
function loop() {
  requestAnimationFrame(loop); const t = now(), dt = Math.min(.1, t - prevT); tick++;
  if (t - prevT > 1.5 && state === 'roll') { prevT = t; return prepare(); } // onglet mis en veille : le lancer n'est plus fiable
  prevT = t;
  if (demo && state === 'roll') demoStep(t); else if (!demo && tracker) cameraStep(t);
  if (!demo && ears) for (const h of ears.poll()) if (state === 'roll') { pred.hear(t - h.ago, h.force); heard++; }
  if (state === 'roll') {
    pred.advance(t - LAG, path);
    if (!lastPose || Math.hypot(cup.x - lastPose.x, cup.y - lastPose.y) > .004 || Math.abs(cup.a - lastPose.a) > .08) { if (lastPose) moving = true; lastPose = { ...cup }; stillSince = t; }
    if (tick % 6 === 0 && moving) bars(pred.probabilities());
    if (moving && !drag && !gesture && t - stillSince > STILL || t - t0 > MAX_ROLL && moving) finish();
  }
  if (state === 'lift') { lift += dt * .28; if (lift > .22) state = 'done'; }
  const visible = pred.parts, i = result?.show ?? pred.best, idle = state === 'home' || state === 'pick' || state === 'face';
  const pose = state === 'roll' ? path.at(t - LAG) : cup, seen = pred.cfg.mode === 'table' ? { x: pose.x, y: 0, a: 0 } : pose;
  if (idle && startFace && state === 'face' && upFace(visible[0].q) !== startFace) pred.reset(t, startFace);
  twin.draw(seen, visible[i < 0 ? 0 : i], state === 'roll' && moving ? visible : [], state === 'lift' || (demo && state === 'done') ? lift : 0);
  fake?.draw({ x: cup.x, y: 0, a: 0 }, truth, [], state === 'lift' || state === 'done' ? lift : 0);
  drawWave();
}
for (const id of ['mode', 'height', 'die']) $(id).onchange = () => { build(demo); if (demo) prepare(); else if (tracker?.marks.length === 2) prepare(); };
$('clear').onclick = () => { localStorage.removeItem(key()); score(); };
home(); loop();
