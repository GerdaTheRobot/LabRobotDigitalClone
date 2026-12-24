// Promise wrapper around the vision worker, plus image preparation shared by page and evaluation.
export class Vision {
  constructor(base = './models/') { this.base = new URL(base, document.baseURI).href; this.n = 0; this.wait = new Map(); }
  async load() {
    this.w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.w.onmessage = ({ data }) => { const p = this.wait.get(data.id); this.wait.delete(data.id); data.err ? p.no(new Error(data.err)) : p.ok(data.ok); };
    this.w.onerror = (e) => { for (const p of this.wait.values()) p.no(new Error(e.message || 'Vision worker failed to start')); this.wait.clear(); };
    await this.call('init', { base: this.base }); this.ready = true; return this;
  }
  call(job, args, transfer = []) { return new Promise((ok, no) => { const id = ++this.n; this.wait.set(id, { ok, no }); this.w.postMessage({ id, job, args }, transfer); }); }
  scratch(w, h) { const c = (this._c ||= document.createElement('canvas')); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; return g; }
  /** Boxes are returned in 640 x 480 coordinates. */
  async detect(canvas, conf = 0.15) { const g = this.scratch(640, 480); g.drawImage(canvas, 0, 0, 640, 480); const d = g.getImageData(0, 0, 640, 480).data; return this.call('detect', { rgba: d, w: 640, h: 480, conf, iou: 0.55 }, [d.buffer]); }
  /** boxes: vessel boxes in 640 x 480 coordinates. Each is cropped from the full-resolution image. */
  async state(canvas, boxes) {
    if (!boxes.length) return { out: [], ms: 0 };
    const k = canvas.width / 640, all = new Uint8ClampedArray(boxes.length * 64 * 160 * 4);
    boxes.forEach(([x0, y0, x1, y1], i) => { const g = this.scratch(64, 160), w = (x1 - x0) * k, h = (y1 - y0) * k; g.drawImage(canvas, x0 * k, y0 * k - 0.0013 * h, w, h * 1.0027, 0, 0, 64, 160); all.set(g.getImageData(0, 0, 64, 160).data, i * 64 * 160 * 4); });
    return this.call('state', { rgba: all, n: boxes.length }, [all.buffer]);
  }
}
