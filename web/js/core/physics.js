// Rigid-body physics (Rapier) for anything the gripper has let go of: ejected tips and tips that fall off.
// Works in centimetres; the rest of the twin works in millimetres.
import { DECK, CHUTE, STATICS, BOX_TYPES, FALCON_RACK } from './layout.js';
import { VESSELS, TIPS } from './vessels.js';
let R = null;
export async function initPhysics(rapier) { await rapier.init({}); R = rapier; }
export const physicsReady = () => !!R;
const S = 0.1;

export class TipPhysics {
  constructor(world) {
    this.world = world;
    this.w = new R.World({ x: 0, y: -981, z: 0 });
    this.w.timestep = 1 / 240;
    this.bodies = new Map(); this.acc = 0;
    const box = (x0, y0, z0, x1, y1, z1, yaw = 0) => {
      const d = R.ColliderDesc.cuboid(((x1 - x0) / 2) * S, ((y1 - y0) / 2) * S, ((z1 - z0) / 2) * S)
        .setTranslation(((x0 + x1) / 2) * S, ((y0 + y1) / 2) * S, ((z0 + z1) / 2) * S)
        .setRotation({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) }).setRestitution(0.25).setFriction(0.55);
      this.w.createCollider(d);
    };
    const cb = (x, z, w, l, y0, y1, yaw) => box(x - w / 2, y0, z - l / 2, x + w / 2, y1, z + l / 2, yaw);
    box(DECK.x0, -DECK.t, DECK.z0, DECK.x1, 0, DECK.z1);
    box(-900, -260, -900, 1500, -250, 1400); // bench
    for (const b of STATICS) cb(b.x, b.z, b.w, b.l, b.y0, b.y1);
    cb(FALCON_RACK.x, FALCON_RACK.z, FALCON_RACK.w, FALCON_RACK.l, FALCON_RACK.y0, FALCON_RACK.y1);
    const c = CHUTE, s = c.slot;
    box(c.x0, c.yBottom, c.z0, s.x - s.w / 2, c.yTop, c.z1); box(s.x + s.w / 2, c.yBottom, c.z0, c.x1, c.yTop, c.z1);
    box(s.x - s.w / 2, c.yBottom, c.z0, s.x + s.w / 2, c.yTop, s.z0); box(s.x - s.w / 2, c.yBottom, s.z1, s.x + s.w / 2, c.yTop, c.z1);
    for (const lab of world.labware) {
      if (!lab.present) continue;
      if (BOX_TYPES[lab.type]) { const b = BOX_TYPES[lab.type]; cb(lab.x, lab.z, b.w, b.l, lab.y, lab.y + b.h + (lab.type === 'tipbox' ? 6 : 0), lab.yaw); }
      else if (lab.type === 'trough') { // four walls and a floor, so a tip can drop in
        const V = VESSELS.trough, y0 = lab.y, y1 = lab.y + V.height, t = V.wall;
        box(lab.x - V.w / 2, y0, lab.z - V.l / 2, lab.x + V.w / 2, y0 + V.bottom, lab.z + V.l / 2);
        box(lab.x - V.w / 2, y0, lab.z - V.l / 2, lab.x - V.w / 2 + t, y1, lab.z + V.l / 2); box(lab.x + V.w / 2 - t, y0, lab.z - V.l / 2, lab.x + V.w / 2, y1, lab.z + V.l / 2);
        box(lab.x - V.w / 2, y0, lab.z - V.l / 2, lab.x + V.w / 2, y1, lab.z - V.l / 2 + t); box(lab.x - V.w / 2, y0, lab.z + V.l / 2 - t, lab.x + V.w / 2, y1, lab.z + V.l / 2);
      } else {
        const V = VESSELS[lab.type], h = V.height + (lab.wells[0].capped ? 2 : 0);
        this.w.createCollider(R.ColliderDesc.cylinder((h / 2) * S, V.outerR * S).setTranslation(lab.x * S, (lab.y + h / 2) * S, lab.z * S).setRestitution(0.2).setFriction(0.4));
      }
    }
    for (const o of world.foreign) cb(o.x, o.z, o.size[0], o.size[2], o.y, o.y + o.size[1], o.yaw);
  }
  /** Release a tip whose lower end is at (x, y, z) mm. */
  add(tip, { kick = [0, 0, 0], spin = [0, 0, 0], quat } = {}) {
    const T = TIPS[tip.tip], half = (T.len + T.seat) / 2;
    const rb = R.RigidBodyDesc.dynamic().setTranslation(tip.pos.x * S, tip.pos.y * S, tip.pos.z * S)
      .setLinvel(kick[0] * S, kick[1] * S, kick[2] * S).setAngvel({ x: spin[0], y: spin[1], z: spin[2] }).setCcdEnabled(true).setAngularDamping(1.2).setLinearDamping(0.1);
    if (quat) rb.setRotation(quat);
    const b = this.w.createRigidBody(rb);
    // Two cylinders approximate the taper: wide collar half on top, slim half below.
    this.w.createCollider(R.ColliderDesc.cylinder((half / 2) * S, T.collarR * 0.95 * S).setTranslation(0, (half / 2) * S, 0).setDensity(0.5).setRestitution(0.3).setFriction(0.5), b);
    this.w.createCollider(R.ColliderDesc.cylinder((half / 2) * S, T.topR * 0.55 * S).setTranslation(0, (-half / 2) * S, 0).setDensity(0.5).setRestitution(0.3).setFriction(0.5), b);
    this.bodies.set(tip.id, { b, tip, t: 0, still: 0 });
  }
  get active() { return this.bodies.size > 0; }
  step(dt, onRest, onBin) {
    if (!this.bodies.size) return;
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= 1 / 240) { this.w.step(); this.acc -= 1 / 240; }
    for (const [id, e] of this.bodies) {
      const p = e.b.translation(), q = e.b.rotation(), v = e.b.linvel(), w = e.b.angvel();
      e.tip.pos = { x: p.x / S, y: p.y / S, z: p.z / S }; e.tip.quat = { x: q.x, y: q.y, z: q.z, w: q.w };
      e.t += dt;
      const slow = Math.hypot(v.x, v.y, v.z) < 1.2 && Math.hypot(w.x, w.y, w.z) < 0.6;
      e.still = slow ? e.still + dt : 0;
      const inChute = p.y / S < CHUTE.yTop - 70 && e.tip.pos.x > CHUTE.x0 && e.tip.pos.x < CHUTE.x1 && e.tip.pos.z > CHUTE.z0 && e.tip.pos.z < CHUTE.z1;
      if (inChute) { this.remove(id); onBin(e.tip); } else if (e.still > 0.25 || e.t > 6) { this.remove(id); e.tip.resting = true; onRest(e.tip); }
    }
  }
  remove(id) { const e = this.bodies.get(id); if (e) { this.w.removeRigidBody(e.b); this.bodies.delete(id); } }
  free() { this.w.free(); }
}
