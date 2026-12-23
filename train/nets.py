import torch, torch.nn as nn, torch.nn.functional as F


def conv(i, o, s=1, d=1): return nn.Sequential(nn.Conv2d(i, o, 3, s, d, dilation=d, bias=False), nn.BatchNorm2d(o), nn.ReLU())


def finder():
    """Image + différence avec l'image d'avant -> carte au 1/8 : présence, log(diamètre / 24)."""
    return nn.Sequential(conv(4, 16, 2), conv(16, 24, 2), conv(24, 48, 2), conv(48, 48), conv(48, 48, 1, 2), conv(48, 48), nn.Conv2d(48, 2, 1))


def reader():
    """Vignette 64x64 -> pièce ?, pile ?, inclinaison |cos|, 2 euros ?"""
    return nn.Sequential(conv(4, 16), conv(16, 24, 2), conv(24, 32, 2), conv(32, 48), conv(48, 64, 2), conv(64, 64), conv(64, 96, 2), nn.Dropout2d(.1), nn.Conv2d(96, 64, 4), nn.ReLU(), nn.Conv2d(64, 4, 1))


def relief(x):
    """Ajoute un canal : la gravure seule, contraste local ramené à une échelle commune (fenêtre 9x9)."""
    g = x[:, :3].mean(1, keepdim=True); p = F.pad(g, (4, 4, 4, 4), mode='replicate'); m = F.avg_pool2d(p, 9, 1); v = (F.avg_pool2d(p * p, 9, 1) - m * m).clamp(min=0)
    return torch.cat([x[:, :3], ((g - m) / (v.sqrt() + .03)).clamp(-3, 3) / 1.5], 1)
