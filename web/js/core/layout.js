// Worktable layout in millimetres. x = left to right, y = up (deck surface is 0), z = back to front.
// Positions follow the supplied Isaac Sim overhead render (tip boxes left, troughs, tube racks, plates).
import { VESSELS, TIPS, Profile } from './vessels.js';

export const DECK = { x0: -35, x1: 565, z0: 0, z1: 372, t: 18 };
export const ROBOT = {
  travelTipY: 162,       // height of the lowest tool point during lateral moves
  speedXZ: 420, accXZ: 1500, speedZ: 260, accZ: 1600,
  carriageBottom: 338, carriageHalf: 26,
  rodR: 2.6, rodLen: 340,
  range: { x: [-20, 552], z: [12, 455] },
  park: { x: 552, z: 20 },
};
export const CHUTE = {
  x0: -38, x1: 108, z0: 296, z1: 476, yBottom: -150, yShoulder: 72, yTop: 96,
  slot: { x: 32, z0: 312, z1: 460, w: 27 }, drop: { x: 32, z: 385 },
};

export const BOX_TYPES = {
  tipbox: { w: 126, l: 84, h: 62 },
  plate: { w: 126, l: 84, h: 13.6 },
  tuberack: { w: 126, l: 84, h: 40 },
};
const col = (n, pitch) => (i) => (i - (n - 1) / 2) * pitch;

function grid(nx, nz, px, pz) {
  const out = [];
  const fx = col(nx, px), fz = col(nz, pz);
  // Index runs down each column first (A1, B1, ... ) as on Tecan worktables.
  for (let c = 0; c < nx; c++) for (let r = 0; r < nz; r++) out.push({ x: fx(c), z: fz(r), row: r, col: c });
  return out;
}
export const wellName = (i, rows) => String.fromCharCode(65 + (i % rows)) + (Math.floor(i / rows) + 1);

/** Static carriers and equipment: they never move, collide with everything, and occlude the view. */
export const STATICS = [
  { id: 'tip_carrier', color: 'metal', x: 41, z: 148, w: 146, l: 280, y0: 0, y1: 45 },
  { id: 'trough_carrier', color: 'white', x: 157, z: 162, w: 80, l: 308, y0: 0, y1: 8 },
  { id: 'block_a', color: 'white', x: 138, z: 336, w: 32, l: 32, y0: 0, y1: 26 },
  { id: 'block_b', color: 'white', x: 176, z: 336, w: 32, l: 32, y0: 0, y1: 26 },
  { id: 'rack_carrier', color: 'white', x: 290, z: 162, w: 150, l: 308, y0: 0, y1: 8 },
  { id: 'heater_1', color: 'dark', x: 290, z: 156, w: 142, l: 96, y0: 8, y1: 60 },
  { id: 'heater_2', color: 'dark', x: 290, z: 256, w: 142, l: 96, y0: 8, y1: 60 },
  { id: 'plate_carrier', color: 'white', x: 440, z: 162, w: 140, l: 308, y0: 0, y1: 10 },
  { id: 'vial_stand', color: 'white', x: 537, z: 178, w: 34, l: 236, y0: 0, y1: 9 },
  { id: 'front_rail', color: 'rail', x: 265, z: 363, w: 600, l: 18, y0: 0, y1: 5 },
];

/** Labware that an operator places. `y` is the height of the seat it stands on. */
export function defaultLabware() {
  const L = [];
  const add = (id, type, x, y, z, extra = {}) => L.push({ id, type, x, y, z, yaw: 0, present: true, ...extra });
  add('Tips200', 'tipbox', 41, 45, 57, { tip: 200, color: 'yellow' });
  add('Tips1000', 'tipbox', 41, 45, 149, { tip: 1000, color: 'blue' });
  add('Tips50', 'tipbox', 41, 45, 241, { tip: 50, color: 'green' });
  add('Trough1', 'trough', 138, 8, 58);
  add('Trough2', 'trough', 176, 8, 58);
  add('Trough3', 'trough', 138, 8, 150);
  add('Trough4', 'trough', 176, 8, 150);
  add('Falcon1', 'falcon', 145, 8, 218);
  add('Falcon2', 'falcon', 145, 8, 255);
  add('Falcon3', 'falcon', 145, 8, 292);
  add('Rack1', 'tuberack', 290, 8, 57);
  add('Rack2', 'tuberack', 290, 60, 156);
  add('Rack3', 'tuberack', 290, 60, 256);
  add('Plate1', 'plate', 440, 10, 62);
  add('Plate2', 'plate', 440, 10, 156);
  add('Plate3', 'plate', 440, 10, 250);
  [78, 118, 158, 198, 238, 278].forEach((z, i) => add('Vial' + (i + 1), 'vial', 537, 9, z));
  return L;
}
export const FALCON_RACK = { x: 145, z: 255, w: 42, l: 116, y0: 8, y1: 40 };

