import test from 'node:test'; import assert from 'node:assert/strict';
import { ready } from './helpers.mjs';
import { Sim } from '../web/js/core/sim.js'; import { PROTOCOLS, threeLiquidMix } from '../web/js/core/protocols.js';
import { volumeOf, absorbance, DYES, colorOf, deltaE } from '../web/js/core/liquids.js';
await ready;
const near = (a, b, e, m) => assert.ok(Math.abs(a - b) <= e, `${m || ''} ${a} vs ${b}`);
const run = (p, o) => { const s = new Sim(p, o); const v0 = s.world.totalLiquid(); s.runToEnd(); return { s, v0 }; };
const conserved = ({ s, v0 }) => {
  let v = s.world.totalLiquid() + volumeOf(s.world.binWaste) + s.world.evaporated + (s.tip ? volumeOf(s.tip.mix) : 0);
  for (const x of s.world.spills) v += volumeOf(x.mix); for (const x of s.world.loose) v += volumeOf(x.mix);
  near(v, v0, 1e-6 * v0, 'total liquid');
};
for (const [id, make] of Object.entries(PROTOCOLS)) test(`protocol "${id}" completes cleanly and conserves liquid`, () => {
  const r = run(make()), { s } = r;
  assert.equal(s.status, 'done');
  const bad = s.events.filter((e) => ['collision', 'short_aspirate', 'spill', 'overflow', 'tip_lost', 'pickup_failed', 'halt'].includes(e.type)); assert.deepEqual(bad.map((e) => e.msg), []);
  conserved(r);
  const tips = s.events.filter((e) => e.type === 'ok' && e.msg.startsWith('Get tip')).length;
  assert.equal(s.world.binCount, tips, 'every used tip went down the chute'); assert.equal(s.world.loose.length, 0); assert.equal(s.tip, null);
  for (const [v, m] of s.belief.mixes) near(volumeOf(s.world.vessel(v).mix), volumeOf(m), Math.max(3, 0.01 * volumeOf(m)), 'ledger agrees with truth for ' + v);
});
test('mix: source falls, tip fills, destination rises by the same amount', () => {
  const s = new Sim(threeLiquidMix()); let peak = 0, before = null;
  while (!s.events.some((e) => e.type === 'ok' && e.msg.startsWith('Dispense'))) { s.step(1 / 60); if (s.tip) peak = Math.max(peak, volumeOf(s.tip.mix)); if (!before && s.events.some((e) => e.msg.startsWith('Aspirate') && e.type === 'ok')) before = [s.world.volume('Vial1'), volumeOf(s.tip.mix), s.world.volume('Vial5')]; }
  near(before[0], 6000, 3); near(before[1], 1000, 1); assert.equal(before[2], 0); near(peak, 1000, 1); near(s.world.volume('Vial5'), 1000, 1); near(volumeOf(s.tip.mix), 0, 1e-6);
});
test('mix: final colour equals the volume-weighted absorbance', () => {
  const s = new Sim(threeLiquidMix()); s.runToEnd({ stop: (e) => e.id === 'C2' });
  const m = s.world.vessel('Vial5').mix, V = volumeOf(m), k = 5000 / V; // k corrects for minutes of evaporation
  absorbance(m).forEach((a, i) => near(a, k * (2 * DYES.blue[i] + 2 * DYES.yellow[i] + DYES.red[i]) / 5, 1e-3));
});
test('dilution: each well has half the dye of the one before', () => {
  const { s } = run(PROTOCOLS.dilution()); const c = [1, 2, 3, 4, 5, 6, 7, 8].map((i) => { const m = s.world.vessel(`Plate1:A${i}`).mix; return (m.dyes.purple || 0) / volumeOf(m); });
  for (let i = 1; i < 8; i++) near(c[i] / c[i - 1], 0.5, 0.03, `step ${i}`); assert.equal(s.world.vessel('Plate1:A9').mix.dyes.purple || 0, 0);
});
test('matrix: every blend has the planned total and distinct colours', () => {
  const { s } = run(PROTOCOLS.matrix()); const cols = [...'ABCDEFG'].map((r) => { const w = s.world.vessel(`Plate3:${r}1`); near(volumeOf(w.mix), 150, 3); return colorOf(w.mix); });
  for (let i = 1; i < 7; i++) assert.ok(deltaE(cols[i], cols[i - 1]) > 5);
});
test('worklist: 1:1 blend of green and orange', () => { const { s } = run(PROTOCOLS.worklist()); const m = s.world.vessel('Rack1:A3').mix; near(m.dyes.green / m.dyes.orange, 1, 0.02); });
test('runs are deterministic', () => { const f = [{ type: 'tip_loss', transfer: 2 }]; const a = run(threeLiquidMix(), { faults: f }).s, b = run(threeLiquidMix(), { faults: f }).s; assert.equal(JSON.stringify(a.events), JSON.stringify(b.events)); });
test('result barely depends on the frame rate', () => { for (const dt of [1 / 30, 1 / 120]) { const s = new Sim(threeLiquidMix()); s.runToEnd({ dt }); assert.equal(s.status, 'done'); near(s.world.volume('Vial5'), 4050, 12); } });
export { conserved, run };
