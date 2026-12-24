import { CLASSES } from '../core/geometry.js';
export const iou = (a, b) => { const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); if (w <= 0 || h <= 0) return 0; const i = w * h; return i / ((a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i); };
/** YOLO head output [1, 4 + classes, anchors] to class-wise non-maximum-suppressed boxes. */
export function decode(d, dims, conf = 0.2, iouT = 0.55) {
  const nc = dims[1] - 4, n = dims[2], c = [];
  for (let i = 0; i < n; i++) { let b = 0, s = conf; for (let k = 0; k < nc; k++) { const v = d[(4 + k) * n + i]; if (v > s) { s = v; b = k + 1; } } if (!b) continue; const x = d[i], y = d[n + i], w = d[2 * n + i], h = d[3 * n + i]; c.push({ cls: CLASSES[b - 1], conf: s, box: [x - w / 2, y - h / 2, x + w / 2, y + h / 2] }); }
  c.sort((a, b) => b.conf - a.conf); const out = [];
  for (const q of c) if (!out.some((o) => o.cls === q.cls && iou(o.box, q.box) > iouT)) out.push(q);
  return out;
}
