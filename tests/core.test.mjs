import test from 'node:test'; import assert from 'node:assert/strict';
import { VESSELS, TIPS } from '../web/js/core/vessels.js';
import * as L from '../web/js/core/liquids.js';
import { World } from '../web/js/core/world.js';
import { surfaceUnder, CHUTE } from '../web/js/core/layout.js';
import { parseWorklist } from '../web/js/core/gwl.js';
import { makeRng } from '../web/js/core/rng.js';
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} vs ${b}`);

test('volume and height are inverse for every vessel and tip', () => {
  for (const p of [...Object.values(VESSELS), ...Object.values(TIPS)].map((v) => v.profile))
    for (const f of [0.01, 0.1, 0.33, 0.7, 0.99]) near(p.volumeAt(p.heightFor(f * p.capacity)), f * p.capacity, 1e-3 * p.capacity);
});
test('vessel capacities match their nominal size', () => {
  near(VESSELS.vial.profile.capacity, 13000, 1500); near(VESSELS.falcon.profile.capacity, 57000, 4000);
  near(VESSELS.well.profile.capacity, 385, 30); near(VESSELS.trough.profile.capacity, 112000, 5000);
  for (const t of Object.values(TIPS)) assert.ok(t.profile.capacity >= t.cap, 'tip holds its rated volume');
});
test('mixing is proportional: 2 parts blue + 1 part yellow', () => {
  const m = L.stockMix('blue', 200); L.addTo(m, L.stockMix('yellow', 100));
  const A = L.absorbance(m); for (let i = 0; i < 3; i++) near(A[i], (2 * L.DYES.blue[i] + L.DYES.yellow[i]) / 3, 1e-9);
  const [r, g, b] = L.colorOf(m); assert.ok(g > r && g > b, 'blue + yellow looks green');
});
test('mixing does not depend on order, and splitting keeps composition', () => {
  const a = L.stockMix('red', 120); L.addTo(a, L.stockMix('cyan', 80)); const b = L.stockMix('cyan', 80); L.addTo(b, L.stockMix('red', 120));
  L.absorbance(a).forEach((v, i) => near(v, L.absorbance(b)[i], 1e-12));
  const before = L.absorbance(a), part = L.takeFrom(a, 70); near(L.volumeOf(part) + L.volumeOf(a), 200, 1e-9);
  L.absorbance(part).forEach((v, i) => near(v, before[i], 1e-12));
});
test('evaporation removes ethanol first and concentrates the dye', () => {
  const m = L.stockMix('blue', 5000), a0 = L.absorbance(m)[0], e0 = m.ethanol / L.volumeOf(m);
  let lost = 0; for (let i = 0; i < 100; i++) lost += L.evaporate(m, 243, 0.1, 8);
  assert.ok(lost > 1000); near(L.volumeOf(m) + lost, 5000, 1e-6);
  assert.ok(m.ethanol / L.volumeOf(m) < e0 * 0.8, 'ethanol fraction falls'); near(L.absorbance(m)[0] / a0, 5000 / L.volumeOf(m), 1e-6);
  near(m.dyes.blue, 5000, 1e-9, 'dye is not volatile');
  const w = L.stockMix('water', 5000), e = L.stockMix('ethanol', 5000);
  assert.ok(L.evaporate(e, 243, 1) > 4 * L.evaporate(w, 243, 1), 'ethanol is far more volatile than water');
});
test('collision surface: open cavities are free, walls, caps and floors are solid', () => {
  const w = new World(), v = w.lab('Vial1');
  near(surfaceUnder(w, v.x, v.z, 0.6).y, v.y + VESSELS.vial.bottom, 0.1, 'centre reaches the floor');
  near(surfaceUnder(w, v.x + 9.4, v.z, 0.6).y, v.y + 62, 0.1, 'rim is solid');
  const f = w.lab('Falcon1'); assert.ok(surfaceUnder(w, f.x, f.z, 0.6).y < 20); w.vessel('Falcon1').capped = true;
  assert.equal(surfaceUnder(w, f.x, f.z, 0.6).part, 'cap');
  assert.ok(surfaceUnder(w, CHUTE.drop.x, CHUTE.drop.z, 4.4).y < 0, 'chute slot is open'); assert.equal(surfaceUnder(w, 90, 385, 3).id, 'waste_chute');
  assert.equal(surfaceUnder(w, 290, 156, 3).id, 'Rack2'); assert.equal(surfaceUnder(w, 5000, 0, 3).id, null);
});
test('foreign objects are solid, at any rotation', () => {
  const w = new World(), o = w.addForeign('pen', 480, 330, 0.7);
  assert.equal(surfaceUnder(w, 480, 330, 1).id, o.id);
  assert.equal(surfaceUnder(w, 480 + 60 * Math.cos(0.7), 330 - 60 * Math.sin(0.7), 1).id, o.id); assert.notEqual(surfaceUnder(w, 480 + 60 * Math.cos(0.7), 330 + 60 * Math.sin(0.7), 1).id, o.id);
});
test('worklist parser reads Tecan records and rejects bad ones with a line number', () => {
  const r = parseWorklist('A;Vial1;;;1;;100;;;\nD;Plate1;;;9;;100;;;\nW;');
  assert.deepEqual(r.steps.map((s) => s.op), ['tip', 'aspirate', 'dispense', 'drop']); assert.equal(r.steps[2].vessel, 'Plate1:A2');
  assert.throws(() => parseWorklist('A;Nope;;;1;;100;;;'), /Line 1: unknown rack/); assert.throws(() => parseWorklist('A;Vial1;;;1;;100;;;\nD;Plate1;;;97;;100;;;'), /Line 2: position/);
  assert.throws(() => parseWorklist('A;Vial1;;;1;;100;;;\nD;Plate1;;;1;;150;;;'), /more than was aspirated/); assert.throws(() => parseWorklist('X;1'), /not supported/); assert.throws(() => parseWorklist('A;Vial1;;;1;;-5;;;'), /volume/);
});
test('random generator is reproducible', () => { const a = makeRng(7), b = makeRng(7); for (let i = 0; i < 50; i++) assert.equal(a.next(), b.next()); });
