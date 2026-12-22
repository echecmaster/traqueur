"""python train/export.py find.pt read.pt de/vision.bin — fusionne les BatchNorm et écrit les poids en demi-précision."""
import sys, json, struct, torch, numpy as np
sys.path.insert(0, __file__.rsplit('/', 1)[0]); from train import net, NETS
head, blob = {}, b''
for kind, path in zip(('find', 'read'), sys.argv[1:3]):
    m = net(*NETS[kind]); m.load_state_dict(torch.load(path)); m.eval(); L = list(m); head[kind] = []
    for i, c in enumerate(L):
        if not isinstance(c, torch.nn.Conv2d): continue
        w = c.weight.data; b = c.bias.data if c.bias is not None else torch.zeros(len(w))
        if i + 1 < len(L):
            bn = L[i + 1]; g = bn.weight.data / (bn.running_var + bn.eps).sqrt(); w = w * g.view(-1, 1, 1, 1); b = bn.bias.data - bn.running_mean * g
        head[kind].append(dict(i=c.in_channels, o=c.out_channels, k=c.kernel_size[0], s=c.stride[0], relu=i + 1 < len(L), at=len(blob) // 2))
        blob += w.numpy().astype('<f2').tobytes() + b.numpy().astype('<f2').tobytes()
h = json.dumps(head).encode(); h += b' ' * (-len(h) % 4)
open(sys.argv[3], 'wb').write(struct.pack('<I', len(h)) + h + blob); print(len(blob))
