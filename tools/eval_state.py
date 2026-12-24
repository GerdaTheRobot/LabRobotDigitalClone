"""Break the vessel-state network's test error down by liquid visibility, camera and its own stated uncertainty.
python tools/eval_state.py --data DIR --model web/models/state.onnx --report FILE [--split test]"""
import argparse, csv, json, numpy as np, onnxruntime as ort
from PIL import Image
a = argparse.ArgumentParser(); a.add_argument('--data', required=True); a.add_argument('--model', default='web/models/state.onnx'); a.add_argument('--split', default='test'); a.add_argument('--report'); a = a.parse_args()
def lab(c):
    l = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4); M = np.array([[.4124, .3576, .1805], [.2126, .7152, .0722], [.0193, .1192, .9505]])
    q = l @ M.T / np.array([0.95047, 1, 1.08883]); f = np.where(q > 0.008856, np.cbrt(q), 7.787 * q + 16 / 116); return np.stack([116 * f[:, 1] - 16, 500 * (f[:, 0] - f[:, 1]), 200 * (f[:, 1] - f[:, 2])], 1)
rows = list(csv.DictReader(open(f'{a.data}/crops/{a.split}.csv')))
X = np.stack([np.asarray(Image.open(f"{a.data}/crops/{a.split}/{r['file']}").convert('RGB').crop((8, 19, 72, 173)).resize((64, 160), Image.BILINEAR)) for r in rows]).transpose(0, 3, 1, 2).astype(np.float32) / 255
Y = np.array([[float(r[k]) for k in ('fill', 'r', 'g', 'b')] for r in rows]); cam = np.array([r['cam'] for r in rows]); cls = np.array([r['cls'] for r in rows])
s = ort.InferenceSession(a.model); P = np.concatenate([s.run(None, {'crop': X[i:i + 128]})[0] for i in range(0, len(X), 128)])
e = np.abs(P[:, 0] - Y[:, 0]) * 100; L = lab(Y[:, 1:]); d = np.linalg.norm(lab(P[:, 1:4]) - L, axis=1); wet = Y[:, 0] > 0.04; tint = np.hypot(L[:, 1], L[:, 2]) > 15; sd = np.exp(P[:, 4] / 2) * 100
def m(k): return {'n': int(k.sum()), 'fill_mae_pct': round(float(e[k].mean()), 2), 'fill_median_pct': round(float(np.median(e[k])), 2), 'fill_p95_pct': round(float(np.percentile(e[k], 95)), 2), **({'dE_median': round(float(np.median(d[k & wet])), 2), 'dE_p95': round(float(np.percentile(d[k & wet], 95)), 2)} if (k & wet).any() else {})} if k.any() else {'n': 0}
R = {'all': m(sd > -1), 'coloured': m(wet & tint), 'colourless': m(wet & ~tint), 'empty': m(~wet), **{'coloured_' + c: m(wet & tint & (cam == c)) for c in sorted(set(cam))}, **{f'stated_sd_below_{q}pct': m(sd < q) for q in (2, 4, 8)}}
for k, v in R.items(): print(k, v)
if a.report: json.dump(R, open(a.report, 'w'))
