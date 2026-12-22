"""python train/train.py find|read minutes sortie [reprise.pt] [threads] — entraîne le détecteur ou le lecteur de face."""
import sys, time, torch, torch.nn as nn, torch.nn.functional as F
sys.path.insert(0, __file__.rsplit('/', 1)[0]); from synth import *
def net(ch, strides, out):
    L, c = [], 3
    for n, s in zip(ch, strides): L += [nn.Conv2d(c, n, 3, s, 1, bias=False), nn.BatchNorm2d(n), nn.ReLU()]; c = n
    return nn.Sequential(*L, nn.Conv2d(c, out, 1))
NETS = {'find': ([10, 20, 40, 40, 48, 48], [2, 2, 2, 1, 1, 1], 2), 'read': ([20, 40, 64, 80, 96], [1, 2, 2, 2, 1], 7)}
def batch_find(B=48, H=160):
    lo = [9., 18., 40.][int(R(1) * 3)]; size = U(lo, min(lo * 2.1, 64), B); cx, cy = U(4, H - 4, B), U(4, H - 4, B)
    bg = background(B, H); im, _ = paste(bg.clone(), cx, cy, size, (15, 90)); no = R(B) < .15; im[no] = bg[no]
    return finish(im, 1.0), cx, cy, size, no
def loss_find(m, b):
    im, cx, cy, size, no = b; o = m(im - .5); g = o.shape[2]
    y, x = torch.meshgrid(torch.arange(g) * 8 + 3.5, torch.arange(g) * 8 + 3.5, indexing='ij')
    d2 = (x - cx.view(-1, 1, 1)) ** 2 + (y - cy.view(-1, 1, 1)) ** 2; s = (size * .35).clamp(min=5).view(-1, 1, 1)
    t = torch.exp(-d2 / (2 * s * s)) * (~no).view(-1, 1, 1); p = o[:, 0]
    w = (torch.sigmoid(p) - t).abs() ** 1.5 * (1 + 12 * t); l = (F.binary_cross_entropy_with_logits(p, t, reduction='none') * w).sum() / len(im)
    m2 = t > .6; return l + 3 * F.smooth_l1_loss(o[:, 1][m2], (size / 20).log().view(-1, 1, 1).expand_as(t)[m2])
def batch_read(B=128, H=48):
    zoom = U(.85, 1.2, B); size = H / 2.0 * zoom; bg = background(B, H); cx, cy = H / 2 + U(-5, 5, B), H / 2 + U(-5, 5, B)
    im, top = paste(bg.clone(), cx, cy, size); no = R(B) < .14; im[no] = bg[no]; top[no] = 0
    far = R(B) < .04; im[far] = im[far].roll(H // 2, 3); top[far] = 0
    return finish(im, 1.0), top
def loss_read(m, b):
    im, y = b; return F.cross_entropy(m(im - .5).mean((2, 3)), y, label_smoothing=.03)
if __name__ == '__main__':
    kind, mins, out = sys.argv[1], float(sys.argv[2]), sys.argv[3]; torch.set_num_threads(int(sys.argv[5]) if len(sys.argv) > 5 else 2)
    m = net(*NETS[kind])
    if len(sys.argv) > 4: m.load_state_dict(torch.load(sys.argv[4]))  # reprise
    opt = torch.optim.AdamW(m.parameters(), 3e-3, weight_decay=1e-3); t0 = time.time(); k = 0; avg = 0; make, loss = (batch_find, loss_find) if kind == 'find' else (batch_read, loss_read); pool = []
    while (f := (time.time() - t0) / (mins * 60)) < 1:
        for g in opt.param_groups: g['lr'] = 4e-3 * min(1, k / 100 + .02) * (1 - f) + 1e-5
        if k % 4 == 0: # une fournée neuve pour quatre pas : le rendu coûte plus cher que l'apprentissage
            with torch.no_grad(): pool.append([v.half() if v.dim() == 4 else v for v in make()])
            pool = pool[-300:]
        b = pool[-1] if k % 4 == 0 else pool[int(R(1) * len(pool))]; im = b[0].float() * U(.8, 1.2, len(b[0]), 1, 1, 1)
        l = loss(m, [im.clamp(0, 1), *b[1:]]); opt.zero_grad(); l.backward(); nn.utils.clip_grad_norm_(m.parameters(), 5); opt.step()
        avg = l.item() if k == 0 else avg * .98 + l.item() * .02; k += 1
        if k % 200 == 0: print(k, round(f, 2), round(avg, 4), flush=True); torch.save(m.state_dict(), out)
    torch.save(m.state_dict(), out); m.eval()
    if kind == 'read':
        with torch.no_grad(): r = [(m(im - .5).mean((2, 3)).argmax(1) == y).float().mean() for im, y in (batch_read() for _ in range(10))]
        print('exactitude (synthèse)', float(sum(r) / 10))
