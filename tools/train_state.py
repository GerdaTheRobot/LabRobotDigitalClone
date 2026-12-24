"""Vessel-state network: crop of a vial or tube -> fill fraction and liquid colour, each with its own uncertainty.
python tools/train_state.py --data DIR --out web/models/state.onnx [--limit N] [--epochs E]"""
import argparse, csv, json, os, time, numpy as np, torch, torch.nn as nn, torch.nn.functional as F
from PIL import Image
a = argparse.ArgumentParser(); a.add_argument('--data', required=True); a.add_argument('--test', help='dataset holding val/test crops'); a.add_argument('--out'); a.add_argument('--epochs', type=int, default=30); a.add_argument('--limit', type=int); a.add_argument('--report'); a.add_argument('--threads', type=int, default=4); a = a.parse_args()
torch.manual_seed(0); np.random.seed(0); torch.set_num_threads(a.threads)
def load(root, split, limit=None):
    rows = list(csv.DictReader(open(f'{root}/crops/{split}.csv')))[:limit]
    X = np.stack([np.asarray(Image.open(f"{root}/crops/{split}/{r['file']}").convert('RGB')) for r in rows])
    Y = np.array([[float(r[k]) for k in ('fill', 'r', 'g', 'b')] for r in rows], np.float32); return torch.from_numpy(X).permute(0, 3, 1, 2), torch.from_numpy(Y), rows
def block(i, o, s=1): return nn.Sequential(nn.Conv2d(i, i, 3, s, 1, groups=i, bias=False), nn.BatchNorm2d(i), nn.Conv2d(i, o, 1, bias=False), nn.BatchNorm2d(o), nn.SiLU())
class StateNet(nn.Module):
    """Keeps the vertical axis until the end: fill level is a position, so it must not be pooled away."""
    def __init__(s):
        super().__init__(); s.f = nn.Sequential(nn.Conv2d(3, 24, 3, 2, 1, bias=False), nn.BatchNorm2d(24), nn.SiLU(), block(24, 48), block(48, 64, 2), block(64, 64), block(64, 96, 2), block(96, 96), block(96, 128, (1, 2)), block(128, 128))
        s.h = nn.Sequential(nn.Flatten(), nn.Linear(128 * 20, 128), nn.SiLU(), nn.Dropout(0.1), nn.Linear(128, 6))
    def forward(s, x): # x: N,3,160,64 in 0..1 -> fill, r, g, b, log-variance of fill, log-variance of colour
        y = s.h(s.f((x - 0.5) / 0.25).mean(3)); return torch.cat([torch.sigmoid(y[:, :4]), y[:, 4:].clamp(-12, 2)], 1)
def crop(X, jitter):
    n = len(X); X = X.float() / 255
    if not jitter: return F.interpolate(X[:, :, 19:173, 8:72], (160, 64), mode='bilinear', align_corners=False)  # exactly the vessel box
    s = 1 + (torch.rand(n, 2) - 0.5) * 0.10; t = (torch.rand(n, 2) - 0.5) * 0.07; th = torch.zeros(n, 2, 3); th[:, 0, 0] = 0.8 * s[:, 0]; th[:, 1, 1] = 154 / 192 * s[:, 1]; th[:, 0, 2] = t[:, 0]; th[:, 1, 2] = t[:, 1] * 0.8
    X = F.grid_sample(X, F.affine_grid(th, (n, 3, 160, 64), align_corners=False), align_corners=False, padding_mode='border')
    g = 1 + (torch.rand(n, 1, 1, 1) - 0.5) * 0.3; wb = 1 + (torch.rand(n, 3, 1, 1) - 0.5) * 0.08; X = X * g * wb + torch.randn_like(X) * 0.015 * torch.rand(n, 1, 1, 1)
    k = torch.rand(n) < 0.5; X[k] = X[k].flip(3); return X.clamp(0, 1)
