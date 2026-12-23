"""python warm.py SECONDES FILS : premières leçons du lecteur de faces, sur des vues nettes tournées et inclinées à la volée."""
import sys, time
import torch, torch.nn.functional as F
from synth import *
from nets import reader, relief



def bank(val, n):
    tex, _ = load(val); r = np.random.default_rng(5 + val); X, Y = [], []
    for i in range(n):
        v = str(1 + int(r.random() < .6)); s = 'PF'[i % 2]; pool = tex[v + s]; ref = tex[v + r.choice(['P', 'F'])]; X.append(np.clip(recolor(pool[r.integers(len(pool))], ref[r.integers(len(ref))], r), 0, 255).astype(np.uint8)); Y.append((1 - i % 2, int(v == '2')))
    return torch.from_numpy(np.stack(X)).permute(0, 3, 1, 2), torch.tensor(Y).float()


def view(X, tilt=1., hard=1.):
    """Vignettes 64x64 : rotation, inclinaison, taille, fond, lumière, flou, bruit."""
    B = len(X); u = lambda a, b: torch.rand(B) * (b - a) + a; a, b, q = u(0, 6.283), u(0, 6.283), 1 - u(0, .75 * tilt) ** 1.5; d = u(.55, .9); c, s = a.cos(), a.sin(); e, f = b.cos(), b.sin()
    # sortie -> disque : déplace, tourne de b, étire de 1/q, tourne de a
    R1 = torch.stack([torch.stack([e, f], 1), torch.stack([-f, e], 1)], 1); R2 = torch.stack([torch.stack([c, s], 1), torch.stack([-s, c], 1)], 1); D = torch.diag_embed(torch.stack([1 / q, torch.ones(B)], 1)); M = R2 @ D @ R1 / d[:, None, None]
    t = -(M @ (torch.randn(B, 2, 1) * .08)); G = F.affine_grid(torch.cat([M, t], 2), (B, 3, 64, 64), align_corners=False); x = F.grid_sample(X.float(), G, align_corners=False, padding_mode='border')
    m = ((1 - G.norm(dim=3)) * 18).sigmoid()[:, None]; bg = F.interpolate(torch.rand(B, 3, 5, 5) * u(20, 255)[:, None, None, None], size=(64, 64), mode='bilinear'); x = x * m + bg * (1 - m)
    x = (x - 128) * u(.6, 1.4)[:, None, None, None] + 128 + (torch.rand(B, 3, 1, 1) - .5) * 60 + (torch.rand(B, 1, 1, 1) - .5) * 60
    k = torch.rand(B) < .5 * hard; z = F.interpolate(F.avg_pool2d(x[k], 2), scale_factor=2, mode='bilinear'); x = x.clone(); x[k] = z
    return relief((x + torch.randn_like(x) * u(0, 9 * hard)[:, None, None, None]).clamp(0, 255) / 127.5 - 1).contiguous(memory_format=torch.channels_last), q


if __name__ == '__main__':
    LIM, TH = int(sys.argv[1]), int(sys.argv[2]); torch.set_num_threads(TH); torch.manual_seed(2)
    X, Y = bank(False, 14000); VX, VY = bank(True, 1200); Vx, Vq = view(VX); Ex, _ = view(VX, .15, 0.); m = reader().to(memory_format=torch.channels_last); op = torch.optim.AdamW(m.parameters(), 2e-3, weight_decay=.02); t0 = time.time(); i = 0; run = .7
    while (t := time.time() - t0) < LIM:
        for g in op.param_groups: g['lr'] = 3e-3 * min(1, t / 15) * (1 - t / LIM) ** .7 + 1e-5
        m.train(); j = torch.randint(len(X), (96,)); x, q = view(X[j], *[min(1, max(0, t / LIM * 1.8 - .25))] * 2); o = m(x)[:, :, 0, 0]; l = F.binary_cross_entropy_with_logits(o[:, 1], Y[j, 0]); L = l + F.smooth_l1_loss(o[:, 2].sigmoid(), q, beta=.1) + .3 * F.binary_cross_entropy_with_logits(o[:, 3], Y[j, 1]) + .05 * F.softplus(-o[:, 0]).mean()
        op.zero_grad(); L.backward(); op.step(); run = run * .98 + l.item() * .02; i += 1
        if i % 200 == 0:
            m.eval()
            with torch.no_grad(): o = m(Vx)[:, :, 0, 0]; ok = ((o[:, 1] > 0) == (VY[:, 0] > 0)).float()
            torch.set_grad_enabled(False); e = ((m(Ex)[:, 1, 0, 0] > 0) == (VY[:, 0] > 0)).float(); torch.set_grad_enabled(True); c = ' '.join(f'{v}{s}:{e[(VY[:, 0] == p) & (VY[:, 1] == w)].mean():.2f}' for v, w in ((1, 0), (2, 1)) for s, p in (('P', 1), ('F', 0)))
            print(i, f'{t:.0f}s perte {run:.3f} ; pièces jamais vues : face {ok.mean():.3f}, de face {ok[Vq > .8].mean():.3f}, nettes {e.mean():.3f} ({c})', flush=True); torch.save(m.state_dict(), f'{ROOT}/warm.pt')
