"""Per-class AP on a split. python tools/eval_detector.py --weights best.pt --data DIR --split test --out file.json"""
import argparse, json, os, yaml, tempfile
from ultralytics import YOLO
from train_detector_names import NAMES
a = argparse.ArgumentParser(); a.add_argument('--weights', required=True); a.add_argument('--data', required=True); a.add_argument('--split', default='test'); a.add_argument('--out', required=True); a = a.parse_args()
t = tempfile.mkdtemp(); y = f'{t}/d.yaml'; p = os.path.abspath(a.data); yaml.safe_dump({'path': p, 'train': f'{p}/images/{a.split}', 'val': f'{p}/images/{a.split}', 'names': dict(enumerate(NAMES))}, open(y, 'w'))
m = YOLO(a.weights).val(data=y, imgsz=640, batch=16, device='cpu', workers=2, plots=False, project=t, verbose=False); b = m.box
r = {'map50': float(b.map50), 'map': float(b.map), 'precision': float(b.mp), 'recall': float(b.mr), 'classes': [{'cls': NAMES[c], 'ap50': float(b.ap50[i]), 'ap': float(b.ap[i]), 'recall': float(b.r[i])} for i, c in enumerate(b.ap_class_index)]}
json.dump(r, open(a.out, 'w'), indent=1); print(json.dumps({k: v for k, v in r.items() if k != 'classes'})); print(' '.join(f"{c['cls']}:{c['ap50']:.2f}" for c in r['classes']))
