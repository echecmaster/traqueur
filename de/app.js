import { DicePredictor, CupPath, newDie, stepDie, upFace, shakeGesture, hitLoudness, DT, LIFT, quirkyCup } from './core.js';
import { CupTracker } from './cup.js';
import { loadNets, findDice, readFace } from './vision.js';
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
let video, ears, stream, audio, facing = 'environment', base = null, nets = null, die = null, tracker = null, before = null, patch = null, hidden = 0, still = 0, nextLook = 0, small = 0, seenAt = 0, travel = 0, cut = false, trail = [], cup = { x: 0, y: 0, a: 0 }, lastFrame = -1;
let t0 = 0, moving = false, stillSince = 0, lastPose = null, heard = 0, busy = false;

const cfg = () => ({ die: +$('die').value, mode: demo ? 'table' : 'auto', sigma: demo ? 0.33 : 3 }); // essais : un son trop influent rend le modèle trop sûr de lui sans mieux deviner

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
  show('Devine le dé avant de lever le gobelet', 'Pose ton téléphone ou ta webcam face à la table. Le site repère tout seul le dé, lit sa face, suit le gobelet pendant que tu le secoues, puis devine. Rien ne quitte ton appareil.',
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
  } else seek();
}
function begin() {
  state = 'roll'; t0 = now(); moving = false; stillSince = t0; lastPose = null; heard = 0; travel = 0; trail = [];
  if (!demo) { path = new CupPath(); cup = { x: 0, y: 0, a: 0 }; path.push(t0 - 1, 0); path.push(t0 - CAM_LATENCY - 0.001, 0); if (ears) ears.poll(); }
  pred.reset(t0, startFace); pred.useSound = demo; // avec un vrai micro, on attend d'avoir entendu au moins un choc
}
/** Cherche le dé posé à découvert. */
function seek() {
  state = 'seek'; die = tracker = before = null; hidden = 0; startFace = null; result = null; bars(null); seenAt = now();
  show('Montre-moi le dé', 'Pose-le à découvert sur la table, bien éclairé, caméra immobile et un peu en hauteur.', cameraButtons());
}
const cameraButtons = () => [['Changer de caméra', () => { facing = facing === 'environment' ? 'user' : 'environment'; startCamera(); }], ['Accueil', home]];
function sawDie(face) {
  startFace = face; state = 'seen'; hidden = 0;
  const near = die.size > 36; // l'image couvre alors moins de 15 cm : le gobelet n'y tiendra pas
  show(near ? `Je vois un ${face}, mais recule la caméra` : `Je vois un ${face}. Couvre-le avec le gobelet`, (near ? 'Le gobelet entier doit rester dans l\'image pendant que tu le secoues, sinon je mesure mal le mouvement.' : 'Attends que je l\'aie repéré, secoue-le, puis repose-le.') + ' Si je me trompe de face, touche la bonne.', cameraButtons());
  faceButtons((n) => { die.fixed = n; sawDie(n); }, face);
}
function auto(strength) { if (state !== 'roll' || gesture) return; const g = shakeGesture(strength); gesture = { g, t: now(), x: cup.x }; }
function finish() {
  result = pred.prediction(); state = 'reveal'; bars(result.p);
  const pc = Math.round(result.p[result.face - 1] * 100), sure = !demo && cut ? 'À prendre avec prudence : le gobelet dépassait de l\'image.' : pc >= 60 ? 'Prédiction solide.' : pc >= 35 ? 'Prédiction incertaine.' : 'Presque un pari : le dé a trop roulé.';
  if (demo) show(`Je dis ${result.face}`, `La simulation donne ${pc} % à cette face. ${sure}`, [['Lever le gobelet', revealDemo, true]]);
  else { show(`Je dis ${result.face}`, `La simulation donne ${pc} % à cette face. ${sure} ${ears ? `${heard} choc${heard > 1 ? 's' : ''} entendu${heard > 1 ? 's' : ''}. ` : ''}Lève le gobelet : je lis le dé moi-même. Tu peux aussi toucher la vraie face.`, [['Ne pas compter ce lancer', prepare]]); faceButtons(verdict); die = null; seenAt = now(); }
}
function revealDemo() { state = 'lift'; lift = 0.001; verdict(upFace(truth.q)); }
function verdict(n) {
  const ok = n === result.face; score(ok); if (!demo) { state = 'done'; seenAt = now(); }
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
    video.hidden = $('overlay').hidden = false; $('tagL').textContent = ears ? 'Le vrai gobelet' : 'Le vrai gobelet (sans micro)'; build(false); bars(null);
    nets ||= loadNets(await (await fetch('vision.bin')).arrayBuffer()); seek();
  } catch (e) {
    stopCamera();
    show('La caméra n\'est pas accessible', e.message === 'unsupported' ? 'Ouvre la page en https dans un navigateur récent comme Chrome ou Safari.' : 'Autorise la caméra pour ce site dans les réglages du navigateur, ferme les autres applications qui l\'utilisent, puis réessaie.',
      [['Réessayer', startCamera, true], ['Essayer la démo', startDemo]]);
  } finally { busy = false; }
}
function stopCamera() {
  stream?.getTracks().forEach((t) => t.stop()); stream = ears = null; $('video').hidden = $('overlay').hidden = true; tracker = die = null; $('left').className = 'view'; $('tagL').textContent = 'Le vrai gobelet';
}

