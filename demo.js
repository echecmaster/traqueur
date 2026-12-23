// La démo : une main dessinée lance une pièce de 2 € dessinée. Le site l'analyse image par image, exactement comme ta caméra.
const TAU = Math.PI * 2, mul = (a, b) => [0, 1, 2].map(i => [0, 1, 2].map(j => a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j]));
const rx = a => [[1, 0, 0], [0, Math.cos(a), -Math.sin(a)], [0, Math.sin(a), Math.cos(a)]], rz = a => [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];

function art(pile) {
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), disc = (r, a, b) => { const q = g.createLinearGradient(40, 20, 210, 240); q.addColorStop(0, a); q.addColorStop(1, b); g.fillStyle = q; g.beginPath(); g.arc(128, 128, r, 0, TAU); g.fill(); };
  disc(128, '#d5d7d4', '#8f9391'); disc(121, '#c3c6c4', '#a7aba9'); disc(93, '#8c7436', '#7a6228'); disc(91, '#d3b566', '#b08c3c');
  const relief = f => { g.save(); g.translate(1.6, 1.8); g.fillStyle = g.strokeStyle = '#6f5a28'; f(); g.translate(-3, -3.4); g.fillStyle = g.strokeStyle = '#f0dda0'; f(); g.translate(1.4, 1.6); g.fillStyle = g.strokeStyle = '#c8a654'; f(); g.restore(); };
  const stars = (from, to, n) => { for (let i = 0; i < n; i++) { const a = from + (to - from) * i / n, x = 128 + 107 * Math.cos(a), y = 128 + 107 * Math.sin(a); for (const [o, k] of [[1.2, '#5d615f'], [0, '#eef0ee']]) { g.fillStyle = k; g.beginPath(); for (let j = 0; j < 10; j++) { const r = j % 2 ? 3 : 7, b = j * Math.PI / 5 - Math.PI / 2; g.lineTo(x + o + r * Math.cos(b), y + o + r * Math.sin(b)); } g.fill(); } } };
  if (pile) {
    relief(() => { g.font = '700 142px Georgia,"Times New Roman",serif'; g.textAlign = 'center'; g.fillText('2', 82, 176); });
    relief(() => { for (const [x, y, a, b] of [[150, 74, 13, 20], [168, 100, 20, 13], [146, 116, 14, 10], [176, 126, 14, 16], [150, 150, 18, 10], [172, 166, 12, 12], [142, 178, 10, 9], [186, 84, 8, 10]]) { g.beginPath(); g.ellipse(x, y, a, b, x, 0, TAU); g.fill(); } g.lineWidth = 2.2; for (let i = 0; i < 6; i++) { g.beginPath(); g.moveTo(196 - i * 2, 60 + i * 5); g.lineTo(204 - i * 7, 180 + i * 5); g.stroke(); } g.font = '700 25px Arial,sans-serif'; g.fillText('EURO', 166, 144); });
    stars(-1.2, -.5, 6); stars(.6, 1.3, 6);
  } else {
    relief(() => { g.lineCap = 'round'; g.lineWidth = 9; g.beginPath(); g.moveTo(128, 196); g.lineTo(128, 112); g.stroke(); g.lineWidth = 5; for (const s of [-1, 1]) for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(128, 158 - i * 17); g.quadraticCurveTo(128 + s * 24, 140 - i * 17, 128 + s * (52 - i * 9), 118 - i * 16); g.stroke(); for (let j = 0; j < 3; j++) { g.beginPath(); g.ellipse(128 + s * (26 + j * 12 - i * 5), 128 - i * 15 - j * 7, 7, 4, s * j, 0, TAU); g.fill(); } } g.lineWidth = 3; g.beginPath(); for (let i = 0; i < 7; i++) g.lineTo(128 + 82 * Math.cos(i * TAU / 6), 128 + 82 * Math.sin(i * TAU / 6)); g.stroke(); g.font = '700 19px Arial,sans-serif'; g.textAlign = 'center'; g.fillText('RF', 84, 178); g.fillText('2026', 170, 182); });
    stars(0, TAU, 12);
  }
  return c;
}

