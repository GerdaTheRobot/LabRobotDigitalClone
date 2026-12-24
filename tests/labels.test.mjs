// Labels come from geometry only. Here they are checked against an independent pixel-exact ID render.
import test from 'node:test'; import assert from 'node:assert/strict'; import { openRenderer } from '../tools/browser.mjs';
import { makeCamera, blocks } from '../web/js/core/geometry.js';
test('ray blocking against box, cylinder and ball', () => {
  const o = [0, 0, 0], d = [1, 0, 0]; const B = { t: 'box', c: [50, 0, 0], h: [5, 5, 5], yaw: 0.4 }, C = { t: 'cone', a: [50, -10, 0], b: [50, 10, 0], ra: 4, rb: 4 }, S = { t: 'ball', c: [50, 0, 0], r: [4, 4, 4], yaw: 0 };
  for (const p of [B, C, S]) { assert.ok(blocks(p, o, d, 100)); assert.ok(!blocks(p, o, d, 40)); assert.ok(!blocks(p, o, [0, 1, 0], 100)); assert.ok(!blocks(p, [0, 0, 20], d, 100)); }
});
test('camera projection matches the pinhole model', () => { const c = makeCamera({ pos: [0, 0, 100], target: [0, 0, 0], fov: 90, w: 200, h: 200 }); const p = c.project([50, 50, 0]); assert.ok(Math.abs(p[0] - 150) < 1e-9 && Math.abs(p[1] - 50) < 1e-9); });
test('geometry labels agree with the ID render', { timeout: 600000 }, async () => {
  const { page, close } = await openRenderer();
  const res = await page.evaluate(async () => {
    const { THREE, view, renderer } = T, out = [];
    const cases = [['mix', 32, 'oblique'], ['mix', 32, 'overhead'], ['mix', 44, 'side'], ['liposome', 60, 'front'], ['mix', 40, 'oblique']];
    for (const [i, [p, t, c]] of cases.entries()) {
      const faults = i >= 3 ? [{ type: 'tip_loss', transfer: 1 }, { type: 'foreign_object', kind: ['pen', 'tape'][i - 3], x: 470, z: 330, yaw: 0.5 }] : [];
      const s = new T.Sim(T.P.PROTOCOLS[p](), { faults }); s.runToEnd({ stop: () => s.t > t }); view.attach(s);
      const cam = T.cameraFor(c, 640, 480), labels = T.labelScene(s, cam); T.renderCam(cam);
      const white = new THREE.MeshBasicMaterial({ color: '#fff', side: THREE.DoubleSide, toneMapped: false }), black = new THREE.MeshBasicMaterial({ color: '#000', side: THREE.DoubleSide, toneMapped: false });
      const own = (id) => { // meshes of a labelled object
        const L = view.labs, S = new Set(), add = (g) => g.traverse((o) => o.isMesh && S.add(o));
        if (id === 'channel') { add(view.rod); for (const k in view.tipMesh) view.tipMesh[k].traverse((o) => S.delete(o)); S.delete(view.tipLiquid); }
        else if (id === 'tip_mounted') add(view.tipMesh[s.tip.tip]);
        else if (id.endsWith('_liquid')) S.add(L.get(id.slice(0, -7)).liquids[0].l);
        else if (id.endsWith('_cap')) add(L.get(id.slice(0, -4)).cap);
        else if (L.has(id)) { const e = L.get(id); add(e.g); if (e.liquids[0]) S.delete(e.liquids[0].l); e.cap?.traverse((o) => S.delete(o)); }
        else if (view.loose.has(id)) add(view.loose.get(id)); else if (view.spills.has(id)) add(view.spills.get(id)); else if (view.foreign.has(id)) add(view.foreign.get(id)); else return null;
        return S;
      };
      const bg = view.scene.background; view.scene.background = new THREE.Color('#000'); const gl = renderer.getContext(), px = new Uint8Array(640 * 480 * 4);
      for (const l of labels) {
        const S = own(l.id); if (!S) continue; const saved = []; const host = l.id.endsWith('_liquid') ? null : l.id;
        view.root.traverse((o) => { if (!o.isMesh) return; saved.push([o, o.material, o.visible, o.castShadow]); const m = o.material; if (S.has(o)) o.material = white; else if (m.transparent && !(o.userData.key !== undefined && m.opacity > 0.75 && !(host && view.labs.get(host)?.liquids[0]?.l === o))) o.visible = false; else o.material = black; });
        T.renderer.render(view.scene, (await import('./js/render/scene.js')).threeCamera(cam)); gl.readPixels(0, 0, 640, 480, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1; for (let y = 0; y < 480; y++) for (let x = 0; x < 640; x++) if (px[(y * 640 + x) * 4] > 127) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, 479 - y); y1 = Math.max(y1, 480 - y); }
        for (const [o, m, v] of saved) { o.material = m; o.visible = v; }
        const b = l.box, I = Math.max(0, Math.min(b[2], x1) - Math.max(b[0], x0)) * Math.max(0, Math.min(b[3], y1) - Math.max(b[1], y0)), U = (b[2] - b[0]) * (b[3] - b[1]) + Math.max(0, x1 - x0) * Math.max(0, y1 - y0) - I;
        const err = Math.max(Math.abs(b[0] - x0), Math.abs(b[1] - y0), Math.abs(b[2] - x1), Math.abs(b[3] - y1)); out.push({ c: i + c, id: l.id, cls: l.cls, iou: I / U, err, vis: l.visible, box: b.map(Math.round), px: [x0, y0, x1, y1] });
      }
      view.scene.background = bg;
    }
    return out;
  });
  await close();
  const worst = res.slice().sort((a, b) => a.iou - b.iou); if (process.env.V) console.log(worst.slice(0, 25).map((r) => JSON.stringify(r)).join('\n'));
  const mean = res.reduce((s, r) => s + r.iou, 0) / res.length, ok = res.filter((r) => r.iou > 0.8 || r.err < 2).length / res.length;
  console.log(`# ${res.length} labels, mean IoU ${mean.toFixed(3)}, ${(ok * 100).toFixed(1)}% within IoU 0.8 or 2 px`);
  assert.ok(new Set(res.map((r) => r.cls)).size >= 12, 'classes covered: ' + [...new Set(res.map((r) => r.cls))]); assert.ok(mean > 0.93); assert.ok(ok > 0.95);
});
