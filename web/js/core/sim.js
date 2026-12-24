// The digital twin: a blind controller (what the robot believes) driving a physical world (what is true).
//  - `belief` is dead reckoning from the script, exactly like the real instrument. It never sees the world.
//  - `world`  is changed only by physics: geometry, liquid surfaces, evaporation, gravity.
// Differences between the two are the errors the vision system has to find.
import { World } from './world.js';
import { ROBOT, CHUTE, WELL_GRID, BOX_TYPES, surfaceUnder, toWorld, wellName } from './layout.js';
import { TIPS, VESSELS } from './vessels.js';
import { emptyMix, stockMix, cloneMix, takeFrom, addTo, volumeOf, evaporate } from './liquids.js';
import { TipPhysics, physicsReady } from './physics.js';

export const FLOW = 520;  // uL/s
export class Sim {
  /**
   * @param protocol see protocols.js
   * @param opts.faults      list of injected faults, see faults.js
   * @param opts.onCollision 'halt' (motor-stall behaviour) or 'blind' (keep going)
   */
  constructor(protocol, opts = {}) {
    this.protocol = protocol;
    this.faults = (opts.faults || []).map((f) => ({ ...f }));
    this.onCollision = opts.onCollision || 'halt';
    this.world = new World();
    this.t = 0;            // robot run time, s
    this.clock = 0;        // laboratory clock, s (waits run faster than real time)
    this.warp = 1;
    this.events = []; this.listeners = [];
    this.pose = { x: ROBOT.park.x, z: ROBOT.park.z, h: 320 };
    this.vel = { x: 0, z: 0, h: 0 };
    this.tip = null;       // mounted tip: {tip, mix, air}
    this.travelTipY = ROBOT.travelTipY;
    this.transfers = 0; this.tipSerial = 0;
    this.status = 'ready'; this.current = -1; this.hold = false;
    this.belief = { mixes: new Map(), tip: null, tipVol: 0, next: {} };
    this.loadDeck();
    this.physics = physicsReady() ? new TipPhysics(this.world) : null;
    this.program = this.run();
    this.dt = 0;
  }
  on(fn) { this.listeners.push(fn); return this; }
  emit(type, msg, data = {}) {
    const e = { t: this.t, clock: this.clock, step: this.current, type, msg, ...data };
    this.events.push(e); for (const l of this.listeners) l(e); return e;
  }
  /** Operator loads the deck: the declared set-up goes to the ledger, the actual set-up to the world. */
  loadDeck() {
    const W = this.world;
    const used = { Tips200: 32, Tips1000: 24, Tips50: 56, ...(this.protocol.tipsUsed || {}) };
    for (const [id, n] of Object.entries(used)) { const l = W.lab(id); for (let i = 0; i < n; i++) l.tips[i] = false; this.belief.next[id] = n; }
    for (const s of this.protocol.setup) {
      W.fill(s.vessel, s.liquid, s.vol); this.belief.mixes.set(s.vessel, stockMix(s.liquid, s.vol));
    }
    for (const id of this.protocol.tubes || []) W.vessel(id).present = true;
    for (const id of this.protocol.capped || []) W.vessel(id).capped = true;
    for (const f of this.faults) this.applySetupFault(f);
  }
  applySetupFault(f) {
    const W = this.world;
    if (f.type === 'wrong_liquid') W.fill(f.vessel, f.liquid, volumeOf(W.vessel(f.vessel).mix));
    else if (f.type === 'low_source') { const w = W.vessel(f.vessel); W.fill(f.vessel, w.liquid, f.vol); }
    else if (f.type === 'evaporation') { for (const v of f.vessels || [f.vessel]) W.vessel(v).draft = f.draft; }
    else if (f.type === 'cap_on') W.vessel(f.vessel).capped = true;
    else if (f.type === 'foreign_object') W.addForeign(f.kind, f.x, f.z, f.yaw || 0);
    else if (f.type === 'misplaced') { const l = W.lab(f.labware); l.x += f.dx || 0; l.z += f.dz || 0; l.yaw += f.yaw || 0; }
    else if (f.type === 'missing') W.lab(f.labware).present = false;
    else if (f.type === 'low_travel') this.lowTravel = f.height;
    else if (f.type !== 'tip_loss') throw new Error(`Unknown fault "${f.type}"`);
  }

