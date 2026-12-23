"""python train.py find|read ÉPOQUES FILS [reprise.pt] : apprend un réseau, garde le meilleur sur les pièces de contrôle."""
import os, sys, time
import numpy as np, torch, torch.nn.functional as F
from nets import finder, reader, relief

R = os.environ['COINS']; kind, EP, TH = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); torch.set_num_threads(TH); torch.manual_seed(1)


def data(split):
    k = range(4); return [torch.from_numpy(np.concatenate([np.load(f'{R}/{kind}_{split}_{i}{c}.npy') for i in k])) for c in 'xy']


def prep(x): x = (x.permute(0, 3, 1, 2).float() / 127.5 - 1).contiguous(memory_format=torch.channels_last); return x if kind == 'find' else relief(x)


def loss_find(o, y):
    B, _, H, W = o.shape; g = torch.arange(H) * 8 + 4.; has = y[:, 2] > 0
    dx, dy = g[None, None] - y[:, 0, None, None], g[None, :, None] - y[:, 1, None, None]; s = (y[:, 2] * .16).clamp(4.5, 12)[:, None, None]
    t = torch.exp(-(dx ** 2 + dy ** 2) / (2 * s ** 2)) * has[:, None, None]; bce = F.binary_cross_entropy_with_logits(o[:, 0], t, reduction='none')
    p = torch.sigmoid(o[:, 0]); foc = (bce * (t - p).abs() ** 1.5 * (1 + 3 * t)).sum((1, 2)).mean()
    w = (t > .5).float(); ld = torch.log(y[:, 2].clamp(min=1) / 24)[:, None, None]; return foc + .5 * (F.smooth_l1_loss(o[:, 1], ld.expand_as(o[:, 1]), reduction='none', beta=.1) * w).sum() / B


def loss_read(o, y):
    o = o[:, :, 0, 0]; has = (y[:, 2] > 0).float(); c = y[:, 3]; w = has * (c.abs() * 1.6).clamp(.05, 1)
    return F.binary_cross_entropy_with_logits(o[:, 0], has) * .5 + (F.binary_cross_entropy_with_logits(o[:, 1], (c > 0).float(), reduction='none') * w).sum() / w.sum() \
        + 2 * (F.smooth_l1_loss(torch.sigmoid(o[:, 2]), c.abs(), reduction='none', beta=.1) * has).sum() / has.sum() + .4 * (F.binary_cross_entropy_with_logits(o[:, 3], (y[:, 4] > 1.5).float(), reduction='none') * has).sum() / has.sum()


@torch.no_grad()
def check(m, X, Y):
    m.eval(); o = torch.cat([m(prep(X[i:i + 256])) for i in range(0, len(X), 256)]); has = Y[:, 2] > 0
    if kind == 'read':
        o = o[:, :, 0, 0]; c = Y[:, 3]; ok = ((o[:, 1] > 0) == (c > 0)).float(); f = lambda q: ok[has & q].mean().item(); d = (torch.sigmoid(o[:, 2]) - c.abs()).abs()[has].mean().item()
        return f(c.abs() > .6), f'face {f(c.abs() > .3):.3f} (de face {f(c.abs() > .8):.3f}, biais {f((c.abs() > .3) & (c.abs() < .6)):.3f}) incl ±{d:.3f} pièce {((o[:, 0] > 0) == has).float().mean():.3f} valeur {((o[:, 3] > 0) == (Y[:, 4] > 1.5)).float()[has].mean():.3f}'
    s, i = o[:, 0].flatten(1).max(1); W = o.shape[3]; x, y = (i % W) * 8 + 4., (i // W) * 8 + 4.; hit = torch.hypot(x - Y[:, 0], y - Y[:, 1]) < (Y[:, 2] * .5).clamp(min=8)
    th = torch.quantile(s[~has], .95); return (hit & has).float().sum().item() / has.sum().item(), f'trouvée {hit[has].float().mean():.3f} ; à 5 % de fausses alertes {(hit & (s > th))[has].float().mean():.3f} (seuil {th:.2f}) ; taille ±{(o[:, 1].flatten(1).gather(1, i[:, None])[:, 0].exp() * 24 / Y[:, 2].clamp(min=1) - 1).abs()[hit & has].median():.3f}'


if __name__ == '__main__':
    m = (finder() if kind == 'find' else reader()).to(memory_format=torch.channels_last); X, Y = data('train'); VX, VY = data('val'); B = 64; N = len(X) // B
    if len(sys.argv) > 4: m.load_state_dict(torch.load(sys.argv[4]))
    op = torch.optim.AdamW(m.parameters(), 3e-3, weight_decay=.02); sch = torch.optim.lr_scheduler.OneCycleLR(op, 4e-3 if kind == 'find' else 1.8e-3, total_steps=N * EP, pct_start=.15); best = 0; t0 = time.time()
    if kind == 'read': from warm import bank, view; WX, WY = bank(False, 14000); TR = torch.from_numpy(np.load(f'{R}/traps.npy')) if os.path.exists(f'{R}/traps.npy') else None
    for e in range(EP):
        m.train(); P = torch.randperm(len(X)); tot = 0
        for i in range(N):
            j = P[i * B:(i + 1) * B].sort().values; x, y = prep(X[j]), Y[j]
            if kind == 'find':  # scènes immobiles, miroirs, contrastes variés
                y = y.clone(); x[torch.rand(B) < .35, 3] = 128 / 127.5 - 1
                if torch.rand(1) < .5: x = x.flip(3); y[:, 0] = 128 - y[:, 0]
                x[:, :3] = (x[:, :3] * (1 + .5 * (torch.rand(B, 1, 1, 1) - .5)) + .4 * (torch.rand(B, 1, 1, 1) - .5)).clamp(-1, 1)
            if kind == 'read':  # moitié images difficiles, moitié vues nettes fabriquées à la volée
                k = torch.randint(len(WX), (B,)); wx, q = view(WX[k], 1, .6); x = torch.cat([x, wx]); y = torch.cat([y, torch.stack([q * 0 + 32, q * 0 + 32, q * 0 + 46, q * (WY[k, 0] * 2 - 1), WY[k, 1] + 1], 1)])
                if TR is not None: x = torch.cat([x, prep(TR[torch.randint(len(TR), (24,))])]); y = torch.cat([y, torch.zeros(24, 5)])  # objets qui trompent le chercheur
            L = (loss_find if kind == 'find' else loss_read)(m(x), y); op.zero_grad(); L.backward(); op.step(); sch.step(); tot += L.item()
        s, msg = check(m, VX, VY); print(e, f'{tot / N:.3f}', msg, f'{time.time() - t0:.0f}s', flush=True)
        if s >= best: best = s; torch.save(m.state_dict(), f'{R}/{kind}.pt')
