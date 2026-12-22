"""Dés de synthèse très variés (forme, points, lumière, angle, flou), rendus par lancer de rayons."""
import math, torch, torch.nn.functional as F, numpy as np
R = torch.rand
def U(a, b, *s): return a + (b - a) * R(*s)

def backgrounds():
    """Quelques photos libres de scikit-image, complétées par des fonds procéduraux."""
    from skimage import data
    out = []
    for n in ['astronaut', 'coffee', 'chelsea', 'rocket', 'camera', 'coins', 'page', 'text', 'brick', 'grass', 'gravel', 'hubble_deep_field', 'immunohistochemistry', 'clock', 'moon', 'retina']:
        try: im = np.asarray(getattr(data, n)())
        except Exception: continue
        if im.ndim == 2: im = np.stack([im] * 3, -1)
        t = torch.tensor(im[..., :3].copy()).float().permute(2, 0, 1)[None] / 255
        out.append(F.interpolate(t, scale_factor=384 / min(t.shape[2:]), mode='area')[0])
    return out
BANK = None

def background(B, H):
    global BANK
    if BANK is None: BANK = backgrounds()
    im = U(0, 1, B, 3, 1, 1) * .6 + U(0, .5, B, 1, 1, 1) + 0 * R(B, 3, H, H)
    for n in (2, 4, 9, 30, H):
        k = min(n, H)
        im = im + F.interpolate(torch.randn(B, 3 if n < 9 else 1, k, k), (H, H), mode='bilinear') * U(0, .13, B, 1, 1, 1) * (R(B, 1, 1, 1) < .6)
    y, x = torch.meshgrid(torch.arange(H) / H, torch.arange(H) / H, indexing='ij')
    for i in range(B):
        if R(1) < .4:
            b = BANK[int(R(1) * len(BANK))]; c = int(U(H / 4, min(b.shape[1:]), 1))
            a, d = int(R(1) * (b.shape[1] - c)), int(R(1) * (b.shape[2] - c))
            im[i] = F.interpolate(b[None, :, a:a + c, d:d + c], (H, H), mode='bilinear')[0]
        for _ in range(int(R(1) * 7)):   # bords de soucoupe, doigts, pastilles : les pièges habituels
            r = U(.01, .6, 1) ** 1.3; th = R(1) * 3.14
            dx, dy = x - R(1), y - R(1); u, v = dx * th.cos() + dy * th.sin(), dy * th.cos() - dx * th.sin()
            asp = U(.3, 1, 1); d = ((u ** 2 + (v / asp) ** 2).sqrt() if R(1) < .7 else torch.maximum(u.abs(), v.abs() / asp)) - r
            m = (-d * H).clamp(0, 1) if R(1) < .7 else (1 - (d.abs() * H - U(.5, 4, 1)).clamp(0, 1))
            col = R(3, 1, 1) if R(1) < .7 else torch.tensor([.8, .58, .45]).view(3, 1, 1) * U(.5, 1.2, 1)
            im[i] = im[i] * (1 - m) + col * m
    return im.clamp(0, 1)

P = {1: [(0, 0)], 2: [(-1, -1), (1, 1)], 3: [(-1, -1), (0, 0), (1, 1)], 4: [(-1, -1), (1, 1), (-1, 1), (1, -1)],
     5: [(-1, -1), (1, 1), (-1, 1), (1, -1), (0, 0)], 6: [(-1, -1), (-1, 0), (-1, 1), (1, -1), (1, 0), (1, 1)]}