export const WELL_GRID = { plate: grid(12, 8, 9, 9), tuberack: grid(6, 4, 19, 19), tipbox: grid(12, 8, 9, 9) };
export const SINGLE = new Set(['vial', 'falcon', 'trough']);
export const vesselTypeOf = (labType) => ({ plate: 'well', tuberack: 'eppi' }[labType] || labType);

/** Inner floor of a vessel relative to its labware's seat. */
export function wellFloor(labType) {
  if (labType === 'plate') return BOX_TYPES.plate.h - VESSELS.well.profile.depth;
  if (labType === 'tuberack') return 6;           // tube stands in the rack, rim 3 mm proud of the top
  return VESSELS[labType].bottom;
}
export const wellTop = (labType) => labType === 'plate' ? BOX_TYPES.plate.h
  : labType === 'tuberack' ? wellFloor('tuberack') - 1 + VESSELS.eppi.height : VESSELS[labType].height;

export function toWorld(lab, lx, lz) {
  const c = Math.cos(lab.yaw), s = Math.sin(lab.yaw);
  return { x: lab.x + c * lx + s * lz, z: lab.z - s * lx + c * lz };
}
export function toLocal(lab, x, z) {
  const dx = x - lab.x, dz = z - lab.z, c = Math.cos(lab.yaw), s = Math.sin(lab.yaw);
  return { x: c * dx - s * dz, z: s * dx + c * dz };
}
const discHitsBox = (lx, lz, r, w, l) => {
  const dx = Math.max(Math.abs(lx) - w / 2, 0), dz = Math.max(Math.abs(lz) - l / 2, 0);
  return dx * dx + dz * dz < r * r;
};
const cavityFloor = (profile, need) => { // lowest y at which a disc needing radius `need` fits
  if (need >= profile.radiusAt(profile.depth)) return null;
  if (need <= profile.radiusAt(0)) return 0;
  let lo = 0, hi = profile.depth;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (profile.radiusAt(m) < need) lo = m; else hi = m; }
  return hi;
};

/**
 * Collision model. The tool is always vertical, so "does it hit?" reduces to: what is the highest solid
 * surface under a disc of radius r at (x, z)? Cavities of vessels are open, so a tip inside a vial is
 * free until it reaches the wall or the floor. Returns {y, id, part}.
 */
