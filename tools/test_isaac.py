"""Zero-shot test on the supplied Isaac Sim video. python tools/test_isaac.py --frames DIR --onnx web/models/detector.onnx --out DIR"""
import argparse, json, os, numpy as np, onnxruntime as ort
from PIL import Image, ImageDraw
from isaac_annotations import A
NAMES = ['tip_rack', 'trough', 'tube_rack', 'plate', 'conical_tube', 'tube_cap', 'vial', 'liquid', 'waste_chute', 'channel', 'tip', 'loose_tip', 'spill', 'foreign_object']
COL = dict(zip(NAMES, ['#ff9d2e', '#16c0d8', '#ffffff', '#9cd3ff', '#b08cff', '#4b7dff', '#46e07c', '#ff5bd6', '#30363b', '#ffe65c', '#ff3d2e', '#ff3d2e', '#00e5ff', '#ff3d2e']))
def iou(a, b): w = min(a[2], b[2]) - max(a[0], b[0]); h = min(a[3], b[3]) - max(a[1], b[1]); i = max(0, w) * max(0, h); return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i)
def detect(s, im, conf=0.25):
    y = s.run(None, {s.get_inputs()[0].name: (np.asarray(im, np.float32).transpose(2, 0, 1) / 255)[None]})[0][0].T; c = y[:, 4:].argmax(1); p = y[:, 4:].max(1); out = []
    for i in np.argsort(-p):
        if p[i] < conf: break
        x, yy, w, h = y[i, :4]; b = [float(x - w / 2), float(yy - h / 2), float(x + w / 2), float(yy + h / 2)]
        if all(o[0] != NAMES[c[i]] or iou(o[2], b) < 0.55 for o in out): out.append((NAMES[c[i]], float(p[i]), b))
    return out
if __name__ == '__main__':
    a = argparse.ArgumentParser(); a.add_argument('--frames', required=True); a.add_argument('--onnx', required=True); a.add_argument('--out'); a.add_argument('--conf', type=float, default=0.25); a = a.parse_args()
    s = ort.InferenceSession(a.onnx); R = {}
    for k, ann in A.items():
        im = Image.open(f'{a.frames}/{k:02d}.jpg').convert('RGB'); D = detect(s, im, a.conf)
        for cls, boxes in ann.items():
            free = [d for d in D if d[0] == cls]
            for b in boxes:
                g = [b[0] * 2 / 3, b[1] * 2 / 3 + 60, b[2] * 2 / 3, b[3] * 2 / 3 + 60]; best = max(free, key=lambda d: iou(d[2], g), default=None); hit = best is not None and iou(best[2], g) >= 0.5
                if hit: free.remove(best)
                R.setdefault(cls, []).append(hit)
        if a.out:
            os.makedirs(a.out, exist_ok=True); g = ImageDraw.Draw(im)
            for c, p, b in D: g.rectangle(b, outline=COL[c], width=2); g.text((b[0] + 3, b[1] + 1), f'{c} {p:.2f}', fill=COL[c])
            im.crop((0, 60, 640, 420)).save(f'{a.out}/isaac_{k:02d}.jpg', quality=88)
    res = {c: [int(sum(v)), len(v)] for c, v in R.items()}; res['all'] = [sum(v[0] for v in res.values()), sum(v[1] for v in res.values())]; print(json.dumps(res))
    if a.out: json.dump(res, open(f'{a.out}/isaac.json', 'w'))
