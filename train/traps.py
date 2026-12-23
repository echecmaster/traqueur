"""python traps.py : passe le chercheur sur des décors sans pièce de 1 ou 2 € et garde ce qui le trompe -> traps.npy (vignettes) pour le lecteur."""
import torch
from synth import *
from nets import finder

if __name__ == '__main__':
    torch.set_num_threads(2); m = finder(); m.load_state_dict(torch.load(f'{ROOT}/find.pt')); m.eval(); tex, bg = load(False); r = np.random.default_rng(9); out, why = [], []
    for n in range(5200):
        b = bg[r.integers(len(bg))]; H, W = b.shape[:2]; k = r.uniform(.35, 1); w = int(W * k); h = min(H, int(w * r.choice([1, 1.6]))); x, y = r.integers(W - w + 1), r.integers(H - h + 1); im = b[y:y + h, x:x + w].astype(np.float32).copy()
        if r.random() < .35:  # pièces de centimes, disques unis, bouchons
            for _ in range(2):
                d = w * r.uniform(.12, .4); c = cent(tex, r) if len(tex['X']) else None
                if r.random() < .5: t = np.ones((128, 128, 3), np.float32) * r.uniform(20, 240, 3); t += (rad[..., None] < r.uniform(.3, .9)) * r.normal(0, 40, 3); c.faces = [t, t]; c.pyr = [Coin._mips(np.clip(t, 0, 255))] * 2; c.edge = t.mean((0, 1)) * .8
                blend(im, c, pose(r, True), [1, 0, 0], 0, r.uniform(0, w), r.uniform(0, h), 0, 0, d, 0, 1)
        im = camera(im, r, settings(r)); gw = 144; gh = int(round(gw * h / w / 8) * 8); s = cv2.resize(im, (gw, gh), interpolation=cv2.INTER_AREA).astype(np.float32)
        diff = np.clip(128 + r.normal(0, 3, (gh, gw)) + (np.roll(s, r.integers(-2, 3, 2), (0, 1)).mean(2) - s.mean(2)) / 2 * (r.random() < .5), 0, 255)
        with torch.no_grad(): o = m(torch.from_numpy(np.dstack([s, diff]).astype(np.float32)).permute(2, 0, 1)[None] / 127.5 - 1)[0].numpy()
        for i in np.argsort(-o[0].ravel())[:3]:
            v = o[0].ravel()[i]
            if v < -2.2: break
            cy, cx = divmod(int(i), o.shape[2]); f = w / gw; d = 24 * np.exp(o[1, cy, cx]) * f * np.exp(r.normal(0, .08)); q = d * 1.39 / 64; X0, Y0 = (cx * 8 + 4 + r.normal(0, 2)) * f, (cy * 8 + 4 + r.normal(0, 2)) * f
            A = np.float32([[q, 0, X0 - 32 * q], [0, q, Y0 - 32 * q]]); out.append(cv2.warpAffine(cv2.GaussianBlur(im, (0, 0), max(.01, q * .4)), A, (64, 64), flags=cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE)); why.append(v)
    np.save(f'{ROOT}/traps.npy', np.stack(out)); print(len(out), np.mean(why))
    p = r.permutation(len(out))[:96]; cv2.imwrite(f'{ROOT}/traps.jpg', np.vstack([np.hstack([out[i] for i in p[j:j + 16]]) for j in range(0, 96, 16)])[..., ::-1])
