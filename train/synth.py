"""Fabrique des images de pièces de 1 et 2 euros tenues ou lancées, à partir de photos de vraies pièces.

COINS = dossier qui contient tex.pkl (faces détourées 128x128 : type, image RVB, réservée au contrôle, numéro) et bg/ (décors).
Convention : l'état d'une pièce est une matrice de rotation ; sa normale +z sort du côté PILE (le chiffre). z pointe vers la caméra.
"""
import glob, os, pickle
import cv2
import numpy as np

cv2.setNumThreads(1)
ROOT = os.environ['COINS']
T = 128
yy, xx = np.mgrid[0:T, 0:T].astype(np.float32); rad = np.hypot(xx - 63.5, yy - 63.5) / 64
RING, CORE = (rad > .8) & (rad < .96), rad < .66
VAL_BG = ('DhQZ', 'Dd8L', 'DbbM', 'Dgyh')


def load(val):  # ALL=1 : dernière passe, avec aussi les pièces de contrôle
    tex = {k: [] for k in ('2P', '2F', '1P', '1F', 'X')}
    for k, t, v, i in pickle.load(open(f'{ROOT}/tex.pkl', 'rb')):
        v = v or i in (433, 560)
        if v == val or (not val and os.environ.get('ALL')): tex[k].append(t.astype(np.float32))
    bg = [cv2.imread(f)[..., ::-1] for f in sorted(glob.glob(f'{ROOT}/bg/*.jpg')) if any(b in f for b in VAL_BG) == val]
    return tex, bg


def rot(axis, a):
    axis = np.asarray(axis, float) / (np.linalg.norm(axis) + 1e-9); x, y, z = axis; K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K


def recolor(t, ref, r):
    """Donne à la gravure t les teintes d'une autre pièce : la couleur ne doit pas trahir la face."""
    # même gravure sous une autre lumière : ombres plus ou moins fortes, parfois inversées
    lo = cv2.GaussianBlur(t, (0, 0), 3.5); k = r.uniform(.6, 1.9) * (-1 if r.random() < .35 else 1); a = r.uniform(0, 6.28); lit = 1 + r.uniform(0, .35) * (np.cos(a) * (xx - 63.5) + np.sin(a) * (yy - 63.5)) / 64
    t = (lo + (t - lo) * k) * lit[..., None]; w = np.clip((rad - .72) / .05, 0, 1)[..., None]; part = []
    for m in (CORE, RING):
        a, b = t[m], ref[m]; g = np.clip(b.std() / (a.std() + 3), .5, 1.8); part.append((t - a.mean(0)) * g * r.uniform(.8, 1.3) + b.mean(0))
    return part[0] * (1 - w) + part[1] * w