  // --- time ------------------------------------------------------------------------------------
  step(dt) {
    if (this.status === 'halted') { this.physicsStep(dt); return; }
    if (this.hold) return;
    if (this.status === 'done') { this.physicsStep(dt); return; }
    if (this.status === 'ready') { this.status = 'running'; this.emit('start', `Run started: ${this.protocol.title}`); }
    this.dt = dt; this.t += dt; this.clock += dt * this.warp;
    this.world.evaporate((dt * this.warp) / 3600);
    this.physicsStep(dt);
    const r = this.program.next();
    if (r.done && this.status === 'running') {
      this.status = 'done';
      this.emit('finish', 'Controller reports: run completed successfully', { controller: true });
    }
  }
  physicsStep(dt) {
    this.physics?.step(dt, (tip) => {
      if (volumeOf(tip.mix) > 0.5) { const s = this.world.addSpill(tip.pos.x, tip.pos.z, tip.mix); tip.mix = emptyMix(); if (s) this.emit('spill', `Liquid spilled (${Math.round(volumeOf(s.mix))} uL) where the tip landed`, { truth: true, id: s.id }); }
      this.emit('tip_rest', 'Loose tip came to rest on the worktable', { truth: true, id: tip.id, pos: tip.pos });
    }, (tip) => this.toBin(tip));
  }
  toBin(tip) {
    this.world.binCount++; addTo(this.world.binWaste, tip.mix);
    this.world.loose = this.world.loose.filter((t) => t !== tip);
    this.emit('tip_binned', `Used tip fell through the waste chute (${this.world.binCount} in bin)`, { truth: true });
  }
  /** Run without rendering until finished, or until `stop(event)` returns true. */
  runToEnd({ dt = 1 / 60, maxT = 3600, stop } = {}) {
    let n = this.events.length;
    while (!['done', 'halted'].includes(this.status) && this.t < maxT && !this.hold) {
      this.step(dt);
      if (stop) for (; n < this.events.length; n++) if (stop(this.events[n])) return this.events[n];
    }
    for (let i = 0; i < 480 && this.physics?.active; i++) this.physicsStep(dt);
    return null;
  }

