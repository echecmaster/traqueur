"""python flips.py GRAINE NOMBRE IPS : simule des lancers complets avec des pièces jamais apprises et les envoie à tracker.mjs (stdout)."""
import json, sys, os
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '../train'))
from synth import *

seed, N, FPS = int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3]); W, H = 360, 640; tex, bg = load(True); out = sys.stdout.buffer
for k in range(N):
    r = np.random.default_rng([seed, k]); C = Coin(tex, r); d = r.uniform(30, 62); base = backdrop(bg, r, W, H); ks = settings(r); q = int(r.integers(55, 95)); nz = r.uniform(1, 6); soft = r.uniform(.2, .8)
    x0, y0 = r.uniform(120, 240), r.uniform(430, 540); T = r.uniform(.34, .72); rise = min(y0 - d * .7, r.uniform(5, 11) * d); g = 8 * rise / T ** 2; vy = -g * T / 2; vx = r.normal(0, 2) * d
    hz = r.uniform(3, 20); expo = r.uniform(1 / 400, .6 / FPS); side = 1 if r.random() < .5 else -1; a = r.normal(0, .35)
    R0 = rot([1, 0, 0], r.normal(.45, .2)) @ (np.eye(3) if side > 0 else rot([1, 0, 0], np.pi)) @ rot([0, 0, 1], r.uniform(0, 6.28)); ax = np.array([np.cos(a), np.sin(a), r.normal(0, .15)]); w = hz * 2 * np.pi * (1 if r.random() < .5 else -1)
    t0, hold, hide = r.uniform(1.1, 1.5), 1., r.uniform(.1, .5) if r.random() < .5 else 0; Rl = rot(ax, w * T) @ R0; pile = Rl[2, 2] > 0
    Rf = rot([1, 0, 0], r.normal(.3, .2)) @ (np.eye(3) if pile else rot([1, 0, 0], np.pi)) @ rot([0, 0, 1], r.uniform(0, 6.28)); n = int((t0 + T + hide + hold) * FPS); s1, s2 = r.integers(1 << 30, size=2)
    x1, y1 = x0 + vx * T, y0; meta = dict(w=W, h=H, n=n, fps=FPS, t0=t0, t1=t0 + T, start='pile' if R0[2, 2] > 0 else 'face', land='pile' if pile else 'face', hz=hz, nz=abs(float(Rl[2, 2])), d=d, value=C.value, nz0=float(R0[2, 2]), ts=[float((rot(ax, w * T * i / 200) @ R0)[2, 2]) for i in range(201)])
    out.write((json.dumps(meta) + '\n').encode())
    for i in range(n):
        t = i / FPS; im = base.copy()
        if t < t0: finger(im, np.random.default_rng(s1), x0, y0 + d * .4, d); blend(im, C, R0, ax, 0, x0, y0, 0, 0, d, 0, 1)
        elif t < t0 + T: u = t - t0; blend(im, C, rot(ax, w * u) @ R0, ax, w, x0 + vx * u, y0 + vy * u + g * u * u / 2, vx, vy + g * u, d, expo, int(np.clip(hz * 6.3 * expo * 4, 3, 10)))
        else:
            for z in range(3): finger(im, np.random.default_rng(int(s2) + z), x1, y1, d * 1.3)
            if t > t0 + T + hide: blend(im, C, Rf, ax, 0, x1, y1, 0, 0, d, 0, 1)
        gg, wb, c, b = ks; o = np.clip(((im / 255) * wb * gg - .5) * c + .5 + b, 0, 1) * 255; o = cv2.GaussianBlur(o, (0, 0), soft) + r.normal(0, nz, (H, W, 1)); o = cv2.imdecode(cv2.imencode('.jpg', np.clip(o, 0, 255).astype(np.uint8), [1, q])[1], 1)
        out.write(np.dstack([o, np.full((H, W), 255, np.uint8)]).tobytes())
