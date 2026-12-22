// Moteur du prédicteur : physique d'un dé dans un gobelet + filtre particulaire.
// Aucune dépendance au navigateur, pour pouvoir être testé avec Node.

export const DT = 1 / 300;
const G = 9.81;
export const LIFT = 0.008;

// Orientation d'un dé occidental (1, 2, 3 dans le sens antihoraire, faces opposées = 7).
export const FACES = [
  { n: 1, d: [1, 0, 0] }, { n: 6, d: [-1, 0, 0] },
  { n: 2, d: [0, 1, 0] }, { n: 5, d: [0, -1, 0] },
  { n: 3, d: [0, 0, 1] }, { n: 4, d: [0, 0, -1] },
];

export const DEFAULTS = {
  die: 0.016,        // arête du dé (m)
  rOpen: 0.038,      // rayon à l'ouverture, posée sur la table
  rBase: 0.029,      // rayon du fond, en haut
  height: 0.095,
  mode: 'table',     // 'table' : glissé sur la table ; 'main' : secoué en l'air ; 'auto' : selon la hauteur
  bounce: 0.42,
  friction: 0.3,
};

const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

function normQ(q) {
  const l = 1 / Math.hypot(q[0], q[1], q[2], q[3]);
  q[0] *= l; q[1] *= l; q[2] *= l; q[3] *= l;
}
function mulQ(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

/** Face du dessus pour une orientation donnée. */
export function upFace(q) {
  const [x, y, z, w] = q;
  const up = [2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x)];
  let best = 1, v = -2;
  for (const f of FACES) {
    const s = f.d[0] * up[0] + f.d[1] * up[1] + f.d[2] * up[2];
    if (s > v) { v = s; best = f.n; }
  }
  return best;
}

function quatFaceUp(n) {
  const h = Math.SQRT1_2;
  const base = {
    2: [0, 0, 0, 1], 5: [1, 0, 0, 0],
    1: [0, 0, h, h], 6: [0, 0, -h, h],
    3: [-h, 0, 0, h], 4: [h, 0, 0, h],
  }[n];
  const a = Math.random() * Math.PI;
  return mulQ([0, Math.sin(a), 0, Math.cos(a)], base);
}

/** Dé posé au hasard sous le gobelet ; face = 0 si elle est inconnue. */
export function newDie(cfg, face = 0) {
  const r = (cfg.rOpen - cfg.die) * 0.75 * Math.sqrt(Math.random());
  const a = Math.random() * 2 * Math.PI;
  const q = quatFaceUp(face || 1 + Math.floor(Math.random() * 6));
  normQ(q);
  return { p: [r * Math.cos(a), cfg.die / 2, r * Math.sin(a)], v: [0, 0, 0], q, w: [0, 0, 0], hit: 0, env: 0 };
}

/**
 * Avance un dé d'un pas. cup = {x, y, a, vx, vy, va}. Le gobelet est convexe :
 * tester les 8 sommets du dé contre l'intérieur suffit.
 * d.hit reçoit la vitesse du plus fort choc (m/s).
 */
