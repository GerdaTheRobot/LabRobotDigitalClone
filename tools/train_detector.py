"""Fine-tune YOLO11n on synthetic frames and export ONNX.
python tools/train_detector.py --data DIR --weights yolo11n.pt --epochs 12 --name main [--limit N]"""
import argparse, glob, os, random, shutil, yaml
from ultralytics import YOLO
from train_detector_names import NAMES
a = argparse.ArgumentParser(); a.add_argument('--data', required=True); a.add_argument('--val', help='dataset holding val images'); a.add_argument('--weights', default='yolo11n.pt'); a.add_argument('--epochs', type=int, default=12)
a.add_argument('--name', default='main'); a.add_argument('--out', default='runs'); a.add_argument('--limit', type=int); a.add_argument('--fraction', type=float, default=1.0); a.add_argument('--batch', type=int, default=16); a.add_argument('--noexport', action='store_true'); a = a.parse_args()
data, val = os.path.abspath(a.data), os.path.abspath(a.val or a.data)
os.makedirs(a.out, exist_ok=True); lst = os.path.join(os.path.abspath(a.out), a.name + '_train.txt'); files = sorted(glob.glob(f'{data}/images/train/*.jpg'))[:a.limit]
open(lst, 'w').write('\n'.join(files)); y = os.path.join(a.out, a.name + '.yaml'); yaml.safe_dump({'path': data, 'train': lst, 'val': f'{val}/images/val', 'names': dict(enumerate(NAMES))}, open(y, 'w'))
from ultralytics.nn.tasks import DetectionModel
import torch
_predict = DetectionModel.predict
def _float(o): return o.float() if torch.is_tensor(o) and o.is_floating_point() else {k: _float(v) for k, v in o.items()} if isinstance(o, dict) else type(o)(_float(v) for v in o) if isinstance(o, (list, tuple)) else o
def predict(self, x, *k, **w):
    # bf16 forward pass on CPUs that support it (about 40% faster); the loss is computed in float32
    if not self.training: return _predict(self, x, *k, **w)
    with torch.autocast('cpu', torch.bfloat16): o = _predict(self, x, *k, **w)
    return _float(o)
DetectionModel.predict = predict
m = YOLO(a.weights)
m.train(data=y, epochs=a.epochs, imgsz=640, batch=a.batch, device='cpu', workers=2, project=os.path.abspath(a.out), name=a.name, exist_ok=True, seed=0, optimizer='AdamW', lr0=0.0015, lrf=0.05, warmup_epochs=0.5, cos_lr=True, fraction=a.fraction,
        mosaic=0.4, close_mosaic=max(2, a.epochs // 3), fliplr=0.5, scale=0.25, translate=0.08, hsv_h=0.01, hsv_s=0.4, hsv_v=0.3, erasing=0.0, plots=True, freeze=0, val=True, patience=0, amp=False)
if not a.noexport: print('exported', YOLO(f'{a.out}/{a.name}/weights/best.pt').export(format='onnx', imgsz=[480, 640], opset=17, simplify=True))