def loss(p, y): return (F.smooth_l1_loss(p[:, 0], y[:, 0], beta=0.02, reduction='none') * 4 + ((p[:, 0] - y[:, 0]) ** 2 * torch.exp(-p[:, 4]) + p[:, 4]) * 0.05
        + ((p[:, 1:4] - y[:, 1:]) ** 2).mean(1) * 6 * torch.where(y[:, 0] > 0.02, 1.0, 0.0) + ((((p[:, 1:4] - y[:, 1:]) ** 2).mean(1) * torch.exp(-p[:, 5]) + p[:, 5]) * 0.05) * (y[:, 0] > 0.02)).mean()
def lab(c):
    l = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4); M = np.array([[.4124, .3576, .1805], [.2126, .7152, .0722], [.0193, .1192, .9505]]); q = l @ M.T / np.array([0.95047, 1, 1.08883]); f = np.where(q > 0.008856, np.cbrt(q), 7.787 * q + 16 / 116); return np.stack([116 * f[:, 1] - 16, 500 * (f[:, 0] - f[:, 1]), 200 * (f[:, 1] - f[:, 2])], 1)
def evaluate(m, X, Y):
    m.eval()
    with torch.no_grad(): P = torch.cat([m(crop(X[i:i + 256], False)) for i in range(0, len(X), 256)]).numpy()
    y = Y.numpy(); e = np.abs(P[:, 0] - y[:, 0]); has = y[:, 0] > 0.04; d = np.linalg.norm(lab(P[:, 1:4]) - lab(y[:, 1:]), axis=1)[has]
    return {'n': len(y), 'fill_mae_pct': round(float(e.mean() * 100), 2), 'fill_p95_pct': round(float(np.percentile(e, 95) * 100), 2), 'color_dE_median': round(float(np.median(d)), 2), 'color_dE_p95': round(float(np.percentile(d, 95)), 2)}, P
if __name__ == '__main__':
    T = a.test or a.data; X, Y, _ = load(a.data, 'train', a.limit); Xv, Yv, _ = load(T, 'val'); m = StateNet(); print(len(X), 'crops', sum(p.numel() for p in m.parameters()), 'parameters')
    o = torch.optim.AdamW(m.parameters(), 2e-3, weight_decay=0.02); n = len(X); bs = 128; S = torch.optim.lr_scheduler.OneCycleLR(o, 4e-3, epochs=a.epochs, steps_per_epoch=n // bs, pct_start=0.15); t0 = time.time(); hist = []
    for ep in range(a.epochs):
        m.train(); q = torch.randperm(n); tot = 0
        for i in range(n // bs): b = q[i * bs:(i + 1) * bs]; L = loss(m(crop(X[b], True)), Y[b]); o.zero_grad(); L.backward(); nn.utils.clip_grad_norm_(m.parameters(), 2); o.step(); S.step(); tot += L.item()
        if ep % 3 == 2 or ep == a.epochs - 1: r, _ = evaluate(m, Xv, Yv); hist.append({'epoch': ep + 1, **r}); print(ep + 1, f'{tot / (n // bs):.4f}', r, f'{time.time() - t0:.0f}s', flush=True)
    Xt, Yt, _ = load(T, 'test'); r, P = evaluate(m, Xt, Yt); print('TEST', r)
    if a.report: json.dump({'train_crops': len(X), 'params': sum(p.numel() for p in m.parameters()), 'history': hist, 'test': r, 'scatter': [[round(float(y[0]), 3), round(float(p[0]), 3)] for y, p in list(zip(Yt.numpy(), P))[:400]]}, open(a.report, 'w'))
    if a.out: m.eval(); torch.onnx.export(m, torch.zeros(1, 3, 160, 64), a.out, input_names=['crop'], output_names=['state'], dynamic_axes={'crop': {0: 'n'}, 'state': {0: 'n'}}, opset_version=17, dynamo=False)