  // --- tool geometry and collision ----------------------------------------------------------------
  get tipLen() { return this.tip ? TIPS[this.tip.tip].len : 0; }
  get toolY() { return this.pose.h - this.tipLen; }
  stations() {
    if (!this.tip) return [[0, ROBOT.rodR]];
    const T = TIPS[this.tip.tip], out = [];
    for (let i = 0; i <= 4; i++) out.push([(i / 4) * T.len, T.endR + (T.topR - T.endR) * (i / 4)]);
    out.push([T.len, T.collarR]);
    return out;
  }
  contact(pose, ignore) {
    const y0 = pose.h - this.tipLen;
    let worst = null;
    for (const [dy, r] of this.stations()) {
      const s = surfaceUnder(this.world, pose.x, pose.z, r, ignore);
      const pen = s.y - (y0 + dy);
      if (pen > 0.05 && (!worst || pen > worst.pen)) worst = { ...s, pen };
    }
    return worst;
  }
  /** Straight move with trapezoidal speed. Yields every tick; stops on contact. */
  *move(target, { ignore, tipFault, speed = 1 } = {}) {
    const a = { ...this.pose }, b = { ...a, ...target };
    const dxz = Math.hypot(b.x - a.x, b.z - a.z), dh = Math.abs(b.h - a.h);
    if (dxz < 1e-6 && dh < 1e-6) return true;
    const plan = (d, v, acc) => { if (d <= 0) return { T: 0 }; const ta = Math.min(v / acc, Math.sqrt(d / acc)); const vp = ta * acc; return { T: 2 * ta + (d - vp * ta) / vp, ta, vp, d }; };
    const p1 = plan(dxz, ROBOT.speedXZ * speed, ROBOT.accXZ), p2 = plan(dh, ROBOT.speedZ * speed, ROBOT.accZ);
    const p = p1.T >= p2.T ? p1 : p2;
    const at = (t) => { if (t >= p.T) return 1; const { ta, vp, d, T } = p; const s = t < ta ? 0.5 * (vp / ta) * t * t : t > T - ta ? d - 0.5 * (vp / ta) * (T - t) ** 2 : vp * (t - ta / 2); return s / d; };
    const lateral = dxz > 1e-6;
    let t = 0, u0 = 0;
    while (u0 < 1) {
      t += this.dt;
      const u1 = at(t), n = Math.max(1, Math.ceil(((u1 - u0) * Math.max(dxz, dh)) / 1.5));
      for (let i = 1; i <= n; i++) {
        const u = u0 + ((u1 - u0) * i) / n;
        const q = { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u, h: a.h + (b.h - a.h) * u };
        if (tipFault && this.tip && u >= tipFault.progress) { this.loseTip('Tip detached from the channel during travel', (b.x - a.x) / p.T, (b.z - a.z) / p.T); tipFault.done = true; tipFault = null; }
        const c = (b.h < a.h || lateral) ? this.contact(q, ignore) : null;
        if (c) {
          const hard = this.collide(c, lateral, (b.x - a.x) / p.T, (b.z - a.z) / p.T);
          if (hard) { this.vel = { x: 0, z: 0, h: 0 }; return false; }
          if (!lateral) { this.vel = { x: 0, z: 0, h: 0 }; return false; }
        }
        this.vel = { x: (q.x - this.pose.x) * n / this.dt, z: (q.z - this.pose.z) * n / this.dt, h: (q.h - this.pose.h) * n / this.dt };
        this.pose = q;
      }
      u0 = u1; yield;
    }
    this.pose = b; this.vel = { x: 0, z: 0, h: 0 };
    return true;
  }
  /** Returns true when the arm has to stop. */
  collide(c, lateral, vx = 0, vz = 0) {
    const what = `${c.id}${c.part && c.part !== 'surface' ? ' (' + c.part + ')' : ''}`;
    this.emit('collision', `${this.tip ? 'Tip' : 'Channel'} collided with ${what} while ${lateral ? 'travelling' : 'descending'}`,
      { truth: true, with: c.id, part: c.part, lateral, at: { x: this.pose.x, z: this.pose.z, y: c.y } });
    if (this.onCollision === 'halt') { this.halt(`Collision with ${what}: axis stopped`); return true; }
    if (lateral && this.tip) { this.loseTip('Tip knocked off by the impact', vx * 0.4, vz * 0.4); return false; }
    if (lateral) { this.halt(`Axis stalled against ${what}`); return true; }
    return false;
  }
  halt(reason) { if (this.status !== 'halted') { this.status = 'halted'; this.emit('halt', reason); } }
  loseTip(msg, vx = 0, vz = 0) {
    const T = TIPS[this.tip.tip], half = (T.len + T.seat) / 2;
    const tip = { id: `tip_${++this.tipSerial}`, tip: this.tip.tip, mix: this.tip.mix, quat: { x: 0, y: 0, z: 0, w: 1 }, pos: { x: this.pose.x, y: this.toolY + half, z: this.pose.z }, resting: false };
    this.world.loose.push(tip); this.tip = null;
    this.physics?.add(tip, { kick: [vx * 0.6, -40, vz * 0.6], spin: [vz * 0.006 + 0.4, 0, -vx * 0.006 + 0.3] });
    this.emit('tip_lost', msg, { truth: true, id: tip.id });
  }

