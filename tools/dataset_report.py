"""Count the dataset and read the label check. python tools/dataset_report.py --data DIR --labels-log FILE --out reports"""
import argparse, collections, glob, json, os, re, sys; sys.path.insert(0, os.path.dirname(__file__))
from train_detector_names import NAMES
a = argparse.ArgumentParser(); a.add_argument('--data', required=True); a.add_argument('--labels-log', required=True); a.add_argument('--out', default='reports'); a = a.parse_args()
im = {s: glob.glob(f'{a.data}/images/{s}/*.jpg') for s in ('train', 'val', 'test')}; C = collections.Counter(NAMES[int(l.split()[0])] for f in glob.glob(f'{a.data}/labels/train/*.txt') for l in open(f))
t = sorted(os.path.getmtime(f) for f in im['train']); rate = (len(t) - 1) / (t[-1] - t[0])  # wall-clock rate of the real render, from file times
json.dump({**{k: len(v) for k, v in im.items()}, 'boxes': sum(C.values()), 'per_class': dict(C.most_common()), 'rate': round(rate, 1), 'samples': sorted(os.listdir('web/media/data'))}, open(f'{a.out}/dataset.json', 'w'), indent=1)
m = re.search(r'(\d+) labels, mean IoU ([\d.]+), ([\d.]+)% within', open(a.labels_log).read()); json.dump({'n': int(m[1]), 'miou': float(m[2]), 'close_pct': float(m[3])}, open(f'{a.out}/labels.json', 'w'))
print(open(f'{a.out}/dataset.json').read(), open(f'{a.out}/labels.json').read())