def dice(B, N=96, elev=(22, 90)):
    """Renvoie rgb, alpha (B,·,N,N) et la face du dessus. Le dé (arête 1) occupe un cadre de côté 2."""
    top = torch.randint(1, 7, (B,)); side = torch.zeros(B, 6, dtype=torch.long)  # faces +y -y +x -x +z -z
    for i in range(B):
        t = int(top[i]); o = [f for f in range(1, 7) if f not in (t, 7 - t)]; a = o[int(R(1) * 4)]; b = [f for f in o if f not in (a, 7 - a)][int(R(1) * 2)]
        side[i] = torch.tensor([t, 7 - t, a, 7 - a, b, 7 - b])
    pts = torch.full((B, 6, 6, 2), 9.); off = U(.2, .3, B, 1, 1)
    for i in range(B):
        for f in range(6):
            p = torch.tensor(P[int(side[i, f])]).float()
            if R(1) < .5: p = p * torch.tensor([1., -1.])
            if R(1) < .5: p = p.flip(1)
            n = int(side[i, f])          # l'écartement des points change d'un fabricant à l'autre
            if n in (2, 3) and R(1) < .5: p = p * U(.5, 1, 1)
            elif n >= 4 and R(1) < .4: p = p * U(.75, 1, 2)
            pts[i, f, :len(p)] = p
    pts = torch.where(pts < 5, pts * off[..., None], pts)
    yaw, el, roll = R(B) * 6.283, torch.deg2rad(U(*elev, B)), torch.randn(B) * .1
    c, s, ce, se = yaw.cos(), yaw.sin(), el.cos(), el.sin()
    fwd = torch.stack([-ce * s, -se, -ce * c], 1); right = torch.stack([c, 0 * c, -s], 1); up = torch.cross(right, fwd, dim=1)
    right, up = right * roll.cos()[:, None] + up * roll.sin()[:, None], up * roll.cos()[:, None] - right * roll.sin()[:, None]
    g = (torch.arange(N) + .5) / N * 2 - 1; yy, xx = torch.meshgrid(-g, g, indexing='ij')
    dist = U(4, 25, B)[:, None]; px = xx.reshape(1, -1, 1) * right[:, None] + yy.reshape(1, -1, 1) * up[:, None]
    org = (-fwd * dist)[:, None]; d = F.normalize(px - org, dim=2); p = org + d * (dist[..., None] - 1.1)
    rr = U(.03, .2, B)[:, None]; h = .5 - rr[..., None]; ball = torch.where(R(B, 1) < .4, U(.66, .78, B, 1), torch.full((B, 1), 9.))
    def sdf(p):
        q = p.abs() - h
        return torch.maximum(q.clamp(min=0).norm(dim=2) + q.max(2)[0].clamp(max=0) - rr, p.norm(dim=2) - ball)
    for _ in range(11): e = sdf(p); p = p + d * e[..., None] * .95
    alpha = (sdf(p) < .02).float(); q = p.abs() - h
    n = F.normalize(p.sign() * q.clamp(min=1e-4), dim=2)
    ax = p.abs().argmax(2); sg = torch.gather(p, 2, ax[..., None])[..., 0] < 0
    face = torch.tensor([2, 0, 4])[ax] + sg.long()
    uv = torch.stack([torch.where(ax == 0, p[..., 1], p[..., 0]), torch.where(ax == 2, p[..., 1], p[..., 2])], 2)
    pf = torch.gather(pts.view(B, 6, 12), 1, face[..., None].expand(-1, -1, 12)).view(B, -1, 6, 2)
    dd = (uv[:, :, None] - pf).norm(dim=3).min(2)[0]; num = torch.gather(side, 1, face)
    one = torch.where(R(B, 1) < .4, U(1.2, 1.9, B, 1), torch.ones(B, 1)); rad = U(.065, .115, B, 1) * torch.where(num == 1, one, torch.ones(1))
    pip = ((rad - dd) * 40 + .5).clamp(0, 1)
    body = U(.72, 1, B, 3) * U(.85, 1, B, 1); ink = R(B, 3) * .22
    colored = R(B) < .3; dark = R(B, 3) * .8; body = torch.where(colored[:, None], dark, body); lum = body.mean(1, keepdim=True)
    ink = torch.where((colored & (R(B) < .85) & (lum[:, 0] < .6))[:, None], U(.8, 1, B, 3), ink)
    red = torch.tensor([.8, .1, .08]) * U(.7, 1.1, B, 1)
    asian = ((R(B) < .45) & ~colored)[:, None] & ((num == 4) | (num == 1)); inkp = torch.where(asian[..., None], red[:, None], ink[:, None])
    L = F.normalize(torch.stack([torch.randn(B) * .8, U(.4, 1.3, B), torch.randn(B) * .8], 1), dim=1)
    dif = (n * L[:, None]).sum(2).clamp(min=0); amb = U(.3, .8, B, 1); sh = amb + (1.05 - amb) * dif
    ref = d - 2 * (d * n).sum(2, keepdim=True) * n; spec = (ref * L[:, None]).sum(2).clamp(min=0) ** 25 * U(0, .6, B, 1)
    col = (body[:, None] * (1 - pip[..., None]) + inkp * pip[..., None]) * sh[..., None] + spec[..., None]
    # points creusés : un bord clair et un bord sombre, avec parfois un reflet au centre
    near = torch.gather(pf, 2, (uv[:, :, None] - pf).norm(dim=3).argmin(2)[..., None, None].expand(-1, -1, 1, 2))[:, :, 0]
    rel = (uv - near) / rad[..., None]; an = R(B, 1) * 6.283; tilt = rel[..., 0] * an.cos() + rel[..., 1] * an.sin()
    col = col + (pip * tilt.clamp(-1, 1) * U(0, .3, B, 1) + pip * torch.exp(-((rel - .3) ** 2).sum(2) * 9) * U(-.2, .5, B, 1).clamp(min=0))[..., None]
    rgb = col.permute(0, 2, 1).view(B, 3, N, N).clamp(0, 1); a = alpha.view(B, 1, N, N)
    return rgb * a, a, top