export class DemoCamera {
  constructor() { this.canvas = document.createElement('canvas'); this.canvas.width = 540; this.canvas.height = 720; this.g = this.canvas.getContext('2d'); this.faces = [art(true), art(false)]; this.n = 0; this.t0 = null; this.toss(); }
  toss() { const R = Math.random, a = this.b ?? { x: 270, y: 560, pile: R() < .5 }; this.a = a; this.hz = 5 + R() * 6; this.T = .5 + R() * .12; this.x1 = 235 + R() * 70; this.R0 = mul(rx(.35), mul(rx(a.pile ? 0 : Math.PI), rz(a.z ?? .2))); const n = Math.cos((a.pile ? 0 : Math.PI) + .35 + TAU * this.hz * this.T); this.b = { x: this.x1, y: 560, pile: n > 0, z: R() * TAU }; if (Math.abs(n) < .45) { this.b = a; this.toss(); } }
  /** Une image à l'instant t (s). */
  draw(t) {
    if (this.t0 === null || t - this.t0 > 5.2) { if (this.t0 !== null) { this.toss(); this.n++; } this.t0 = t; }
    const g = this.g, u = t - this.t0 - 1.7, T = this.T, d = 74; g.fillStyle = '#5d6b70'; g.fillRect(0, 0, 540, 720); g.fillStyle = '#6b7a7e'; for (let i = 0; i < 9; i++) g.fillRect(i * 64, 0, 30, 470); g.fillStyle = '#4b3a30'; g.fillRect(0, 470, 540, 250); g.fillStyle = '#56433a'; g.fillRect(0, 505, 540, 3); g.fillRect(0, 610, 540, 3);
    const x = u < 0 ? this.a.x : this.x1, y = 560 + (u > -.12 && u < 0 ? -(u + .12) * 90 : 0); this.hand(x, y, u >= T - .1 || u < -1.2);
    let R = u < 0 ? this.R0 : mul(rx(.28), mul(rx(this.b.pile ? 0 : Math.PI), rz(this.b.z))), cx = x, cy = y;
    if (u >= 0 && u < T) { cx = this.a.x + (this.x1 - this.a.x) * u / T; const G = 8 * 460 / T / T; for (const e of [-.004, 0, .004]) { const v = u + e; g.globalAlpha = e ? .45 : 1; this.coin(cx, 556 - G * T / 2 * v + G * v * v / 2, d, mul(rx(TAU * this.hz * v), this.R0)); } g.globalAlpha = 1; } else this.coin(cx, cy, d, R);
  }
  hand(x, y, open) {
    const g = this.g; g.lineCap = 'round'; const f = (a, b, c, e, w, k) => { g.strokeStyle = k; g.lineWidth = w; g.beginPath(); g.moveTo(x + a, y + b); g.lineTo(x + c, y + e); g.stroke(); };
    f(20, 130, 40, 300, 110, '#c58d6c'); g.fillStyle = '#cf9875'; g.beginPath(); g.ellipse(x + 8, y + 70, 88, 84, 0, 0, TAU); g.fill();
    if (open) { for (const [a, b] of [[-62, -34], [-28, -62], [10, -66], [46, -50]]) f(a * .8, 20, a, b, 30, '#d5a07c'); f(70, 60, 108, 6, 32, '#cf9875'); g.fillStyle = '#d9a785'; g.beginPath(); g.ellipse(x, y + 26, 66, 58, 0, 0, TAU); g.fill(); } else { f(-54, 60, -8, 34, 42, '#d5a07c'); f(60, 70, 14, 36, 36, '#dba986'); }
  }
  coin(x, y, d, R) {
    const g = this.g, nz = R[2][2], s = nz >= 0 ? 1 : -1, N = [R[0][2] * s, R[1][2] * s, Math.abs(nz)], r = d / 2, a = Math.atan2(N[1], N[0]), q = Math.max(.03, N[2]), th = d * .085, lum = .62 + .5 * Math.max(0, N[2] * .75 - N[1] * .5) ** 2;
    for (let i = 4; i >= 0; i--) { g.fillStyle = i ? '#7d807c' : '#b9bbb6'; g.beginPath(); g.ellipse(x - N[0] * th * i / 4, y - N[1] * th * i / 4, r * q, r, a, 0, TAU); g.fill(); }
    if (q < .06) return; g.save(); g.beginPath(); g.ellipse(x, y, r * q, r, a, 0, TAU); g.clip(); g.transform(R[0][0] * s, R[1][0] * s, R[0][1], R[1][1], x, y); g.drawImage(this.faces[s > 0 ? 0 : 1], -r, -r, d, d); g.restore();
    g.fillStyle = lum > 1 ? `rgba(255,250,230,${Math.min(.5, (lum - 1) * 2)})` : `rgba(10,14,20,${(1 - lum) * .8})`; g.beginPath(); g.ellipse(x, y, r * q, r, a, 0, TAU); g.fill();
  }
}