  // --- the blind controller -------------------------------------------------------------------------
  beliefMix(id) { if (!this.belief.mixes.has(id)) this.belief.mixes.set(id, emptyMix()); return this.belief.mixes.get(id); }
  beliefVol(id) { return volumeOf(this.beliefMix(id)); }
  ok(msg) { this.emit('ok', msg, { controller: true }); }
  /** Taught position of a vessel: the controller always goes where labware *should* be. */
  taught(id) {
    const [labId, name] = id.split(':');
    const lab = this.nominal(labId), g = name ? WELL_GRID[lab.type][this.world.vessel(id).index] : { x: 0, z: 0 };
    const p = toWorld({ ...lab, yaw: 0 }, g.x, g.z);
    const real = this.world.vessel(id);
    const d = this.world.pos(real);
    return { x: p.x, z: p.z, floor: d.floor, top: d.top };
  }
  nominal(labId) {
    this._nom ||= new World();
    return this._nom.lab(labId);
  }
  beliefTipLen() { return this.belief.tip ? TIPS[this.belief.tip].len : 0; }
  *raise(ignore) {
    const y = this.lowTravel && this.belief.tipVol > 0 ? this.lowTravel : this.travelTipY; // script fault: Z-travel taught too low
    yield* this.move({ h: y + this.beliefTipLen() }, { ignore });
  }
  *goto(x, z, tipFault) { yield* this.raise(); yield* this.move({ x, z }, { tipFault }); }

