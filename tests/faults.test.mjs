import test from 'node:test'; import assert from 'node:assert/strict';
import { ready } from './helpers.mjs';
import { Sim } from '../web/js/core/sim.js'; import { PROTOCOLS } from '../web/js/core/protocols.js'; import { volumeOf } from '../web/js/core/liquids.js';
await ready;
const run = (p, faults, o = {}) => { const s = new Sim(PROTOCOLS[p](), { faults, ...o }); s.v0 = s.world.totalLiquid(); s.runToEnd(); return s; };
const has = (s, t) => s.events.some((e) => e.type === t);
const balance = (s) => { let v = s.world.totalLiquid() + volumeOf(s.world.binWaste) + s.world.evaporated + (s.tip ? volumeOf(s.tip.mix) : 0); for (const x of [...s.world.spills, ...s.world.loose]) v += volumeOf(x.mix); assert.ok(Math.abs(v - s.v0) < 1e-6 * s.v0, `${v} vs ${s.v0}`); };

test('lost tip: robot finishes and claims success although liquid was never delivered', () => {
  const s = run('mix', [{ type: 'tip_loss', transfer: 3 }]);
  assert.equal(s.status, 'done'); assert.ok(s.events.some((e) => e.msg.includes('completed successfully')));
  assert.ok(has(s, 'tip_lost') && has(s, 'spill') && has(s, 'short_aspirate')); assert.equal(s.world.loose.length, 1); assert.ok(s.world.loose[0].resting);
  assert.ok(s.world.volume('Vial5') < s.beliefVol('Vial5') - 900); balance(s);
});
test('evaporation: tip ends above the real surface and draws air, unnoticed', () => {
  const s = run('mix', [{ type: 'evaporation', vessel: 'Vial5', draft: 10 }]); assert.equal(s.status, 'done'); assert.ok(has(s, 'short_aspirate')); assert.ok(s.world.volume('Vial5') < s.beliefVol('Vial5') * 0.9); balance(s);
});
test('wrong liquid changes the mixture, the ledger does not know', () => {
  const s = run('mix', [{ type: 'wrong_liquid', vessel: 'Vial2', liquid: 'magenta' }]); assert.ok(s.world.vessel('Vial5').mix.dyes.magenta > 0); assert.equal(s.belief.mixes.get('Vial5').dyes.magenta, undefined);
});
test('under-filled source gives short aspiration', () => { const s = run('mix', [{ type: 'low_source', vessel: 'Vial2', vol: 1500 }]); assert.ok(has(s, 'short_aspirate')); balance(s); });
test('cap left on: collision with the cap stops the arm', () => { const s = run('liposome', [{ type: 'cap_on', vessel: 'Falcon1' }]); assert.equal(s.status, 'halted'); const c = s.events.find((e) => e.type === 'collision'); assert.equal(c.with, 'Falcon1'); assert.equal(c.part, 'cap'); });
test('shifted vial: tip hits the glass', () => { const s = run('mix', [{ type: 'misplaced', labware: 'Vial2', dx: 0, dz: 9 }]); assert.equal(s.events.find((e) => e.type === 'collision').with, 'Vial2'); });
test('travel height too low: tip strikes the vial wall sideways', () => { const s = run('mix', [{ type: 'low_travel', height: 55 }]); const c = s.events.find((e) => e.type === 'collision'); assert.equal(c.with, 'Vial1'); assert.ok(c.lateral); });
test('object lying on a plate is hit by the descending tip', () => { const s = run('mix', [{ type: 'foreign_object', kind: 'phone', x: 420, z: 140 }]); assert.match(s.events.find((e) => e.type === 'collision').with, /foreign/); });
test('blind mode logs the collision and keeps going', () => { const s = run('mix', [{ type: 'misplaced', labware: 'Vial2', dz: 9 }], { onCollision: 'blind' }); assert.equal(s.status, 'done'); assert.ok(has(s, 'collision')); });
test('missing receiving vial: liquid ends on the worktable', () => { const s = run('mix', [{ type: 'missing', labware: 'Vial5' }]); assert.ok(has(s, 'spill')); assert.ok(s.world.spills.length <= 3); balance(s); });
test('shifted tip box: channel hits it', () => { const s = run('mix', [{ type: 'misplaced', labware: 'Tips1000', dx: 5 }]); assert.equal(s.events.find((e) => e.type === 'collision').with, 'Tips1000'); });
test('a lost tip comes to rest on a real surface (worktable, labware or bench) for many drop points', () => {
  for (let k = 0; k < 12; k++) { const s = new Sim(PROTOCOLS.liposome(), { faults: [{ type: 'tip_loss', transfer: 1 + (k % 4), progress: (k + 1) / 13 }] }); s.runToEnd({ stop: (e) => e.type === 'tip_rest' || e.type === 'tip_binned' }); const t = s.world.loose[0]; assert.ok(t && t.resting, 'k=' + k); assert.ok((t.pos.y > -5 && t.pos.y < 200) || Math.abs(t.pos.y + 250) < 8, `k=${k} y=${t.pos.y}`); }
});
test('the arm can visit every vessel position without touching anything', () => {
  const s = new Sim(PROTOCOLS.mix()); s.dt = 1 / 30;
  for (const w of s.world.vessels.values()) { if (!w.present) continue; const p = s.world.pos(w); for (const _ of s.goto(p.x, p.z)); for (const _ of s.move({ h: p.floor + 4 })); }
  assert.deepEqual(s.events.filter((e) => e.type === 'collision').map((e) => e.msg), []);
});
