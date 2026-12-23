"""python make.py find|read train|val N : fabrique N images avec 4 processus."""
import os, sys
from multiprocessing import Pool
from synth import *

kind, split, N = sys.argv[1], sys.argv[2], int(sys.argv[3]); SZ, CH = (128, 4) if kind == 'find' else (64, 3)


def part(k):
    tex, bg = load(split == 'val'); r = np.random.default_rng([k + (90 if os.environ.get('ALL') else 0), len(kind) + (split == 'val') * 7, ord(kind[0])]); n = N // 4
    X = np.zeros((n, SZ, SZ, CH), np.uint8); Y = np.zeros((n, 5), np.float32)
    for i in range(n):
        if kind == 'find': im, pr, l = scene(tex, bg, r, SZ, SZ, coin=r.random() < .8)
        else:
            d = r.uniform(34, 58); c = tuple(32 + r.normal(0, .07, 2) * d); im, pr, l = scene(tex, bg, r, SZ, SZ, d, c, coin=r.random() < .85, flight=r.random() < .5)
            if r.random() < .5: q = r.uniform(.28, .9); im = cv2.resize(cv2.resize(im, None, fx=q, fy=q, interpolation=cv2.INTER_AREA), (SZ, SZ), interpolation=cv2.INTER_LINEAR)
        X[i, ..., :3] = im
        if CH == 4: X[i, ..., 3] = np.clip((im.astype(np.float32).mean(2) - pr.astype(np.float32).mean(2)) / 2 + 128, 0, 255)
        if l: Y[i] = l
    np.save(f'{ROOT}/{kind}_{split}_{k}x.npy', X); np.save(f'{ROOT}/{kind}_{split}_{k}y.npy', Y)


if __name__ == '__main__':
    with Pool(4) as p: p.map(part, range(4))
