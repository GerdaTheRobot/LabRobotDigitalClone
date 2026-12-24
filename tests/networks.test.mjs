// The trained networks must give the same answers in the browser worker as in Python onnxruntime.
import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { openRenderer } from '../tools/browser.mjs';
const dir = new URL('./fixtures/', import.meta.url), file = new URL('reference.json', dir), ref = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : null;
const src = (f) => 'data:image/png;base64,' + fs.readFileSync(new URL(f, dir)).toString('base64');
// Skipped only until the first trained models and their reference outputs are committed.
test('browser networks match Python onnxruntime', { skip: ref ? false : 'no trained models yet: run tools/make_reference.py' }, async () => {
  const { page, close } = await openRenderer();
  try {
    const got = await page.evaluate(async ([det, st]) => {
      const { Vision } = await import('/js/vision/client.js'), v = await new Vision('./models/').load();
      const px = async (s, w, h) => { const i = new Image(); i.src = s; await i.decode(); const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, w, h).data; };
      const D = [], S = []; for (const s of det) D.push(await v.call('detect', { rgba: await px(s, 640, 480), w: 640, h: 480, conf: 0.25, iou: 0.55 })); for (const s of st) S.push((await v.call('state', { rgba: await px(s, 64, 160), n: 1 })).out[0]); return { D, S };
    }, [ref.detect.map((q) => src(q.file)), ref.state.map((q) => src(q.file))]);
    let n = 0;
    ref.detect.forEach((q, i) => {
      const g = got.D[i].dets, clear = (l) => l.filter((d) => d.conf > 0.27); // boxes at the 0.25 cut may fall either side
      for (const [a, b] of [[clear(q.dets), g], [clear(g), q.dets]]) for (const d of a) { assert.ok(b.some((o) => o.cls === d.cls && Math.abs(o.conf - d.conf) < 0.02 && o.box.every((x, k) => Math.abs(x - d.box[k]) < 1)), `${q.file} ${d.cls} ${d.conf}`); n++; }
    });
    assert.ok(n > 40, `only ${n} boxes compared`);
    ref.state.forEach((q, i) => { const g = got.S[i]; assert.ok(Math.abs(g.fill - q.out[0]) < 0.005); g.rgb.forEach((x, k) => assert.ok(Math.abs(x - q.out[1 + k]) < 0.005)); assert.ok(Math.abs(g.sFill - Math.exp(q.out[4] / 2)) < 0.005); });
    console.log(`detector ${got.D.map((d) => d.ms.toFixed(0)).join('/')} ms per image, state ${got.S.at(-1).ms ?? ''}`);
  } finally { await close(); }
});