class Coin:
    """Une pièce avec ses deux faces, prête à être dessinée dans n'importe quelle pose."""

    def __init__(self, tex, r, value=None):
        self.value = value or (2 if r.random() < .62 else 1); v = str(self.value); pick = lambda k: tex[k][r.integers(len(tex[k]))]
        ref = pick(v + r.choice(['P', 'F'])); self.faces = [recolor(pick(v + 'P'), ref, r), recolor(pick(v + 'F'), ref, r)]
        self.edge = ref[RING].mean(0) * r.uniform(.5, 1.05); self.light = r.normal(0, 1, 3) * [1, 1, .7] + [0, -.5, .8]; self.light /= np.linalg.norm(self.light)
        self.shine, self.amb, self.pow = r.uniform(.2, 1.3), r.uniform(.45, .85), r.uniform(2, 14); self.pyr = [self._mips(np.clip(f, 0, 255)) for f in self.faces]

    @staticmethod
    def _mips(t):
        o = [t.astype(np.float32)]
        while o[-1].shape[0] > 16: o.append(cv2.resize(o[-1], None, fx=.5, fy=.5, interpolation=cv2.INTER_AREA))
        return o

    def draw(self, acc, R, x, y, d):
        """Ajoute la pièce (diamètre d) à acc = [couleur prémultipliée, alpha]."""
        h, w = acc[1].shape; n = R[:, 2]; side = 0 if n[2] >= 0 else 1; N = n if side == 0 else -n; rr = d / 2
        k = 0
        while k < 3 and d < T / 2 ** (k + 1) * .9: k += 1
        t = self.pyr[side][k]; s = t.shape[0] / 2
        ex, ey = R[:2, 0] * (1 if side == 0 else -1), R[:2, 1]  # face : vue de l'autre côté
        thick = .085 * d; e = np.array([-N[0], -N[1]]) * thick
        lo = np.floor([x - rr - thick - 2, y - rr - thick - 2]).astype(int); hi = np.ceil([x + rr + thick + 2, y + rr + thick + 2]).astype(int)
        lo, hi = np.maximum(lo, 0), np.minimum(hi, [w, h])
        if (hi <= lo).any(): return
        W, H = hi - lo; sub = (slice(lo[1], hi[1]), slice(lo[0], hi[0])); col, al = acc[0][sub], acc[1][sub]
        q = max(.02, abs(N[2])); half = N[2] * self.light[2] + N[0] * self.light[0] + N[1] * self.light[1]
        spec = self.shine * max(0, half) ** self.pow; lum = self.amb + .35 * max(0, half) + spec * .6
        # tranche : le disque du fond puis le corps
        E = np.zeros((H, W), np.float32); c = np.array([x, y]) - lo; ang = np.degrees(np.arctan2(N[1], N[0]))
        for f in np.linspace(1, 0, max(2, int(np.hypot(*e)) + 1)):
            p = c + e * f; cv2.ellipse(E, (int(p[0] * 16), int(p[1] * 16)), (max(8, int(rr * q * 16)), int(rr * 16)), ang, 0, 360, 1., -1, cv2.LINE_AA, 4)
        a = E[..., None]; tone = self.edge * (.45 + .5 * self.amb + .5 * self.shine * abs(self.light[0])); col[:] = col * (1 - a) + tone * a; al[:] = al * (1 - E) + E
        if q > .05:
            A = np.stack([ex, ey], 1) * rr / s; M = np.column_stack([A, c - A @ [s - .5, s - .5]]).astype(np.float32)
            im = cv2.warpAffine(t, M, (int(W), int(H)), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
            F = np.zeros((H, W), np.float32); cv2.ellipse(F, (int(c[0] * 16), int(c[1] * 16)), (max(8, int(rr * q * 16)), int(rr * 16)), ang, 0, 360, 1., -1, cv2.LINE_AA, 4)
            col[:] = col * (1 - F[..., None]) + np.clip(im * lum + spec * 70, 0, 262) * F[..., None]


def finger(img, r, x, y, d, over=None):
    """Un doigt ou une paume couleur peau près de la pièce."""
    h, w = img.shape[:2]; tone = np.array([224, 172, 140.]) * r.uniform(.25, 1.1) * [1, r.uniform(.88, 1.05), r.uniform(.8, 1.1)]
    a = r.uniform(0, 2 * np.pi); wd = d * r.uniform(.45, 1.3); off = d * r.uniform(.3, .8) + (wd / 2 if over else 0) - (d * r.uniform(0, .35) if over else 0)
    p = np.array([x + np.cos(a) * off, y + np.sin(a) * off]); b = a + r.normal(0, .8); q = p + np.array([np.cos(b), np.sin(b)]) * d * r.uniform(1, 5)
    m = np.zeros((h, w), np.float32); cv2.line(m, tuple(int(v * 8) for v in p), tuple(int(v * 8) for v in q), 1., max(2, int(wd)), cv2.LINE_AA, 3)
    s = cv2.GaussianBlur(m, (0, 0), max(.6, wd / 5)); m = cv2.GaussianBlur(m, (0, 0), .6); img[:] = img * (1 - m[..., None]) + tone * (.55 + .5 * s[..., None]) * m[..., None]


def backdrop(bg, r, w, h):
    b = bg[r.integers(len(bg))]; H, W = b.shape[:2]; k = r.uniform(.45, 1) * min(H / h, W / w); ch, cw = int(h * k), int(w * k); y, x = r.integers(H - ch + 1), r.integers(W - cw + 1)
    o = cv2.resize(b[y:y + ch, x:x + cw], (w, h), interpolation=cv2.INTER_AREA if k > 1 else cv2.INTER_LINEAR).astype(np.float32)
    if r.random() < .5: o = o[:, ::-1].copy()
    u = r.random()
    if u < .12: o = o * .12 + r.uniform(20, 235, 3)
    elif u < .3: o = o * .25 + np.array([224, 172, 140.]) * r.uniform(.3, 1.05) * .75  # gros plan de paume
    if r.random() < .3: o = cv2.GaussianBlur(o, (0, 0), r.uniform(.5, 4))
    return o


def camera(img, r, k):
    """Réglages, bruit et compression d'une caméra."""
    g, w, c, b = k; o = (img / 255) * w * g; o = np.clip((o - .5) * c + .5 + b, 0, 1) * 255; h, wd = o.shape[:2]
    if r.random() < .35: o = cv2.GaussianBlur(o, (0, 0), r.uniform(.3, 1.1))
    n = r.uniform(0, 9); o = o + r.normal(0, n, (h, wd, 1)) + r.normal(0, n * .5, (h, wd, 3))
    o = np.clip(o, 0, 255).astype(np.uint8)
    if r.random() < .6: o = cv2.imdecode(cv2.imencode('.jpg', o, [1, int(r.integers(35, 95))])[1], 1)
    return o


def settings(r): return r.uniform(.55, 1.4), r.uniform(.82, 1.18, 3), r.uniform(.7, 1.35), r.normal(0, .05)


def blend(base, coin, R0, axis, w, x, y, vx, vy, d, expo, steps):
    """Pièce photographiée pendant `expo` secondes : moyenne de plusieurs instants. w en rad/s, vitesse en px/s."""
    acc = [np.zeros_like(base), np.zeros(base.shape[:2], np.float32)]
    for i in range(steps):
        t = ((i + .5) / steps - .5) * expo; c = [np.zeros_like(base), np.zeros(base.shape[:2], np.float32)]
        coin.draw(c, rot(axis, w * t) @ R0, x + vx * t, y + vy * t, d); acc[0] += c[0]; acc[1] += c[1]
    base *= (1 - acc[1] / steps)[..., None]; base += acc[0] / steps; return base


def pose(r, flat):
    """Pose au hasard. flat : pièce posée, vue de trois quarts au plus."""
    tilt = min(1.35, abs(r.normal(0, .5))) if flat else np.arccos(r.uniform(0, 1)); a = r.uniform(0, 2 * np.pi)
    R = rot([np.cos(a), np.sin(a), 0], tilt) @ rot([0, 0, 1], r.uniform(0, 2 * np.pi)); return R @ rot([1, 0, 0], np.pi) if r.random() < .5 else R


def cent(tex, r):
    c = Coin.__new__(Coin); t = tex['X'][r.integers(len(tex['X']))]; c.faces = [t, t]; c.edge = t[RING].mean(0) * .8; c.light = np.array([0, -.4, .9]); c.shine, c.amb, c.pow = r.uniform(.2, 1), .75, 5; c.pyr = [Coin._mips(t)] * 2; return c


def scene(tex, bg, r, w, h, d=None, center=None, coin=True, flight=None):
    """Rend (image, image précédente, étiquette). étiquette = x, y, d, cosinus signé (+ = pile visible), valeur ou None."""
    b = backdrop(bg, r, w, h); fly = r.random() < .5 if flight is None else flight; d = d or float(np.exp(r.uniform(np.log(9), np.log(84))))
    x, y = center if center else (r.uniform(d * .3, w - d * .3), r.uniform(d * .3, h - d * .3)); fps = r.choice([30, 60]); label = None
    for _ in range(r.choice([0, 0, 0, 1, 2])):
        q = pose(r, True); cx, cy = r.uniform(0, w), r.uniform(0, h); k = d * r.uniform(.6, .95)
        if np.hypot(cx - x, cy - y) > (d + k) * .55: blend(b, cent(tex, r), q, [1, 0, 0], 0, cx, cy, 0, 0, k, 0, 1)
    prev = b.copy()
    if not fly:
        for _ in range(r.choice([0, 1, 2, 3])): finger(b, r, x, y, d); prev = b.copy()
    if coin:
        C = Coin(tex, r); R = pose(r, not fly); ax = r.normal(0, 1, 3)
        if fly:
            ax = np.cross(R[:, 2], ax); sp = r.uniform(1, 26) * 2 * np.pi; v = d * r.uniform(0, 75); a = np.pi / 2 + r.normal(0, .25) + (np.pi if r.random() < .5 else 0); vx, vy = v * np.cos(a), v * np.sin(a); ex = np.exp(r.uniform(np.log(1 / 500), np.log(1 / fps)))
            st = int(np.clip(max(sp * ex * 4, v * ex / d * 10), 2, 14))
        else: sp = r.uniform(-3, 3); vx, vy = r.normal(0, d * 1.2, 2); ex = 1 / 60; st = 2 if d < 30 else 3
        blend(b, C, R, ax, sp, x, y, vx, vy, d, ex, st); dt = 1 / fps
        if r.random() < .8: blend(prev, C, rot(ax, -sp * dt) @ R, ax, sp, x - vx * dt, y - vy * dt, vx, vy, d, ex, 2)
        if not fly and r.random() < .45:
            s = r.bit_generator.state
            finger(b, r, x, y, d, True); r.bit_generator.state = s; finger(prev, r, x, y, d, True)
        label = (x, y, d, float(R[2, 2]), C.value)
    k = settings(r)
    if r.random() < .3: prev = np.roll(prev, tuple(r.integers(-2, 3, 2)), (0, 1))
    return camera(b, r, k), camera(prev, r, k), label