export function stepDie(d, cup, cfg) {
  const { p, v, q, w } = d;
  const h = cfg.die / 2, invI = 6 / (cfg.die * cfg.die);
  // 'auto' : posé, le dé frotte sur la table ; dès que le gobelet décolle, il est emporté avec lui.
  const table = cfg.mode === 'table' || (cfg.mode === 'auto' && cup.y <= LIFT);
  const cx = cup.x, cy = table ? 0 : cfg.mode === 'auto' ? cup.y - LIFT : cup.y, ang = table ? 0 : cup.a;
  const cvx = cup.vx, cvy = table ? 0 : cup.vy, cva = table ? 0 : cup.va;
  const ca = Math.cos(ang), sa = Math.sin(ang);
  const slope = (cfg.rOpen - cfg.rBase) / cfg.height, nl = 1 / Math.hypot(1, slope);

  v[1] -= G * DT;
  p[0] += v[0] * DT; p[1] += v[1] * DT; p[2] += v[2] * DT;
  const hx = w[0] * DT / 2, hy = w[1] * DT / 2, hz = w[2] * DT / 2;
  const x0 = q[0], y0 = q[1], z0 = q[2], w0 = q[3];
  q[0] += hx * w0 + hy * z0 - hz * y0;
  q[1] += hy * w0 + hz * x0 - hx * z0;
  q[2] += hz * w0 + hx * y0 - hy * x0;
  q[3] -= hx * x0 + hy * y0 + hz * z0;
  normQ(q);

  const [x, y, z, s] = q;
  const m00 = 1 - 2 * (y * y + z * z), m01 = 2 * (x * y - s * z), m02 = 2 * (x * z + s * y);
  const m10 = 2 * (x * y + s * z), m11 = 1 - 2 * (x * x + z * z), m12 = 2 * (y * z - s * x);
  const m20 = 2 * (x * z - s * y), m21 = 2 * (y * z + s * x), m22 = 1 - 2 * (x * x + y * y);

  let hit = 0;
  const fix = (nx, ny, nz, depth) => {
    p[0] += nx * depth * 0.7; p[1] += ny * depth * 0.7; p[2] += nz * depth * 0.7;
  };
  const impulse = (rx, ry, rz, nx, ny, nz, sx, sy) => {
    const ux = v[0] + w[1] * rz - w[2] * ry - sx;
    const uy = v[1] + w[2] * rx - w[0] * rz - sy;
    const uz = v[2] + w[0] * ry - w[1] * rx;
    const vn = ux * nx + uy * ny + uz * nz;
    if (vn >= 0) return;
    if (-vn > hit) hit = -vn;
    let ax = ry * nz - rz * ny, ay = rz * nx - rx * nz, az = rx * ny - ry * nx;
    const e = -vn > 0.12 ? cfg.bounce : 0;
    const j = -(1 + e) * vn / (1 + invI * (ax * ax + ay * ay + az * az));
    let tx = ux - vn * nx, ty = uy - vn * ny, tz = uz - vn * nz;
    const tl = Math.hypot(tx, ty, tz);
    let k = 0;
    if (tl > 1e-6) {
      tx /= tl; ty /= tl; tz /= tl;
      ax = ry * tz - rz * ty; ay = rz * tx - rx * tz; az = rx * ty - ry * tx;
      k = -Math.min(cfg.friction * j, tl / (1 + invI * (ax * ax + ay * ay + az * az)));
    }
    const jx = j * nx + k * tx, jy = j * ny + k * ty, jz = j * nz + k * tz;
    v[0] += jx; v[1] += jy; v[2] += jz;
    w[0] += invI * (ry * jz - rz * jy);
    w[1] += invI * (rz * jx - rx * jz);
    w[2] += invI * (rx * jy - ry * jx);
  };

  for (let it = 0; it < 2; it++) {
    for (let i = 0; i < 8; i++) {
      const lx = i & 1 ? h : -h, ly = i & 2 ? h : -h, lz = i & 4 ? h : -h;
      const rx = m00 * lx + m01 * ly + m02 * lz;
      const ry = m10 * lx + m11 * ly + m12 * lz;
      const rz = m20 * lx + m21 * ly + m22 * lz;
      const dx = p[0] + rx - cx, dy = p[1] + ry - cy, dz = p[2] + rz;
      const ux = ca * dx + sa * dy, uy = -sa * dx + ca * dy; // repère du gobelet
      const wx = cvx - cva * dy, wy = cvy + cva * dx;        // vitesse de la paroi
      if (uy < 0) {
        if (!it) fix(-sa, ca, 0, -uy);
        impulse(rx, ry, rz, -sa, ca, 0, table ? 0 : wx, table ? 0 : wy);
      } else if (uy > cfg.height) {
        if (!it) fix(sa, -ca, 0, uy - cfg.height);
        impulse(rx, ry, rz, sa, -ca, 0, wx, wy);
      }
      const rad = Math.hypot(ux, dz), lim = cfg.rOpen - slope * Math.min(Math.max(uy, 0), cfg.height);
      if (rad > lim) {
        const nx = -ux / rad * nl, ny = -slope * nl, nz = -dz / rad * nl;
        const gx = ca * nx - sa * ny, gy = sa * nx + ca * ny;
        if (!it) fix(gx, gy, nz, rad - lim);
        impulse(rx, ry, rz, gx, gy, nz, wx, wy);
      }
    }
  }
  const damp = 1 - 0.4 * DT;
  w[0] *= damp; w[1] *= damp; w[2] *= damp;
  d.hit = hit;
}

