"""python train/train.py [minutes] — apprend à lire une lettre d'après le mouvement, puis écrit model.js."""
import sys, os, json, time, base64, multiprocessing as mp, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from synth import *
def net():
    L, c = [], 6
    for o, k in ((48, 5), (64, 5), (64, 5), (96, 5), (96, 5)): L += [nn.Conv1d(c, o, k, padding=k // 2 * (1 if len(L) < 6 else 2), dilation=1 if len(L) < 6 else 2, bias=False), nn.BatchNorm1d(o), nn.ReLU()]; c = o
    return nn.ModuleDict(dict(body=nn.Sequential(*L), pen=nn.Conv1d(c, 1, 1), cls=nn.Linear(c * 6, len(NAMES))))
def forward(m, x, drop=0.):
    h = m['body'](x); g = F.avg_pool1d(h, N // 6).flatten(1); return m['cls'](F.dropout(g, drop, m.training)), m['pen'](h)[:, 0]
if __name__ == '__main__':
    mins = float(sys.argv[1]) if len(sys.argv) > 1 else 6
    with mp.Pool(4) as pool: parts = pool.map(batch, [(i, 500) for i in range(288)])
    x, z, y = [torch.tensor(np.concatenate(v)) for v in zip(*parts)]; tf, tz, tk = x[:4000], z[:4000], y[:4000]; x, z, y = x[4000:], z[4000:], y[4000:]
    print(len(x), 'mouvements', flush=True); torch.set_num_threads(4); m = net(); opt = torch.optim.AdamW(m.parameters(), 3e-3, weight_decay=.02); t0 = time.time(); k = 0
    while (f := (time.time() - t0) / (mins * 60)) < 1:
        i = torch.randint(len(x), (160,))
        for g in opt.param_groups: g['lr'] = 3e-3 * min(1, k / 100 + .05) * (1 - f) + 1e-5
        m.train(); a, b = forward(m, x[i], .2); l = F.cross_entropy(a, y[i], label_smoothing=.03) + F.binary_cross_entropy_with_logits(b, z[i]); opt.zero_grad(); l.backward(); opt.step(); k += 1
        if k % 500 == 0:
            m.eval()
            with torch.no_grad(): a, b = forward(m, tf)
            top = a.topk(3, 1)[1] == tk[:, None]; print(k, round(f, 2), 'lettre %.3f  top 3 %.3f  stylo posé %.3f' % (top[:, 0].float().mean(), top.any(1).float().mean(), ((b > 0) == (tz > .5)).float().mean()), flush=True)
    m.eval()
    with torch.no_grad(): a, b = forward(m, tf)
    p = a.argmax(1); bad = {}
    for i, j in zip(tk.tolist(), p.tolist()):
        if i != j: bad[(NAMES[i], NAMES[j])] = bad.get((NAMES[i], NAMES[j]), 0) + 1
    print('final', float((p == tk).float().mean()), sorted(bad.items(), key=lambda v: -v[1])[:12])
    layers, blob, L = [], [], list(m['body'])
    def add(w, b, **kw): layers.append(dict(kw, i=w.shape[1], o=w.shape[0], at=sum(map(len, blob)))); blob.extend([w.numpy().astype('<f2').ravel(), b.numpy().astype('<f2').ravel()])
    for c, n in zip(L[::3], L[1::3]):
        s = n.weight.data / (n.running_var + n.eps).sqrt(); add(c.weight.data * s[:, None, None], n.bias.data - n.running_mean * s, k=c.kernel_size[0], d=c.dilation[0])
    add(m['pen'].weight.data, m['pen'].bias.data, k=1, d=1); add(m['cls'].weight.data[..., None], m['cls'].bias.data, k=1, d=1)
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
    open(os.path.join(out, 'model.js'), 'w').write('// Poids du réseau, produits par train/train.py\nexport const NAMES = %s;\nexport const LAYERS = %s;\nexport const WEIGHTS = "%s";\n' % (json.dumps(NAMES), json.dumps(layers), base64.b64encode(np.concatenate(blob).tobytes()).decode()))
    r = np.random.default_rng(5); ref = []
    for _ in range(60):
        q, _, c = sample(r); f = torch.tensor(features(q)[None])
        with torch.no_grad(): a, b = forward(m, f)
        ref.append(dict(p=q.round(5).tolist(), name=NAMES[c], out=a[0].softmax(0).tolist(), pen=b[0].sigmoid().tolist()))
    json.dump(ref, open(os.path.join(out, 'test', 'reference.json'), 'w'))
