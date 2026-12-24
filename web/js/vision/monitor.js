// The verifier. Inputs: camera images, the written specification, and what the controller itself reports
// (its ledger and arm encoders). It has no access to the simulated truth.
import { World } from '../core/world.js';
import { SINGLE } from '../core/layout.js';
import { VESSELS } from '../core/vessels.js';
import { colorOf, deltaE, colorName, cloneMix, volumeOf } from '../core/liquids.js';
import { labelScene, cameraFor } from '../core/geometry.js';
import { iou } from './decode.js';

export const DEFAULT_THRESHOLDS = { tip: 0.25, foreign_object: 0.45, loose_tip: 0.45, spill: 0.45, cap: 0.4, labware: 0.2, shiftMm: 6, dE: 15, sFill: 0.08, sColor: 0.15 };
const CLASS_OF = { tipbox: 'tip_rack', plate: 'plate', tuberack: 'tube_rack', trough: 'trough', falcon: 'conical_tube', vial: 'vial' };
const mid = (b) => [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
export const WORDS = { match: 'match', discrepancy: 'discrepancy', inconclusive: 'inconclusive' };

export class Monitor {
  constructor(vision, protocol, thresholds = {}) {
    this.v = vision; this.p = protocol; this.th = { ...DEFAULT_THRESHOLDS, ...thresholds }; this.records = [];
    this.nominal = new World();
    for (const id of protocol.tubes || []) this.nominal.vessel(id).present = true;
    for (const id of protocol.capped || []) this.nominal.vessel(id).capped = true;
    const used = new Set(), add = (v) => v && used.add(v.split(':')[0]);
    for (const s of protocol.steps) { add(s.from); add(s.to); add(s.vessel); add(s.rack); }
    this.used = [...used];
  }
  /** Where each expected object should appear, from the calibrated camera and the controller's own state. */
  expected(robot, camName, only) {
    for (const [id, m] of robot.belief.mixes) this.nominal.vessel(id).mix = cloneMix(m);
    const tip = robot.belief.tip ? { tip: robot.belief.tip, mix: robot.belief.tipMix } : null;
    return labelScene({ world: this.nominal, pose: robot.pose, tip }, cameraFor(camName, 640, 480), { minVisible: 0.05, only });
  }
  record(r) { const e = { ...r, run: this.p.id }; this.records.push(e); return e; }

  async tipcheck(ev, robot, capture) {
    const t0 = performance.now(), want = !!robot.belief.tip, seen = []; let best = 0, chan = 0;
    const shots = []; // both cameras fire at the same instant; the arm keeps moving while the network runs
    for (const cam of ['oblique', 'front']) { const exp = this.expected(robot, cam, (o) => o.cls === 'tip' || o.cls === 'channel'), T = exp.find((o) => o.cls === 'tip'), C = exp.find((o) => o.cls === 'channel'); if (T && T.visible >= 0.5 && T.inFrame >= 0.7) shots.push({ cam, T, C, img: capture(cam) }); }
    for (const { cam, T, C, img } of shots) {
      const { dets, ms } = await this.v.detect(img, 0.1), [cx, cy] = mid(T.box), h = T.box[3] - T.box[1];
      const near = (d, k) => { const m = mid(d.box); return Math.abs(m[0] - cx) < 14 + h * 0.2 && Math.abs(m[1] - cy) < h * k; };
      const hit = dets.filter((d) => d.cls === 'tip' && near(d, 0.6)).sort((a, b) => b.conf - a.conf)[0], ch = dets.filter((d) => d.cls === 'channel' && C && Math.abs(d.box[2] - C.box[2]) < 30).sort((a, b) => b.conf - a.conf)[0];
      best = Math.max(best, hit?.conf || 0); chan = Math.max(chan, ch?.conf || 0); seen.push({ cam, dets, ms, box: hit?.box || T.box, img });
      if (best >= this.th.tip) break;
    }
    const decision = best >= this.th.tip ? 'match' : seen.length ? 'discrepancy' : 'inconclusive', s = seen.at(-1);
    return this.record({ req: 'R3', at: 'tip check', when: ev.msg, t: ev.t, clock: ev.clock, vessel: 'channel', camera: s?.cam, box: s?.box, expected: want ? 'tip attached' : 'no tip', observed: best >= this.th.tip ? `tip seen (${best.toFixed(2)})` : seen.length ? 'no tip on the channel' : 'channel not in view', decision, score: best, ms: performance.now() - t0, views: seen });
  }

  async checkpoint(ev, robot, capture) {
    const t0 = performance.now(), views = {}, out = [], at = ev.id, base = { at, t: ev.t, clock: ev.clock };
    const need = new Set([...this.used, ...(ev.checks || []).map((c) => c.vessel)]);
    for (const cam of ['overhead', 'oblique', 'side', 'front']) { const img = capture(cam), r = await this.v.detect(img, 0.1); views[cam] = { cam, img, dets: r.dets, ms: r.ms, exp: this.expected(robot, cam, (o) => need.has(o.id)) }; }
    const add = (r) => out.push(this.record({ ...base, ...r }));
    // R5 labware present, in place, uncapped
    for (const id of this.used) {
      const lab = this.nominal.lab(id), cls = CLASS_OF[lab.type], cam = lab.type === 'vial' ? 'side' : 'overhead', V = views[cam], e = V.exp.find((o) => o.id === id); if (!e || e.visible < 0.4) continue;
      const c = cameraFor(cam, 640, 480), z = c.project([lab.x, lab.y + 20, lab.z])[2], mm = z / c.f, size = Math.hypot(e.box[2] - e.box[0], e.box[3] - e.box[1]);
      const cand = V.dets.filter((d) => d.cls === cls && d.conf >= this.th.labware).map((d) => ({ d, k: Math.hypot(mid(d.box)[0] - mid(e.box)[0], mid(d.box)[1] - mid(e.box)[1]), o: iou(d.box, e.box) })).filter((q) => q.o > 0.2 || q.k < size * 0.35).sort((a, b) => a.k - b.k)[0];
      const shift = cand ? cand.k * mm : null, bad = !cand || shift > this.th.shiftMm;
      add({ req: 'R5', vessel: id, camera: cam, box: cand?.d.box || e.box, expected: 'at taught position', observed: !cand ? 'not found' : `${shift.toFixed(1)} mm from taught position`, score: shift ?? 99, decision: bad ? 'discrepancy' : 'match' });
      if (lab.type === 'falcon' && !(this.p.capped || []).includes(id)) {
        let s = 0, b = null, where = null;
        const tubes = this.nominal.labware.filter((l) => l.type === 'falcon'); // a cap belongs to the nearest tube
        for (const cn of ['overhead', 'oblique']) {
          const K = cameraFor(cn, 640, 480), at = tubes.map((l) => ({ id: l.id, p: K.project([l.x, l.y + VESSELS.falcon.height - 5, l.z]) }));
          for (const d of views[cn].dets) if (d.cls === 'tube_cap') { const m = mid(d.box), n = at.map((q) => ({ id: q.id, k: Math.hypot(m[0] - q.p[0], m[1] - q.p[1]) })).sort((u, v) => u.k - v.k)[0]; if (n.id === id && n.k < 12 && d.conf > s) { s = d.conf; b = d.box; where = cn; } }
        }
        add({ req: 'R5', vessel: id, camera: where || 'overhead', box: b || e.box, expected: 'uncapped', observed: s >= this.th.cap ? `cap on (${s.toFixed(2)})` : 'no cap seen', score: s, decision: s >= this.th.cap ? 'discrepancy' : 'match', kind: 'cap' });
      }
    }
    // R4 clear worktable
    const found = [];
    for (const cam of ['overhead', 'oblique', 'front']) for (const d of views[cam].dets) if (['foreign_object', 'loose_tip', 'spill'].includes(d.cls)) found.push({ ...d, cam });
    found.sort((a, b) => b.conf / this.th[b.cls] - a.conf / this.th[a.cls]); const f = found[0], hit = f && f.conf >= this.th[f.cls];
    add({ req: 'R4', vessel: 'worktable', camera: f?.cam || 'overhead', box: hit ? f.box : null, expected: 'clear', observed: hit ? `${f.cls.replace('_', ' ')} (${f.conf.toFixed(2)})` : 'clear', score: f ? f.conf / this.th[f.cls] : 0, best: ['foreign_object', 'loose_tip', 'spill'].map((c) => Math.max(0, ...found.filter((q) => q.cls === c).map((q) => q.conf))), decision: hit ? 'discrepancy' : 'match' });
    // R1 colour and R2 fill
    const vessels = [...new Set((ev.checks || []).map((c) => c.vessel))], read = {};
    for (const id of vessels) {
      const type = this.nominal.vessel(id).type; if (!SINGLE.has(this.nominal.vessel(id).lab.type) || type === 'trough') continue;
      for (const cam of type === 'vial' ? ['side'] : ['oblique', 'front']) {
        // Contents are read only from a view the vessel is not hidden in: seen through a neighbouring tube, the colour is washed out.
        const V = views[cam], e = V.exp.find((o) => o.id === id); if (!e || e.visible < 0.55) continue;
        const d = V.dets.filter((q) => q.cls === CLASS_OF[type]).map((q) => ({ q, o: iou(q.box, e.full) })).filter((q) => q.o > 0.35).sort((a, b) => b.o - a.o)[0]; if (!d) continue;
        const r = (await this.v.state(V.img, [d.q.box])).out[0]; if (!read[id] || r.sColor < read[id].sColor) read[id] = { ...r, cam, box: d.q.box };
      }
    }
    for (const c of ev.checks || []) {
      const r = read[c.vessel], V = VESSELS[this.nominal.vessel(c.vessel).type];
      if (c.kind === 'color') {
        const want = colorOf(c.expected, 1.76), dE = r ? deltaE(r.rgb, want) : null, empty = r && r.fill < 0.03;
        add({ req: 'R1', vessel: c.vessel, camera: r?.cam, box: r?.box, want, got: r?.rgb, expected: colorName(want), observed: !r ? 'vessel not readable' : empty ? 'empty' : `${colorName(r.rgb)}, dE ${dE.toFixed(0)}`, score: dE, decision: !r ? 'inconclusive' : empty || dE > this.th.dE ? 'discrepancy' : r.sColor > this.th.sColor ? 'inconclusive' : 'match' });
      } else {
        const vol = r ? V.profile.volumeAt(r.fill * V.profile.depth) : null;
        add({ req: 'R2', vessel: c.vessel, camera: r?.cam, box: r?.box, vol, min: c.min, max: c.max, expected: `${(c.min / 1000).toFixed(1)} to ${(c.max / 1000).toFixed(1)} mL`, observed: r ? `${(vol / 1000).toFixed(2)} mL` : 'vessel not readable', score: vol, decision: !r ? 'inconclusive' : vol < c.min || vol > c.max ? 'discrepancy' : r.sFill > this.th.sFill ? 'inconclusive' : 'match' });
      }
    }
    return { id: at, decisions: out, views, ms: performance.now() - t0 };
  }
}
export const robotView = (sim) => ({ belief: sim.belief, pose: { ...sim.pose } }); // all the verifier may know
void volumeOf;