/**
 * Ce que la caméra ne mesure pas bien : échelle du geste, inclinaison du poignet, matière du dé.
 * Chaque dé virtuel en essaie une version différente.
 */
export function newQuirks(cfg) {
  return { gain: Math.exp(0.25 * gauss()), tilt: 5 * gauss(), swing: 5 * gauss(), bounce: Math.min(.7, Math.max(.2, cfg.bounce + .1 * gauss())), friction: Math.min(.6, Math.max(.12, cfg.friction + .1 * gauss())) };
}
/** Pose du gobelet vue par un dé virtuel donné. */
export function quirkyCup(c, k) {
  const y = Math.max(0, c.y - LIFT); // l'inclinaison ne commence qu'une fois le gobelet décollé
  const lim = (v) => Math.max(-1.2, Math.min(1.2, v)), a = lim(k.tilt * c.x * Math.min(1, y / .02) + k.swing * y);
  return { x: c.x * k.gain, y: c.y <= LIFT ? c.y : LIFT + y * k.gain, a, vx: c.vx * k.gain, vy: c.vy * k.gain, va: y > 0 && Math.abs(a) < 1.2 ? k.tilt * c.vx * Math.min(1, y / .02) + k.swing * c.vy : 0 };
}

/** Trajectoire du gobelet : échantillons horodatés, lus par interpolation. */
export class CupPath {
  constructor() { this.s = []; }
  push(t, x, y = 0, a = 0) {
    const l = this.s[this.s.length - 1];
    if (l && t <= l.t) return;
    this.s.push({ t, x, y, a });
    if (this.s.length > 400) this.s.splice(0, 200);
  }
  at(t) {
    const s = this.s, n = s.length;
    if (!n) return { x: 0, y: 0, a: 0, vx: 0, vy: 0, va: 0 };
    let i = n - 1;
    while (i > 0 && s[i].t > t) i--;
    const A = s[i], B = s[i + 1];
    if (!B || t < A.t) return { x: A.x, y: A.y, a: A.a, vx: 0, vy: 0, va: 0 };
    const d = B.t - A.t, k = (t - A.t) / d;
    return {
      x: A.x + (B.x - A.x) * k, y: A.y + (B.y - A.y) * k, a: A.a + (B.a - A.a) * k,
      vx: (B.x - A.x) / d, vy: (B.y - A.y) / d, va: (B.a - A.a) / d,
    };
  }
}

export const hitLoudness = (v) => Math.min(1, v / 0.8);

const SLICE = 0.02, DECAY = Math.exp(-SLICE / 0.04), SIGMA = 0.33;

/**
 * Des centaines de dés virtuels suivent le même gobelet. Ceux dont les chocs
 * tombent en même temps que les bruits entendus sont gardés et recopiés.
 */
export class DicePredictor {
  constructor(cfg = {}, count = 160) {
    this.cfg = { ...DEFAULTS, ...cfg };
    this.count = count;
    this.sigma = this.cfg.sigma || SIGMA; // plus grand = le son pèse moins
    this.reset(0, 0);
  }
  reset(t, face = 0) {
    this.t = t;
    this.parts = Array.from({ length: this.count }, () => { const d = newDie(this.cfg, face); if (this.cfg.mode === 'auto') { d.k = newQuirks(this.cfg); d.cfg = { ...this.cfg, bounce: d.k.bounce, friction: d.k.friction }; } return d; });
    this.logw = new Float64Array(this.count);
    this.sound = []; this.heard = 0; this.slice = t + SLICE; this.useSound = true;
    this.best = 0;
  }
  /** Bruit de choc entendu : force entre 0 et 1. */
  hear(t, force) { this.sound.push({ t, force }); }