  *run() {
    const steps = this.protocol.steps;
    for (let i = 0; i < steps.length; i++) {
      this.current = i;
      const s = steps[i];
      this.emit('step', s.label || s.op, { controller: true });
      yield* this[`do_${s.op}`](s);
      if (this.status === 'halted') return;
    }
    yield* this.raise(); yield* this.move({ ...ROBOT.park });
    for (let i = 0; i < 40; i++) yield;
  }
  *do_tip({ rack }) {
    const lab = this.nominal(rack), real = this.world.lab(rack), i = this.belief.next[rack]++;
    if (i >= 96) { this.halt(`${rack} is empty`); return; }
    const g = WELL_GRID.tipbox[i], p = { x: lab.x + g.x, z: lab.z + g.z }, T = TIPS[lab.tip];
    yield* this.goto(p.x, p.z);
    const rp = toWorld(real, g.x, g.z), aligned = real.present && Math.hypot(rp.x - p.x, rp.z - p.z) < 2.5;
    const topY = lab.y + BOX_TYPES.tipbox.h;
    yield* this.move({ h: topY }, { ignore: aligned ? rack : undefined });
    if (this.status === 'halted') return;
    if (aligned && real.tips[i] && !this.tip) { real.tips[i] = false; this.tip = { tip: lab.tip, mix: emptyMix(), air: 0 }; }
    else if (!this.tip) this.emit('pickup_failed', 'No tip was engaged', { truth: true });
    this.belief.tip = lab.tip; this.belief.tipVol = 0; this.belief.tipMix = emptyMix();
    this.ok(`Get tip ${lab.tip} uL from ${rack} ${wellName(i, 8)}`);
    yield* this.raise(rack);
    if (this.status !== 'halted') yield* this.checkTip('after pick-up');
  }
  *checkTip(when) { this.emit('tipcheck', `Tip presence check ${when}`, { controller: true, expected: !!this.belief.tip }); yield; }
  *do_aspirate({ vessel, vol, quiet, depth = 3 }) {
    const p = this.taught(vessel), V = VESSELS[this.world.vessel(vessel).type];
    const m = this.beliefMix(vessel);
    yield* this.goto(p.x, p.z);
    const lvl = (v) => V.profile.heightFor(Math.max(0, v));
    const y = (v) => p.floor + Math.max(0.8, lvl(v) - depth);
    const v0 = volumeOf(m), y0 = y(v0), y1 = y(v0 - vol), L = this.beliefTipLen();
    if (!(yield* this.move({ h: y0 + L })) && this.status === 'halted') return;
    const target = this.vesselUnderTool(); let got = 0; const N = vol / FLOW;
    const hStart = this.pose.h; this.pumping = true; // the ledger is only updated when the stroke ends
    for (let t = 0, done = 0; done < vol; t += this.dt) {
      const dv = Math.min(vol - done, (vol / N) * this.dt); done += dv;
      // Liquid tracking follows the ledger, not the real surface.
      const h = hStart + (y1 - y0) * (done / vol);
      if (!this.contact({ ...this.pose, h })) this.pose.h = h;
      if (this.tip && target) {
        const w = target, depthTool = this.toolY - this.world.pos(w).floor;
        const avail = Math.max(0, volumeOf(w.mix) - VESSELS[w.type].profile.volumeAt(depthTool));
        const room = Math.max(0, TIPS[this.tip.tip].cap * 1.05 - volumeOf(this.tip.mix));
        const take = Math.min(dv, avail, room);
        if (take > 0) { addTo(this.tip.mix, takeFrom(w.mix, take)); got += take; }
        this.tip.air += dv - take;
      }
      yield;
    }
    this.pumping = false; this.belief.tipVol += vol; addTo(this.belief.tipMix, takeFrom(m, vol));
    if (vol - got > Math.max(2, vol * 0.03)) this.emit('short_aspirate', `Aspirated ${Math.round(got)} of ${vol} uL from ${vessel}, the rest was air`, { truth: true, vessel, got, vol });
    if (!quiet) this.ok(`Aspirate ${vol} uL from ${vessel}`);
    if (quiet) return;
    yield* this.raise();
    if (this.status !== 'halted') yield* this.checkTip('after aspiration');
  }
  /** The vessel whose opening the tool is really inside, if any. */
  vesselUnderTool() {
    const { x, z } = this.pose, y = this.toolY;
    for (const w of this.world.vessels.values()) {
      if (!w.present || !w.lab.present || w.capped) continue;
      const p = this.world.pos(w); if (Math.abs(p.x - x) > 50 || Math.abs(p.z - z) > 50 || y > p.top + 1.5) continue;
      const V = VESSELS[w.type];
      if (V.kind === 'round' ? Math.hypot(p.x - x, p.z - z) < V.outerR - V.wall : Math.abs(p.x - x) < V.innerW / 2 && Math.abs(p.z - z) < V.innerL / 2) return w;
    }
    return null;
  }
  pour(mix) {
    const w = this.vesselUnderTool();
    if (!w) {
      const n = this.world.spills.length; this.world.addSpill(this.pose.x, this.pose.z, mix);
      if (this.world.spills.length > n) this.emit('spill', 'Liquid dispensed outside any vessel', { truth: true });
      return;
    }
    const cap = VESSELS[w.type].profile.capacity, room = cap - volumeOf(w.mix);
    if (volumeOf(mix) > room + 1e-9) {
      const over = takeFrom(mix, volumeOf(mix) - room);
      const p = this.world.pos(w); this.world.addSpill(p.x + (VESSELS[w.type].outerR || VESSELS[w.type].w / 2) + 3, p.z, over);
      if (!w.overflowed) { w.overflowed = true; this.emit('overflow', `${w.id} overflowed`, { truth: true, vessel: w.id }); }
    }
    addTo(w.mix, mix);
  }
  *do_dispense({ vessel, vol, quiet, inPlace }) {
    const p = this.taught(vessel), V = VESSELS[this.world.vessel(vessel).type];
    const m = this.beliefMix(vessel), L = this.beliefTipLen();
    if (!inPlace) {
      this.transfers++;
      const f = this.faults.find((x) => x.type === 'tip_loss' && !x.done && (x.transfer || 1) === this.transfers);
      if (f) f.progress ??= 0.5;
      yield* this.goto(p.x, p.z, f);
      if (this.status !== 'halted') yield* this.checkTip('before dispensing');
      const lvl = V.profile.heightFor(volumeOf(m) + vol);
      if (!(yield* this.move({ h: Math.min(p.floor + lvl + 4, p.top - 1.5) + L })) && this.status === 'halted') return;
    }
    const total = this.belief.tipVol, N = vol / FLOW;
    let done = 0; this.pumping = true;
    while (done < vol - 1e-9) {
      const dv = Math.min(vol - done, (vol / N) * this.dt), left = total - done; done += dv;
      if (this.tip && volumeOf(this.tip.mix) > 0) {
        const share = left > 0 ? Math.min(1, dv / left) : 1;
        this.pour(takeFrom(this.tip.mix, volumeOf(this.tip.mix) * share));
      }
      yield;
    }
    this.pumping = false; this.belief.tipVol = Math.max(0, total - vol); addTo(m, takeFrom(this.belief.tipMix, vol));
    if (this.tip && this.belief.tipVol < 1e-6) this.tip.air = 0;
    if (quiet) return;
    this.ok(`Dispense ${vol} uL into ${vessel}`);
    yield* this.raise();
  }
  *do_transfer({ from, to, vol, rack, mix }) {
    const cap = TIPS[this.nominal(rack).tip].cap, n = Math.ceil(vol / cap);
    yield* this.do_tip({ rack }); if (this.status === 'halted') return;
    for (let i = 0; i < n; i++) {
      yield* this.do_aspirate({ vessel: from, vol: vol / n }); if (this.status === 'halted') return;
      yield* this.do_dispense({ vessel: to, vol: vol / n }); if (this.status === 'halted') return;
    }
    if (mix) yield* this.do_mix({ vessel: to, ...mix });
    if (this.status !== 'halted') yield* this.do_drop();
  }
  *do_mix({ vessel, vol, cycles = 3 }) {
    for (let i = 0; i < cycles; i++) {
      yield* this.do_aspirate({ vessel, vol, quiet: true, depth: 6 }); if (this.status === 'halted') return;
      yield* this.do_dispense({ vessel, vol, quiet: true, inPlace: true });
    }
    this.ok(`Mix ${cycles} x ${vol} uL in ${vessel}`);
    yield* this.raise();
  }
  *do_drop() {
    const L = this.beliefTipLen();
    yield* this.goto(CHUTE.drop.x, CHUTE.drop.z);
    yield* this.move({ h: CHUTE.yTop + L - 24 }); if (this.status === 'halted') return;
    if (this.tip) {
      const T = TIPS[this.tip.tip];
      const tip = { id: `tip_${++this.tipSerial}`, tip: this.tip.tip, mix: this.tip.mix, quat: { x: 0, y: 0, z: 0, w: 1 }, pos: { x: this.pose.x, y: this.toolY + (T.len + T.seat) / 2, z: this.pose.z }, resting: false };
      this.tip = null;
      if (this.physics) { this.world.loose.push(tip); this.physics.add(tip, { kick: [0, -150, 0] }); } else this.toBin(tip);
    }
    this.belief.tip = null; this.belief.tipVol = 0;
    this.ok('Eject tip into waste chute');
    for (let t = 0; t < 0.45; t += this.dt) yield;
    yield* this.raise();
  }
  *do_wait({ seconds, show = 6 }) {
    yield* this.raise(); yield* this.move({ ...ROBOT.park });
    // The ledger allows for still-air evaporation, because the written spec does.
    const h = seconds / 3600;
    for (let i = 0; i < 40; i++) for (const [id, m] of this.belief.mixes) if (volumeOf(m) > 0 && !(this.protocol.capped || []).includes(id)) { const V = VESSELS[this.world.vessel(id).type]; evaporate(m, V.profile.areaAt(V.profile.heightFor(volumeOf(m))), h / 40, 1); }
    this.warp = seconds / show;
    for (let t = 0; t < show - 1e-9; t += this.dt) yield;
    this.warp = 1;
    this.ok(`Wait ${seconds >= 3600 ? +(seconds / 3600).toFixed(1) + ' h' : Math.round(seconds / 60) + ' min'}`);
  }
  *do_checkpoint(s) {
    yield* this.raise(); yield* this.move({ ...ROBOT.park });
    const checks = s.checks.map((c) => {
      const exp = cloneMix(this.beliefMix(c.vessel)), V = volumeOf(exp);
      return { ...c, expected: exp, expectedVol: V, min: c.min ?? V * (1 - (c.tol ?? 0.1)), max: c.max ?? V * (1 + (c.tol ?? 0.1)) };
    });
    this.emit('checkpoint', s.label, { controller: true, id: s.id, checks, deck: s.deck !== false });
    yield;
  }
  *do_park() { yield* this.raise(); yield* this.move({ ...ROBOT.park }); }
}
