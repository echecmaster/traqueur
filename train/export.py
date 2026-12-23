"""python export.py sortie.js : compile engine.c et range moteur + poids (demi-précision) dans un module JavaScript."""
import base64, json, os, subprocess, sys
import numpy as np, torch, torch.nn as nn
from nets import finder, reader

R = os.environ['COINS']; D = os.path.dirname(os.path.abspath(__file__)); W = f'{R}/engine.wasm'
subprocess.run([sys.executable, '-m', 'ziglang', 'cc', '-target', 'wasm32-freestanding', '-O3', '-ffast-math', '-msimd128', '-nostdlib', '-Wl,--no-entry', '-Wl,--import-memory', '-Wl,-z,stack-size=65536', '-o', W, f'{D}/engine.c'], check=True)


def pack(m):
    L, blob = [], []
    mods = [x for x in m.modules() if isinstance(x, (nn.Conv2d, nn.BatchNorm2d, nn.ReLU))]
    for i, c in enumerate(mods):
        if not isinstance(c, nn.Conv2d): continue
        w = c.weight.detach().double().numpy(); b = c.bias.detach().double().numpy() if c.bias is not None else np.zeros(w.shape[0]); relu = False
        for n in mods[i + 1:]:
            if isinstance(n, nn.Conv2d): break
            if isinstance(n, nn.BatchNorm2d): g = (n.weight / torch.sqrt(n.running_var + n.eps)).detach().double().numpy(); w = w * g[:, None, None, None]; b = b * g + n.bias.detach().double().numpy() - n.running_mean.double().numpy() * g
            else: relu = True
        ci = L[-1][1] if L else w.shape[1]; o = (w.shape[0] + 7) // 8 * 8; w = np.pad(w, ((0, o - w.shape[0]), (0, ci - w.shape[1]), (0, 0), (0, 0))); b = np.pad(b, (0, o - len(b)))
        q = w.reshape(o // 8, 8, w.shape[1], w.shape[2], w.shape[3]).transpose(0, 3, 4, 2, 1); blob += [q.ravel(), b]; L.append([w.shape[1], o, w.shape[2], c.stride[0], c.dilation[0], c.padding[0], int(relu)])
    return L, np.concatenate(blob).astype('<f2').tobytes()


out = {}
for n, f in (('find', finder), ('read', reader)):
    m = f(); m.load_state_dict(torch.load(f'{R}/{n}.pt')); m.eval(); L, b = pack(m); out[n] = {'layers': L, 'weights': base64.b64encode(b).decode()}
out['wasm'] = base64.b64encode(open(W, 'rb').read()).decode()
open(sys.argv[1], 'w').write('// Fabriqué par train/export.py : moteur WebAssembly et poids des deux réseaux.\nexport const MODEL = ' + json.dumps(out) + ';\n')