def blur(x, s):
    k = int(3 * s) * 2 + 1; g = torch.exp(-((torch.arange(k) - k // 2) ** 2) / (2 * s * s + 1e-6)); g = (g / g.sum()).view(1, 1, 1, k).repeat(3, 1, 1, 1)
    x = F.pad(x, (k // 2,) * 4, mode='replicate'); return F.conv2d(F.conv2d(x, g, groups=3), g.transpose(2, 3), groups=3)

def finish(im, maxblur):
    B, _, H, _ = im.shape
    for part in torch.arange(B).chunk(8):
        if R(1) < .6: im[part] = blur(im[part], float(U(.3, maxblur, 1)))
        if R(1) < .3:
            f = float(U(.45, 1, 1)); im[part] = F.interpolate(F.interpolate(im[part], scale_factor=f, mode='area'), (H, H), mode='bilinear')
    im = im * U(.5, 1.25, B, 1, 1, 1) * U(.85, 1.15, B, 3, 1, 1) + U(-.05, .08, B, 1, 1, 1)
    return (im.clamp(1e-4, 1) ** U(.7, 1.4, B, 1, 1, 1) + torch.randn_like(im) * U(0, .05, B, 1, 1, 1)).clamp(0, 1)

def paste(bg, cx, cy, size, elev=(22, 90)):
    """Pose un dé par image ; size = arête en pixels."""
    B, _, H, _ = bg.shape; rgb, a, top = dice(B, 64, elev)
    lay = torch.cat([rgb, a], 1); lo = size.min()
    if lo < 28: lay = F.avg_pool2d(lay, 2)
    if lo < 13: lay = F.avg_pool2d(lay, 2)
    k = H / (2 * size); th = torch.zeros(B, 2, 3); th[:, 0, 0] = k; th[:, 1, 1] = k; th[:, 0, 2] = k * (1 - 2 * cx / H); th[:, 1, 2] = k * (1 - 2 * cy / H)
    lay = F.grid_sample(lay, F.affine_grid(th, (B, 4, H, H), align_corners=False), align_corners=False)
    y, x = torch.meshgrid(torch.arange(H).float(), torch.arange(H).float(), indexing='ij'); s = size.view(-1, 1, 1)
    dx, dy = (x - cx.view(-1, 1, 1)) / s - U(-.4, .4, B, 1, 1), (y - cy.view(-1, 1, 1)) / s - U(.1, .5, B, 1, 1)
    bg = bg * (1 - (U(0, .75, B, 1, 1) * torch.exp(-(dx ** 2 + dy ** 2 * 1.6) * 2.2))[:, None])
    return lay[:, :3] + bg * (1 - lay[:, 3:]), top
