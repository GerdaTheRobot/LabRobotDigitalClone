// Neural networks run here, off the main thread. Images in, detections and vessel states out.
import * as ort from '../../vendor/ort.wasm.min.mjs';
import { decode } from './decode.js';
ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error';
ort.env.wasm.wasmPaths = new URL('../../vendor/', import.meta.url).href;
let det, state;
const load = async (url) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); return ort.InferenceSession.create(new Uint8Array(await r.arrayBuffer()), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }); };
const chw = (rgba, n, w, h) => { const t = new Float32Array(n * 3 * w * h), a = w * h; for (let k = 0; k < n; k++) for (let i = 0, j = k * a * 4, o = k * 3 * a; i < a; i++, j += 4) { t[o + i] = rgba[j] / 255; t[o + a + i] = rgba[j + 1] / 255; t[o + 2 * a + i] = rgba[j + 2] / 255; } return t; };
const jobs = {
  async init({ base }) { [det, state] = await Promise.all([load(base + 'detector.onnx'), load(base + 'state.onnx')]); return true; },
  async detect({ rgba, w, h, conf, iou }) { const t = performance.now(), o = await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', chw(rgba, 1, w, h), [1, 3, h, w]) }), y = o[det.outputNames[0]]; return { dets: decode(y.data, y.dims, conf, iou), ms: performance.now() - t }; },
  async state({ rgba, n }) { const t = performance.now(), o = await state.run({ crop: new ort.Tensor('float32', chw(rgba, n, 64, 160), [n, 3, 160, 64]) }), y = o.state.data; return { out: Array.from({ length: n }, (_, i) => { const q = y.slice(i * 6, i * 6 + 6); return { fill: q[0], rgb: [q[1], q[2], q[3]], sFill: Math.exp(q[4] / 2), sColor: Math.exp(q[5] / 2) }; }), ms: performance.now() - t }; },
};
let chain = Promise.resolve();
self.onmessage = ({ data: { id, job, args } }) => { chain = chain.then(async () => { try { self.postMessage({ id, ok: await jobs[job](args) }); } catch (e) { self.postMessage({ id, err: String(e?.message || e) }); } }); };
