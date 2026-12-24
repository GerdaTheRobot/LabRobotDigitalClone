"""Reference network outputs from Python onnxruntime, for the browser parity test.
python tools/make_reference.py --data DIR   (writes tests/fixtures/*.png and reference.json)"""
import argparse, csv, json, os, numpy as np, onnxruntime as ort
from PIL import Image
from test_isaac import detect
a = argparse.ArgumentParser(); a.add_argument('--data', required=True); a.add_argument('--models', default='web/models'); a.add_argument('--out', default='tests/fixtures'); a = a.parse_args(); os.makedirs(a.out, exist_ok=True)
d, s = ort.InferenceSession(f'{a.models}/detector.onnx'), ort.InferenceSession(f'{a.models}/state.onnx'); R = {'detect': [], 'state': []}
for i, f in enumerate(sorted(os.listdir(f'{a.data}/images/test'))[:3]):
    im = Image.open(f'{a.data}/images/test/{f}').convert('RGB'); im.save(f'{a.out}/scene{i}.png'); R['detect'].append({'file': f'scene{i}.png', 'dets': [{'cls': c, 'conf': p, 'box': b} for c, p, b in detect(d, im)]})
for i, r in enumerate(list(csv.DictReader(open(f'{a.data}/crops/test.csv')))[:6]):
    im = Image.open(f"{a.data}/crops/test/{r['file']}").convert('RGB').crop((8, 16, 72, 176)); im.save(f'{a.out}/crop{i}.png')
    R['state'].append({'file': f'crop{i}.png', 'out': s.run(None, {'crop': (np.asarray(im, np.float32).transpose(2, 0, 1) / 255)[None]})[0][0].tolist()})
json.dump(R, open(f'{a.out}/reference.json', 'w')); print([len(x['dets']) for x in R['detect']], len(R['state']))
