"""Draw geometry labels on dataset images for the Data page. python tools/make_samples.py --data DIR --split val --out web/media/data --ids 500001,..."""
import argparse, os
from PIL import Image, ImageDraw
from train_detector_names import NAMES
C = ['#ff9d2e', '#16c0d8', '#ffffff', '#9cd3ff', '#b08cff', '#4b7dff', '#46e07c', '#ff5bd6', '#30363b', '#ffe65c', '#ff3d2e', '#ff3d2e', '#00e5ff', '#ff3d2e']
a = argparse.ArgumentParser(); a.add_argument('--data', required=True); a.add_argument('--split', default='val'); a.add_argument('--out', required=True); a.add_argument('--ids', required=True); a = a.parse_args(); os.makedirs(a.out, exist_ok=True)
for i in a.ids.split(','):
    im = Image.open(f'{a.data}/images/{a.split}/{i}.jpg'); g = ImageDraw.Draw(im)
    for l in open(f'{a.data}/labels/{a.split}/{i}.txt'):
        c, x, y, w, h = l.split(); c = int(c); x, y, w, h = float(x) * 640, float(y) * 480, float(w) * 640, float(h) * 480; g.rectangle([x - w / 2, y - h / 2, x + w / 2, y + h / 2], outline=C[c], width=2)
        if c >= 9: g.text((x - w / 2 + 3, y - h / 2 - 11), NAMES[c], fill=C[c])
    im.save(f'{a.out}/{i}.jpg', quality=85)