export function surfaceUnder(world, x, z, r, ignore) {
  let best = { y: -1e3, id: null, part: '' };
  const hit = (y, id, part) => { if (y > best.y) best = { y, id, part }; };
  if (x + r > DECK.x0 && x - r < DECK.x1 && z + r > DECK.z0 && z - r < DECK.z1) hit(0, 'deck', 'surface');
  // Waste chute: solid housing with an open slot.
  if (discHitsBox(x - (CHUTE.x0 + CHUTE.x1) / 2, z - (CHUTE.z0 + CHUTE.z1) / 2, r, CHUTE.x1 - CHUTE.x0, CHUTE.z1 - CHUTE.z0)) {
    const s = CHUTE.slot;
    const inSlot = Math.abs(x - s.x) + r < s.w / 2 && z - r > s.z0 && z + r < s.z1;
    if (!inSlot) hit(CHUTE.yTop, 'waste_chute', 'housing');
  }
  for (const b of STATICS) if (discHitsBox(x - b.x, z - b.z, r, b.w, b.l)) hit(b.y1, b.id, 'body');
  { const b = FALCON_RACK; if (discHitsBox(x - b.x, z - b.z, r, b.w, b.l) && !insideFalcon(world, x, z, r)) hit(b.y1, 'falcon_rack', 'body'); }

  for (const lab of world.labware) {
    if (!lab.present || (ignore && ignore === lab.id)) continue;
    const p = toLocal(lab, x, z);
    if (Math.abs(p.x) > 90 || Math.abs(p.z) > 70) continue;
    if (lab.type === 'tipbox') {
      const b = BOX_TYPES.tipbox;
      if (discHitsBox(p.x, p.z, r, b.w, b.l)) hit(lab.y + b.h, lab.id, 'box');
      const T = TIPS[lab.tip];
      for (let i = 0; i < 96; i++) if (lab.tips[i]) { const g = WELL_GRID.tipbox[i]; if (Math.hypot(p.x - g.x, p.z - g.z) < r + T.collarR) hit(lab.y + b.h + T.seat, lab.id, 'tip ' + wellName(i, 8)); }
    } else if (lab.type === 'plate' || lab.type === 'tuberack') {
      const b = BOX_TYPES[lab.type];
      const near = lab.wells.find((w) => Math.hypot(p.x - w.lx, p.z - w.lz) < (lab.type === 'plate' ? 4.5 : 9.5));
      if (near && near.present) {
        const d = Math.hypot(p.x - near.lx, p.z - near.lz), V = VESSELS[near.type];
        const f = cavityFloor(V.profile, d + r);
        if (f !== null) { hit(lab.y + wellFloor(lab.type) + f, lab.id, near.name); continue; }
        if (d < V.outerR + r) hit(lab.y + wellTop(lab.type), lab.id, near.name + ' rim');
      }
      if (discHitsBox(p.x, p.z, r, b.w, b.l)) hit(lab.y + b.h, lab.id, 'top');
    } else if (lab.type === 'trough') {
      const V = VESSELS.trough;
      if (Math.abs(p.x) + r < V.innerW / 2 && Math.abs(p.z) + r < V.innerL / 2) hit(lab.y + V.bottom, lab.id, 'floor');
      else if (discHitsBox(p.x, p.z, r, V.w, V.l)) hit(lab.y + V.height, lab.id, 'wall');
    } else { // vial, falcon
      const V = VESSELS[lab.type], w = lab.wells[0], d = Math.hypot(p.x, p.z);
      if (w.capped && V.cap) { if (d < V.cap.r + r) hit(lab.y + V.height + 2, lab.id, 'cap'); continue; }
      if (d < V.outerR + r) {
        const f = cavityFloor(V.profile, d + r);
        if (f !== null) hit(lab.y + V.bottom + f, lab.id, 'floor'); else hit(lab.y + V.height, lab.id, 'wall');
      }
    }
  }
  for (const o of world.foreign) {
    const c = Math.cos(o.yaw), s = Math.sin(o.yaw), dx = x - o.x, dz = z - o.z;
    if (discHitsBox(c * dx - s * dz, s * dx + c * dz, r, o.size[0], o.size[2])) hit(o.y + o.size[1], o.id, o.kind);
  }
  for (const t of world.loose) if (t.resting) {
    const a = tipAxis(t), n = Math.hypot(a.x, a.z), half = (TIPS[t.tip].len + TIPS[t.tip].seat) / 2;
    const dx = x - t.pos.x, dz = z - t.pos.z, k = n > 1e-3 ? Math.max(-half * n, Math.min(half * n, (dx * a.x + dz * a.z) / n)) / n : 0;
    if (Math.hypot(dx - k * a.x, dz - k * a.z) < r + 3) hit(t.pos.y + k * a.y + 3.5, t.id, 'loose tip');
  }
  return best;
}
/** Unit vector along a loose tip, from its lower end towards its collar. */
export function tipAxis(t) {
  const q = t.quat || { x: 0, y: 0, z: 0, w: 1 };
  return { x: 2 * (q.x * q.y - q.w * q.z), y: 1 - 2 * (q.x * q.x + q.z * q.z), z: 2 * (q.y * q.z + q.w * q.x) };
}
function insideFalcon(world, x, z, r) {
  return world.labware.some((l) => l.type === 'falcon' && l.present && Math.hypot(x - l.x, z - l.z) + r < 13.5);
}
/** Highest resting surface at a point, used to place spills and foreign objects. */
export const BENCH_Y = -250;
export const restingHeight = (world, x, z, r = 1) => Math.max(BENCH_Y, surfaceUnder(world, x, z, r).y);

export const FOREIGN_KINDS = {
  pen:         { size: [140, 10, 10] },
  marker:      { size: [120, 16, 16] },
  screwdriver: { size: [165, 24, 24] },
  tape:        { size: [58, 22, 58] },
  glove:       { size: [110, 16, 70] },
  eraser:      { size: [46, 14, 22] },
  paper:       { size: [44, 34, 42] },
  nut:         { size: [22, 10, 22] },
  phone:       { size: [146, 9, 71] },
  scissors:    { size: [150, 9, 62] },  // held out of training: used to test unseen objects
};
export { Profile };
