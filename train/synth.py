"""Mouvements de synthèse : une main trace une majuscule, on ne voit que le haut du stylo."""
import json, os, numpy as np
D = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'letters.json'))); NAMES = list(D) + ['']   # '' = simple déplacement
N = 72
def curve(p, n=14):
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); t = np.linspace(0, 1, n, endpoint=False)[:, None]; out = []
    for a, b, c, d in zip(q, q[1:], q[2:], q[3:]): out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
    return np.vstack(out + [p[-1:]])
def dense(p, step=.02):
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]; n = max(2, int(d[-1] / step)); s = np.linspace(0, d[-1], n)
    return np.c_[np.interp(s, d, p[:, 0]), np.interp(s, d, p[:, 1])]
def smooth(x, k):
    if k < 2: return x
    w = np.hanning(k + 2)[1:-1]; w /= w.sum(); return np.column_stack([np.convolve(np.pad(c, (k // 2, k - 1 - k // 2), 'edge'), w, 'valid') for c in x.T])
def sample(r):
    """Renvoie (points à 30 images/s, stylo posé 0/1, classe)."""
    k = r.integers(len(NAMES)); asp = r.uniform(.55, 1.05); pen, pts = [], []
    travel = NAMES[k] == ''; lead = travel or r.random() < .6
    v = None if travel else D[NAMES[k]][r.integers(len(D[NAMES[k]]))]; strokes = []; messy = r.uniform(.02, .085)
    if v:
        for s in v:
            p = np.array(s[1:], float).reshape(-1, 2) + r.normal(0, messy, (len(s) // 2, 2)); strokes.append((curve(p) if s[0] else p) * [asp, 1])
    first = strokes[0][0] if v else np.array([0, r.uniform(-.1, 1)])
    if lead: # la main arrive depuis la lettre précédente, à gauche
        far = r.uniform(.12, 1.1) if not travel else r.uniform(.15, 1.6); o = first - [far, -r.uniform(-.1, 1) + first[1]]
        if travel and r.random() < .25: o = first + [r.uniform(.5, 4), r.uniform(-1.3, .4)]   # retour à la ligne
        strokes.insert(0, np.array([o, first])); 
    up = r.uniform(0, .28) * (r.random() < .75); side = r.normal(0, .06)
    prev = None
    for i, s in enumerate(strokes):
        lifted = lead and i == 0
        if prev is not None and np.hypot(*(s[0] - prev)) > .02:
            g = dense(np.array([prev, s[0]])); pts.append(g); pen.append(np.zeros(len(g)))
        g = dense(s); pts.append(g); pen.append(np.full(len(g), 0. if lifted else 1.)); prev = s[-1]
    p, z = np.vstack(pts), np.concatenate(pen)
    lift = np.convolve(np.pad(1 - z, 6, 'edge'), np.hanning(13) / np.hanning(13).sum(), 'valid')
    p = p + lift[:, None] * [side, -up]                          # lever le stylo décale le capuchon dans l'image
    # vitesse : lente dans les virages, plus vive stylo levé
    d = np.gradient(smooth(p, 5), axis=0); a = np.unwrap(np.arctan2(d[:, 1], d[:, 0])); c = np.abs(np.gradient(a)); c = np.convolve(np.pad(c, 4, 'edge'), np.ones(9) / 9, 'valid')
    sp = r.uniform(.8, 3.2) / (1 + r.uniform(1, 9) * c) * np.where(z > .5, 1, r.uniform(1, 2.2)); dt = np.hypot(*np.gradient(p, axis=0).T) / np.maximum(sp, .15); t = np.cumsum(dt); t -= t[0]
    n = max(8, int(t[-1] * 30)); q = np.linspace(0, t[-1], n); p = np.c_[np.interp(q, t, p[:, 0]), np.interp(q, t, p[:, 1])]; z = np.interp(q, t, z)
    p = smooth(p, int(r.integers(1, 8)))
    base = smooth(p, min(n | 1, 15) ); g = r.uniform(.1, 1.2); p = base + (p - base) * g     # les doigts font pivoter le stylo : les petits gestes passent moins bien
    th, sh = r.normal(0, .17), r.normal(0, .24); A = np.array([[np.cos(th), -np.sin(th)], [np.sin(th), np.cos(th)]]) @ np.array([[r.uniform(.6, 1.5), sh], [r.normal(0, .06), 1]])
    p = p @ A.T; w = np.linspace(0, 1, n)[:, None]; p = p + r.normal(0, .09, 2) * np.sin(w * r.uniform(1, 5) + r.uniform(0, 6)) + r.normal(0, r.uniform(0, .022), (n, 2))
    return p, z, k
def features(p, z=None):
    """Même calcul que features() dans reader.js."""
    d = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]; L = max(d[-1], 1e-6); s = np.linspace(0, L, N); d = d + np.arange(len(d)) * 1e-9
    q = np.c_[np.interp(s, d, p[:, 0]), np.interp(s, d, p[:, 1])]; t = np.interp(s, d, np.arange(len(p)) / 30)
    lo, hi = q.min(0), q.max(0); e = max((hi - lo).max(), 1e-6); x = (q - (lo + hi) / 2) / e; u = np.gradient(q, axis=0); u /= np.maximum(np.hypot(*u.T), 1e-6)[:, None]
    v = np.gradient(t); v = np.clip(np.log((L / N) / np.maximum(v, 1e-3) / e + .05), -3, 3) / 2
    f = np.c_[x * 2, u, v, np.linspace(-1, 1, N)].T.astype('f4')
    return (f, (np.interp(s, d, z) > .5).astype('f4')) if z is not None else f
def batch(args):
    seed, n = args; r = np.random.default_rng(seed); F, Z, K = [], [], []
    while len(F) < n:
        p, z, k = sample(r); f, zz = features(p, z)
        if np.isfinite(f).all(): F.append(f); Z.append(zz); K.append(k)
    return np.stack(F), np.stack(Z), np.array(K)