// ---------- vision : trouver le dé, lire sa face, suivre le gobelet ----------
const W = 320, view = document.createElement('canvas'), vg = view.getContext('2d', { willReadFrequently: true });
const half = document.createElement('canvas'), hg = half.getContext('2d', { willReadFrequently: true });
const crop = document.createElement('canvas'), cg = crop.getContext('2d', { willReadFrequently: true }); crop.width = crop.height = 48;

const VIEWS = [[0, 0, 1], [0, 0, 1.18], [.13, .13, 1], [-.13, .13, 1], [.07, -.13, 1.08], [0, .13, 1.1]];
/** Cherche un dé et cumule les lectures successives au même endroit. */
function look(img) {
  const h = img.height; let list = findDice(nets, img.data, W, h);
  if (!list.length || small++ % 4 === 3) { // dé très proche : on regarde aussi une image deux fois plus petite
    half.width = W / 2; half.height = h >> 1; hg.drawImage(view, 0, 0, W / 2, h >> 1);
    const big = findDice(nets, hg.getImageData(0, 0, W / 2, h >> 1).data, W / 2, h >> 1).map((d) => ({ ...d, x: d.x * 2 + .5, y: d.y * 2 + .5, size: d.size * 2 }));
    list = [...list, ...big.filter((d) => d.size > 50)];
  }
  const k = video.videoWidth / W; let best = null;
  for (const d of list) {
    const p = new Array(7).fill(0);
    for (const [ox, oy, z] of VIEWS) { // plusieurs cadrages, moyennés : le centre trouvé n'est jamais parfait
      cg.fillStyle = '#000'; cg.fillRect(0, 0, 48, 48); cg.imageSmoothingQuality = 'high';
      const r = d.size * z; cg.drawImage(video, (d.x + ox * d.size - r) * k, (d.y + oy * d.size - r) * k, r * 2 * k, r * 2 * k, 0, 0, 48, 48);
      readFace(nets, cg.getImageData(0, 0, 48, 48).data).forEach((v, i) => { p[i] += v / VIEWS.length; });
    }
    if (p[0] < .4 && (!best || d.score * (1 - p[0]) > best.q)) best = { ...d, p, q: d.score * (1 - p[0]) };
  }
  if (!best) { if (die && ++die.miss > 3) die.gone = true; return null; }
  if (!die || Math.hypot(best.x - die.x, best.y - die.y) > die.size * .7) die = { ...best, votes: best.p.slice(1), n: 1, miss: 0 };
  else {
    const p = best.p.slice(1);
    Object.assign(die, { x: best.x, y: best.y, size: die.size * .7 + best.size * .3, miss: 0, gone: false, n: die.n + 1, votes: die.votes.map((v, i) => v * .8 + p[i] * .2) });
  }
  const top = Math.max(...die.votes) / die.votes.reduce((a, b) => a + b);
  die.face = die.votes.indexOf(Math.max(...die.votes)) + 1; die.sure = die.n >= 5 && top > .5; return die;
}
/** Le dé a-t-il été recouvert ? L'endroit a changé d'aspect puis ne bouge plus. */
function covered(img, t) {
  const r = Math.max(5, die.size * .6), w = img.width, d = img.data, b = before.data; let change = 0, motion = 0, n = 0; const cur = [];
  for (let y = Math.max(0, die.y - r | 0); y < Math.min(img.height, die.y + r); y += 2) for (let x = Math.max(0, die.x - r | 0); x < Math.min(w, die.x + r); x += 2) {
    const i = (y * w + x) * 4; for (let c = 0; c < 3; c++) { cur.push(d[i + c]); change += Math.abs(d[i + c] - b[i + c]); motion += patch ? Math.abs(d[i + c] - patch[n]) : 99; n++; }
  }
  patch = cur; if (change / n < 14 || die.miss < 1) { hidden = still = 0; return false; }
  hidden ||= t; if (motion / n > 9) still = 0; else still ||= t;
  return still && t - still > .2 || t - hidden > .6; // gobelet posé, ou déjà secoué sans pause
}
function lockCup(img) {
  const c = CupTracker.learn(img, before, die); if (!c) { hidden = still = 0; return; }
  const m = pred.cfg.die / die.size, clamp = (v, a, b) => Math.max(a, Math.min(b, v)); // le dé sert de règle
  const rOpen = clamp(c.w * m / 2, .026, .055), height = clamp(c.h * m * .85, .05, .13);
  cut = [c.mask.x0 < 3, c.mask.x1 > W - 4, c.mask.y0 < 3, c.mask.y1 > img.height - 4].filter(Boolean).length > 1;
  pred = new DicePredictor({ ...cfg(), rOpen, rBase: rOpen * .8, height }, 160); twin.setCup(pred.cfg);
  tracker = c; base = { x: c.x, y: c.y, m }; begin();
  show(`Gobelet repéré, le dé partait sur ${startFace}`, 'Secoue-le, puis repose-le et ne bouge plus : je donne ma réponse. Évite de parler.', [['Recommencer', seek]]);
}
function cameraStep(t) {
  if (!nets || video.readyState < 2 || video.currentTime === lastFrame) return;
  lastFrame = video.currentTime; const h = Math.round(W * video.videoHeight / video.videoWidth / 2) * 2;
  if (view.width !== W || view.height !== h) { view.width = W; view.height = h; }
  vg.drawImage(video, 0, 0, W, h); const img = vg.getImageData(0, 0, W, h);
  const every = state === 'roll' ? .5 : .11, calm = state !== 'roll' || (!moving && t - t0 > .5);
  if (calm && t > nextLook) {
    nextLook = t + every; const d = look(img);
    if (state === 'seek' && d?.sure) sawDie(d.face);
    else if (state === 'seek' && !d && t - seenAt > 6) { seenAt = 1e9; $('text').textContent = 'Je ne trouve pas encore de dé. Rapproche la caméra, ajoute de la lumière, et laisse le dé entièrement visible.'; }
    else if (state === 'seen') { if (d) { before = img; hidden = 0; if (d.n === 1) return seek(); if (d.sure && !die.fixed && d.face !== startFace) sawDie(d.face); } }
    else if (state === 'roll' && d && d.n >= 2 && !d.gone) { seek(); if (travel > .02) $('text').textContent = 'Le gobelet a été levé avant ma réponse. Après la secousse, laisse-le posé une seconde.'; return; }
    else if (state === 'reveal' && d?.sure && t - seenAt > .8) verdict(d.face);
  }
  if (state === 'seen' && before && die && covered(img, t)) lockCup(img);
  if (state === 'roll') {
    if (tracker.update(img)) {
      const raw = { x: (tracker.x - base.x) * base.m, y: Math.max(0, (base.y - tracker.y) * base.m) }, s = Math.hypot(raw.x - cup.x, raw.y - cup.y) < .003 ? .3 : .85;
      const old = { ...cup }; cup.x += (raw.x - cup.x) * s; cup.y += (raw.y - cup.y) * s; travel += Math.hypot(cup.x - old.x, cup.y - old.y);
      path.push(t - CAM_LATENCY, cup.x, cup.y, 0); trail.push([tracker.x, tracker.y]); if (trail.length > 40) trail.shift();
    } else if (tracker.lost === 40) { seek(); $('text').textContent = 'J\'ai perdu le gobelet. Garde-le dans l\'image, puis recommence avec le dé à découvert.'; }
  }
  if (state === 'done' && t - seenAt > 5) seek();
  paint();
}
function paint() {
  const o = $('overlay'); if (o.width !== video.videoWidth || o.height !== video.videoHeight) { o.width = video.videoWidth; o.height = video.videoHeight; }
  const g = o.getContext('2d'), k = o.width / W; g.clearRect(0, 0, o.width, o.height); g.lineWidth = 2 * k; g.font = `700 ${15 * k}px system-ui`; g.textAlign = 'center';
  const label = (s, x, y) => { g.lineWidth = 4 * k; g.strokeStyle = '#0b2a20'; g.strokeText(s, x * k, y * k); g.fillStyle = '#f6efe0'; g.fillText(s, x * k, y * k); g.lineWidth = 2 * k; };
  const ring = (x, y, r) => { g.strokeStyle = '#e2483b'; g.beginPath(); g.arc(x * k, y * k, r * k, 0, 7); g.stroke(); };
  if (die && !die.gone && ['seek', 'seen', 'reveal', 'done'].includes(state)) { ring(die.x, die.y, die.size); label(die.sure ? die.fixed || die.face : '…', die.x, die.y - die.size - 5); }
  if (tracker && (state === 'roll' || state === 'reveal')) {
    g.strokeStyle = tracker.ok ? '#f6efe0' : '#e2483b'; g.strokeRect((tracker.x - tracker.w / 2) * k, (tracker.y - tracker.h / 2) * k, tracker.w * k, tracker.h * k);
    g.globalAlpha = .6; g.beginPath(); trail.forEach(([x, y], i) => g[i ? 'lineTo' : 'moveTo'](x * k, y * k)); g.stroke(); g.globalAlpha = 1;
    const d = pred.parts[result ? result.show : pred.best]; if (d) { const c = path.at(pred.t), x = tracker.x + (d.p[0] - c.x * (d.k?.gain || 1)) / base.m, y = tracker.y + tracker.h * .3; ring(x, y, die ? die.size * .8 : 10); label(result ? result.face : upFace(d.q), x, y + 5); }
  }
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
  if (demo && state === 'roll') demoStep(t); else if (!demo && stream) cameraStep(t);
  if (!demo && ears) for (const h of ears.poll()) if (state === 'roll') { pred.hear(t - h.ago, h.force); heard++; pred.useSound = true; }
  if (state === 'roll') {
    pred.advance(t - LAG, path);
    if (!lastPose || Math.hypot(cup.x - lastPose.x, cup.y - lastPose.y) > .004 || Math.abs(cup.a - lastPose.a) > .08) { if (lastPose && (demo || travel > .05)) moving = true; lastPose = { ...cup }; stillSince = t; }
    if (tick % 6 === 0 && moving) bars(pred.probabilities());
    if (moving && !drag && !gesture && (demo || tracker.ok) && t - stillSince > STILL || t - t0 > MAX_ROLL && moving) finish();
  }
  if (state === 'lift') { lift += dt * .28; if (lift > .22) state = 'done'; }
  const visible = pred.parts, i = result?.show ?? pred.best, idle = state === 'seek' || state === 'seen';
  const pose = state === 'roll' ? path.at(t - LAG) : cup, seen = { x: pose.x, y: demo ? 0 : Math.max(0, pose.y - LIFT), a: 0 };
  if (idle && startFace && upFace(visible[0].q) !== startFace) pred.reset(t, startFace);
  const chosen = visible[i < 0 ? 0 : i]; if (chosen.k && state === 'roll') { const c = quirkyCup(pose, chosen.k); seen.x = c.x; seen.y = Math.max(0, c.y - LIFT); seen.a = c.a; } else if (chosen.k) seen.x = pose.x * chosen.k.gain;
  twin.draw(seen, chosen, state === 'roll' && moving ? visible : [], state === 'lift' || (demo && state === 'done') ? lift : 0);
  fake?.draw({ x: cup.x, y: 0, a: 0 }, truth, [], state === 'lift' || state === 'done' ? lift : 0);
  drawWave();
}
$('die').onchange = () => { build(demo); if (demo || (stream && nets)) prepare(); };
$('clear').onclick = () => { localStorage.removeItem(key()); score(); };
home(); loop();
