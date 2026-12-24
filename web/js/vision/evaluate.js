// Closed-loop evaluation: simulate a complete run, render the monitoring cameras under unseen conditions, let
// the verifier decide, then compare its decisions with the twin's physical truth.
import { Sim } from '../core/sim.js';
import { threeLiquidMix, PROTOCOLS } from '../core/protocols.js';
import { DYES, stockMix, colorOf, deltaE } from '../core/liquids.js';
import { makeRng } from '../core/rng.js';
import { makeCamera, CAMERAS } from '../core/geometry.js';
import { randomLook, placeForeign, TRAIN_KINDS, sensor } from '../render/randomize.js';
import { Monitor, robotView } from './monitor.js';
import { MODES } from './modes.js';
export { MODES };

/** Baseline without any network: mean pixel colour low in the vessel at its taught position, as a fixed rule would read it. */
function plainColor(V, id) {
  const e = V.exp.find((o) => o.id === id); if (!e) return null; const k = V.img.width / 640, [x0, y0, x1, y1] = e.box, w = x1 - x0, h = y1 - y0;
  const X = Math.round((x0 + 0.35 * w) * k), Y = Math.round((y0 + 0.75 * h) * k), W = Math.max(1, Math.round(0.3 * w * k)), H = Math.max(1, Math.round(0.15 * h * k)), q = V.img.getContext('2d').getImageData(X, Y, W, H).data, m = [0, 0, 0];
  for (let i = 0; i < q.length; i += 4) for (let c = 0; c < 3; c++) m[c] += q[i + c] / 255; return m.map((v) => v / (q.length / 4));
}
/** One randomised trial. Nominal and fault trials of a mode share the same generator. */
export function makeTrial(mode, seed, fault) {
  const r = makeRng(seed * 104729 + 7), names = Object.keys(DYES); let p, f = [];
  const rgb = (n) => colorOf(stockMix(n, 1), 1.76), far = (n) => names.filter((m) => deltaE(rgb(m), rgb(n)) > 30);
  if (mode === 'cap_on') p = PROTOCOLS.liposome();
  else { const [a, b, c] = r.shuffle(names); p = threeLiquidMix(a, b, c, [r.pick([1000, 2000]), r.pick([1000, 2000]), r.pick([1000, 2000])]); }
  for (const s of p.setup) if (/^Vial/.test(s.vessel)) s.vol = Math.round(r.range(5500, 9500) / 100) * 100;
  const src = 'Vial' + r.int(1, 3);
  if (fault) {
    if (mode === 'wrong_liquid') f = [{ type: mode, vessel: src, liquid: r.pick(far(p.setup.find((s) => s.vessel === src).liquid)) }];
    if (mode === 'evaporation') f = [{ type: mode, vessel: 'Vial5', draft: r.range(9, 16) }];
    if (mode === 'low_source') f = [{ type: mode, vessel: src, vol: r.range(500, 3500) }];
    if (mode === 'tip_loss') f = [{ type: mode, transfer: r.int(1, 5), progress: r.range(0.15, 0.8) }];
    if (mode === 'cap_on') f = [{ type: mode, vessel: 'Falcon1' }];
    if (mode === 'misplaced') { const lab = r.pick(['Tips1000', 'Tips200', 'Plate2', 'Vial1', 'Vial2', 'Vial3', 'Vial5']), s = r.range(9, 15) * r.pick([-1, 1]), v = lab.startsWith('Vial'); f = [{ type: mode, labware: lab, dx: v ? 0 : r.chance(0.5) ? s : 0, dz: 0 }]; if (!f[0].dx) f[0].dz = s; }
  }
  const sim = new Sim(p, { faults: f, onCollision: 'blind' });
  // Operators never place things perfectly: every trial, nominal or not, has up to 1 mm of slack.
  for (const l of sim.world.labware) { l.x += r.range(-1, 1); l.z += r.range(-1, 1); }
  let kind = null; if (fault && mode === 'foreign_object') { kind = r.pick([...TRAIN_KINDS, 'scissors']); placeForeign(r, sim.world, kind); }
  if (fault && mode === 'foreign_object' && sim.physics) { sim.physics.free(); sim.physics = new sim.physics.constructor(sim.world); }
  // The cameras are mounted slightly off their calibration, and light, colours and noise are new.
  const off = Object.fromEntries(Object.keys(CAMERAS).map((k) => [k, { p: [0, 1, 2].map(() => r.range(-2.5, 2.5)), t: [0, 1, 2].map(() => r.range(-1.5, 1.5)) }]));
  return { mode, seed, fault, protocol: p, sim, faults: f, kind, look: randomLook(r), off, rng: r };
}
export async function runTrial(t, { view, renderCam, vision, thresholds, keep = false, stopEarly = true }) {
  const { sim, off, rng } = t, mon = new Monitor(vision, t.protocol, thresholds), M = MODES[t.mode]; view.setLook(t.look); view.attach(sim);
  const capture = (name) => { const c = CAMERAS[name], o = off[name], cam = makeCamera({ ...c, pos: c.pos.map((v, i) => v + o.p[i]), target: c.target.map((v, i) => v + o.t[i]), w: 1280, h: 960 }); return sensor(rng, renderCam(cam), 1280, 960, true); };
  const lat = [], shots = []; let done = false, evapTruth = null, tipMissing = [];
  while (!['done', 'halted'].includes(sim.status) && sim.t < 900 && !done) {
    const n = sim.events.length; sim.step(1 / 60);
    for (const e of sim.events.slice(n)) {
      if (e.type !== 'checkpoint' && e.type !== 'tipcheck') continue;
      if (e.type === 'tipcheck' && t.mode !== 'tip_loss') continue; // tip checks are scored in their own mode
      const res = e.type === 'checkpoint' ? await mon.checkpoint(e, robotView(sim), capture) : { decisions: [await mon.tipcheck(e, robotView(sim), capture)], ms: 0 };
      if (e.type === 'tipcheck') { const d = res.decisions[0]; d.truth = !!sim.tip === !!sim.belief.tip; lat.push(d.ms); tipMissing.push(!d.truth); delete d.views; }
      else { lat.push(res.ms); if (keep) shots.push(res); if (e.id === 'C3') { const c = e.checks[0], v = sim.world.volume('Vial5'); evapTruth = v < c.min || v > c.max; } }
      for (const d of res.decisions) { d.truthVol = d.req === 'R2' ? sim.world.volume(d.vessel) : undefined; if (d.want) { d.trueDE = deltaE(colorOf(sim.world.vessel(d.vessel).mix, 1.76), d.want); const c = d.vessel.startsWith('Vial') && plainColor(res.views.side, d.vessel); if (c) d.plainDE = deltaE(c, d.want); } }
      if (stopEarly && t.mode !== 'tip_loss' && e.id === M.by) done = true;
      if (stopEarly && t.mode === 'tip_loss' && tipMissing.at(-1)) done = true;
    }
  }
  const recs = mon.records.map(({ views, ...d }) => d), bad = recs.filter((d) => d.decision === 'discrepancy'), inc = recs.filter((d) => d.decision === 'inconclusive');
  let present = t.fault; if (t.mode === 'evaporation' && evapTruth !== null) present = evapTruth;
  const timely = bad.filter((d) => d.req === M.req && (t.mode === 'tip_loss' ? !d.truth : d.at === M.by && (t.mode !== 'wrong_liquid' && t.mode !== 'low_source' && t.mode !== 'misplaced' || d.vessel === (t.faults[0].vessel || t.faults[0].labware)))).length > 0;
  sim.physics?.free();
  return { mode: t.mode, seed: t.seed, fault: present, kind: t.kind, faults: t.faults, recipe: t.protocol.recipe, flagged: timely, alarms: bad.map((d) => [d.req, d.at, d.vessel, d.observed, d.score]), inconclusive: inc.length, clear: !bad.length && !inc.length, latency: lat, records: recs, shots };
}