  advance(to, path) {
    while (this.t + DT <= to) {
      this.t += DT;
      const cup = path.at(this.t);
      for (const d of this.parts) {
        stepDie(d, d.k ? quirkyCup(cup, d.k) : cup, d.cfg || this.cfg);
        const l = hitLoudness(d.hit);
        if (l > 0.12 && l > d.env) d.env = l;
      }
      if (this.t >= this.slice) { this.slice += SLICE; if (this.useSound) this.compare(); }
    }
  }
  compare() {
    this.heard *= DECAY;
    while (this.sound.length && this.sound[0].t <= this.t) this.heard = Math.max(this.heard, this.sound.shift().force);
    let max = -Infinity;
    this.parts.forEach((d, i) => {
      const e = this.heard - d.env;
      this.logw[i] -= e * e / (2 * this.sigma ** 2);
      d.env *= DECAY;
      if (this.logw[i] > max) { max = this.logw[i]; this.best = i; }
    });
    for (let i = 0; i < this.count; i++) this.logw[i] -= max;
    const w = this.weights();
    let sq = 0; for (const x of w) sq += x * x;
    if (1 / sq < this.count / 3) this.resample(w);
  }
  weights() {
    const w = Array.from(this.logw, Math.exp), sum = w.reduce((a, b) => a + b, 0);
    return w.map((x) => x / sum);
  }
  resample(w) {
    const out = [], n = this.count, u = Math.random() / n;
    let c = w[0], i = 0, best = 0;
    for (let k = 0; k < n; k++) {
      while (u + k / n > c && i < n - 1) c += w[++i];
      const s = this.parts[i];
      const speed = Math.hypot(...s.v), spin = Math.hypot(...s.w);
      const first = i === this.best && !out.keep;
      if (first) { out.keep = true; best = k; }
      const jv = first ? 0 : 0.06 * speed, jw = first ? 0 : 0.08 * spin;
      out.push({
        p: [...s.p], q: [...s.q], hit: s.hit, env: s.env, k: s.k, cfg: s.cfg,
        v: s.v.map((x) => x + jv * gauss()), w: s.w.map((x) => x + jw * gauss()),
      });
    }
    this.parts = out; this.logw.fill(0); this.best = best;
  }
  /** Probabilité de chaque face, index 0 = face 1. */
  probabilities() {
    const p = new Array(6).fill(1 / (this.count + 6)), w = this.weights();
    this.parts.forEach((d, i) => { p[upFace(d.q) - 1] += w[i] * this.count / (this.count + 6); });
    return p;
  }
  prediction() {
    const p = this.probabilities(), face = p.indexOf(Math.max(...p)) + 1, w = this.weights();
    let show = -1, m = -1;
    this.parts.forEach((d, i) => { if (upFace(d.q) === face && w[i] > m) { m = w[i]; show = i; } });
    return { face, p, show };
  }
}

/** Geste de démonstration : secousses gauche-droite qui s'amortissent. */
export function shakeGesture(strength = 1, seconds = 2.5) {
  const f = 1.6 + Math.random() * 1.2, ph = Math.random() * 0.5, A = 0.05 * strength;
  const f2 = 0.7 + Math.random();
  return (t) => {
    if (t <= 0 || t >= seconds) return 0;
    const env = Math.min(1, t / 0.3) * Math.min(1, (seconds - t) / 0.5);
    return A * env * (Math.sin(2 * Math.PI * (f * t) + ph) + 0.35 * Math.sin(2 * Math.PI * f2 * t));
  };
}
