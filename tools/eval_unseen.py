"""How the detector handles one class of stray object: found at all (any foreign box touching it), and boxed well (IoU 0.5).
python tools/eval_unseen.py --onnx web/models/detector.onnx --data DIR [--split test] --out file.json [--sheet image.jpg]"""
import argparse, glob, json, os, sys
import onnxruntime as ort
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from test_isaac import detect, iou
a = argparse.ArgumentParser(); a.add_argument('--onnx', required=True); a.add_argument('--data', required=True); a.add_argument('--split', default='test'); a.add_argument('--out', required=True); a.add_argument('--conf', type=float, default=0.38); a.add_argument('--sheet'); a = a.parse_args()
o = ort.SessionOptions(); o.intra_op_num_threads = 2; s = ort.InferenceSession(a.onnx, o); n = found = boxed = false_img = empty = 0; tiles = []
for f in sorted(glob.glob(f'{a.data}/labels/{a.split}/*.txt')):
    im = Image.open(f.replace('/labels/', '/images/')[:-3] + 'jpg').convert('RGB'); T = []
    for l in open(f):
        c, x, y, w, h = map(float, l.split())
        if c == 13: T.append([(x - w / 2) * 640, (y - h / 2) * 480, (x + w / 2) * 640, (y + h / 2) * 480])
    D = [d for d in detect(s, im, a.conf) if d[0] == 'foreign_object']
    if not T: empty += 1; false_img += bool(D)
    for t in T:
        k = max((iou(t, d[2]) for d in D), default=0); n += 1; found += k > 0.05; boxed += k >= 0.5
    if T and len(tiles) < 12:
        g = ImageDraw.Draw(im); [g.rectangle(t, outline='lime') for t in T]; [(g.rectangle(d[2], outline='red'), g.text(d[2][:2], f'{d[1]:.2f}', fill='red')) for d in D]; tiles.append(im)
r = {'objects': n, 'found': found, 'boxed_iou50': boxed, 'images_without': empty, 'false_alarm_images': false_img, 'conf': a.conf}; json.dump(r, open(a.out, 'w')); print(r)
if a.sheet:
    W = Image.new('RGB', (1920, 1440)); [W.paste(t.resize((480, 360)), (480 * (i % 4), 360 * (i // 4))) for i, t in enumerate(tiles)]; W.save(a.sheet)
