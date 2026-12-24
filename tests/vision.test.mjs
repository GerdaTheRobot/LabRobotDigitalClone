import test from 'node:test'; import assert from 'node:assert/strict';
import { decode, iou } from '../web/js/vision/decode.js'; import { CLASSES } from '../web/js/core/geometry.js'; import { Monitor, robotView } from '../web/js/vision/monitor.js';
import { ready } from './helpers.mjs'; import { Sim } from '../web/js/core/sim.js'; import { PROTOCOLS } from '../web/js/core/protocols.js'; import { labelScene, cameraFor } from '../web/js/core/geometry.js'; import { colorOf } from '../web/js/core/liquids.js';
await ready;
test('decode keeps the best of overlapping boxes, per class', () => {
  const n = 4, nc = CLASSES.length, d = new Float32Array((4 + nc) * n), put = (i, b, c, s) => { b.forEach((v, k) => (d[k * n + i] = v)); d[(4 + c) * n + i] = s; };
  put(0, [100, 100, 40, 40], 6, 0.9); put(1, [102, 100, 40, 40], 6, 0.8); put(2, [102, 100, 40, 40], 7, 0.7); put(3, [300, 100, 40, 40], 6, 0.05);
  const o = decode(d, [1, 4 + nc, n], 0.2); assert.deepEqual(o.map((q) => q.cls), ['vial', 'liquid']); assert.deepEqual(o[0].box, [80, 80, 120, 120]); assert.ok(Math.abs(iou([0, 0, 2, 2], [1, 0, 3, 2]) - 1 / 3) < 1e-9);
});
/** A perfect "vision model" fed by the true scene: isolates the rule layer from the networks. */
let memo = {}; const seen = (sim, cam) => { const k = cam + sim.t; if (!memo[k]) memo[k] = labelScene(sim, cameraFor(cam, 640, 480), { only: sim.events.at(-1).type === 'tipcheck' ? (o) => o.cls === 'tip' || o.cls === 'channel' : undefined }); return memo[k]; };
const oracle = (sim) => ({ detect: async (cam) => ({ dets: seen(sim, cam).map((l) => ({ cls: l.cls, conf: 0.95, box: l.box, id: l.id })), ms: 0 }),
  state: async (cam, boxes) => ({ out: boxes.map((b) => { const l = seen(sim, cam).filter((q) => sim.world.vessels.has(q.id)).sort((p, q) => iou(q.box, b) - iou(p.box, b))[0], v = sim.world.vessel(l.id); return { fill: sim.world.fraction(v), rgb: colorOf(v.mix, 1.76), sFill: 0.01, sColor: 0.01 }; }), ms: 0 }) });
async function verify(p, faults, want) { memo = {}; const sim = new Sim(PROTOCOLS[p](), { faults, onCollision: 'blind' }), m = new Monitor(oracle(sim), sim.protocol); while (sim.status !== 'done') { const n = sim.events.length; sim.step(1 / 60); for (const e of sim.events.slice(n)) if (e.type === 'checkpoint' || e.type === 'tipcheck') await m[e.type](e, robotView(sim), (c) => c); if (want && bad(m.records).includes(want)) break; } return m.records; }
const bad = (r) => r.filter((d) => d.decision !== 'match').map((d) => `${d.at}:${d.req}:${d.vessel}`);
for (const p of ['mix', 'liposome', 'matrix', 'worklist']) test(`rules raise nothing on a nominal "${p}" run`, async () => { const r = await verify(p, []); assert.deepEqual(bad(r), []); assert.ok(r.length > 10); });
for (const [name, p, f, want] of [
  ['wrong liquid', 'mix', { type: 'wrong_liquid', vessel: 'Vial2', liquid: 'magenta' }, 'C1:R1:Vial2'], ['evaporation', 'mix', { type: 'evaporation', vessel: 'Vial5', draft: 11 }, 'C3:R2:Vial5'], ['lost tip', 'mix', { type: 'tip_loss', transfer: 3 }, 'tip check:R3:channel'],
  ['cap', 'liposome', { type: 'cap_on', vessel: 'Falcon1' }, 'C1:R5:Falcon1'], ['shifted vial', 'mix', { type: 'misplaced', labware: 'Vial2', dz: 10 }, 'C1:R5:Vial2'], ['missing vial', 'mix', { type: 'missing', labware: 'Vial5' }, 'C1:R5:Vial5'],
  ['pen', 'mix', { type: 'foreign_object', kind: 'pen', x: 430, z: 336 }, 'C1:R4:worktable'], ['low source', 'mix', { type: 'low_source', vessel: 'Vial2', vol: 1500 }, 'C1:R2:Vial2'],
]) test(`rules catch: ${name}`, async () => { const b = bad(await verify(p, [f], want)); assert.ok(b.includes(want), b.join(' ')); });
test('the verifier is never handed the simulated truth', () => { const s = new Sim(PROTOCOLS.mix()); assert.deepEqual(Object.keys(robotView(s)).sort(), ['belief', 'pose']); });
