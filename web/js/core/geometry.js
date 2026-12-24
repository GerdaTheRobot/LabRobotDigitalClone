// One geometric description of every object, shared by the renderer (foreign objects) and by the automatic
// labeller. Labels are computed from these primitives and the camera matrix. No pixel is ever inspected.
//   box  {c:[x,y,z], h:[hx,hy,hz], yaw}      cone {a:[..], b:[..], ra, rb} (any axis)      ball {c, r:[..], yaw}
import { DECK, CHUTE, STATICS, BOX_TYPES, FALCON_RACK, ROBOT, SINGLE, tipAxis } from './layout.js';
import { VESSELS, TIPS } from './vessels.js';
import { volumeOf, absorbance } from './liquids.js';

export const CLASSES = ['tip_rack', 'trough', 'tube_rack', 'plate', 'conical_tube', 'tube_cap', 'vial', 'liquid', 'waste_chute', 'channel', 'tip', 'loose_tip', 'spill', 'foreign_object'];

const box = (x0, y0, z0, x1, y1, z1) => ({ t: 'box', c: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], h: [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], yaw: 0 });
const cbox = (x, z, w, l, y0, y1, yaw = 0) => ({ t: 'box', c: [x, (y0 + y1) / 2, z], h: [w / 2, (y1 - y0) / 2, l / 2], yaw });
const cyl = (x, z, y0, y1, r0, r1 = r0) => ({ t: 'cone', a: [x, y0, z], b: [x, y1, z], ra: r0, rb: r1 });
const cone = (a, b, ra, rb = ra) => ({ t: 'cone', a, b, ra, rb });
const ball = (c, r) => ({ t: 'ball', c, r, yaw: 0 });

/** Shapes in local coordinates: y = 0 is the surface the object lies on. `m` is a material slot. */
export const FOREIGN_SHAPES = {
  pen: [{ ...cone([-70, 5, 0], [48, 5, 0], 5), m: 0 }, { ...cone([48, 5, 0], [66, 5, 0], 5, 1.4), m: 1 }, { ...cone([66, 5, 0], [70, 5, 0], 1.2, 0.5), m: 1 }, { ...box(-68, 9, -1.5, -30, 11.5, 1.5), m: 1 }],
  marker: [{ ...cone([-60, 8, 0], [18, 8, 0], 8), m: 0 }, { ...cone([18, 8, 0], [60, 8, 0], 8.6, 8), m: 1 }],
  screwdriver: [{ ...cone([-82, 12, 0], [0, 12, 0], 12, 9.5), m: 0 }, { ...cone([0, 12, 0], [74, 12, 0], 3), m: 2 }, { ...cbox(78, 0, 9, 6, 11, 13), m: 2 }],
  tape: [{ ...cone([0, 0, 0], [0, 22, 0], 29), m: 0, hole: 19 }],
  glove: [{ ...ball([-18, 7, 0], [36, 8, 28]), m: 0 }, { ...cone([8, 6, -20], [44, 5, -27], 7.5, 6), m: 0 }, { ...cone([10, 6, -8], [53, 5, -9], 7.5, 6), m: 0 }, { ...cone([10, 6, 5], [51, 5, 9], 7.5, 6), m: 0 }, { ...cone([6, 6, 16], [42, 5, 25], 7, 5.5), m: 0 }, { ...cone([-24, 6, 20], [2, 5, 34], 8, 6), m: 0 }],
  eraser: [{ ...cbox(-8, 0, 30, 22, 0, 14), m: 0 }, { ...cbox(15, 0, 16, 21, 0.5, 13.5), m: 1 }],
  paper: [{ ...ball([0, 17, 0], [22, 17, 21]), m: 0, rough: true }],
  nut: [{ ...cone([0, 0, 0], [0, 10, 0], 11), m: 2, hole: 5.5, seg: 6 }],
  phone: [{ ...cbox(0, 0, 146, 71, 0, 9), m: 0 }, { ...cbox(0, 0, 138, 65, 9, 9.3), m: 3 }],
  scissors: [{ ...cone([-10, 4, 4], [74, 4, -9], 5, 1.2), m: 2 }, { ...cone([-10, 4, -4], [74, 4, 9], 5, 1.2), m: 2 }, { ...cone([-42, 0, -17], [-42, 8, -17], 21, 21), m: 0, hole: 14 }, { ...cone([-42, 0, 17], [-42, 8, 17], 21, 21), m: 0, hole: 14 }],
};
export function placePrim(p, o) { // local -> world for a yawed object
  const c = Math.cos(o.yaw), s = Math.sin(o.yaw), f = (v) => [o.x + c * v[0] + s * v[2], o.y + v[1], o.z - s * v[0] + c * v[2]];
  if (p.t === 'cone') return { ...p, a: f(p.a), b: f(p.b) };
  return { ...p, c: f(p.c), yaw: (p.yaw || 0) + o.yaw };
}

export const liquidOpacity = (mix, pathCm) => { const A = absorbance(mix), T = A.reduce((s, a) => s + 10 ** (-a * pathCm), 0) / 3; return 0.32 + 0.62 * Math.min(1, (1 - T) * 1.9); };

/** Every labelled object of the scene as {id, cls, prims}, plus opaque occluders tagged with their owner. */
export function sceneObjects(sim) {
  const W = sim.world, objs = [], occ = [];
  const add = (id, cls, prims, opaque = true, extra = {}) => { objs.push({ id, cls, prims, ...extra }); if (opaque) for (const p of prims) occ.push({ p, id }); };
  occ.push({ p: box(DECK.x0, -DECK.t, DECK.z0, DECK.x1, 0, DECK.z1), id: 'deck' });
  for (const b of STATICS) occ.push({ p: cbox(b.x, b.z, b.w, b.l, b.y0, b.y1), id: b.id });
  { const f = FALCON_RACK, t = 2.5; // open tray: four walls and a floor
    occ.push({ p: cbox(f.x, f.z, f.w, f.l, f.y0, f.y0 + 3), id: 'falcon_rack' });
    for (const s of [-1, 1]) occ.push({ p: cbox(f.x + (s * (f.w - t)) / 2, f.z, t, f.l, f.y0, f.y1), id: 'falcon_rack' }, { p: cbox(f.x, f.z + (s * (f.l - t)) / 2, f.w, t, f.y0, f.y1), id: 'falcon_rack' }); }
  const C = CHUTE;
  add('waste_chute', 'waste_chute', [box(C.x0, -18, C.z0, C.x1, C.yShoulder, C.z1), box(C.x0 + 30, C.yShoulder, C.z0, C.x1 - 30, C.yTop, C.z1)]);
  for (const lab of W.labware) {
    if (!lab.present) continue;
    const { x, z, y, yaw } = lab;
    if (BOX_TYPES[lab.type]) {
      const b = BOX_TYPES[lab.type], prims = [cbox(x, z, b.w, b.l, y, y + b.h, yaw)];
      if (lab.type === 'tipbox') { // include the collars that stand proud of the box
        const rows = lab.tips.map((t, i) => (t ? i : -1)).filter((i) => i >= 0);
        if (rows.length) { const c0 = Math.floor(rows[0] / 8), c1 = Math.floor(rows.at(-1) / 8), x0 = (c0 - 5.5) * 9 - 4.4, x1 = (c1 - 5.5) * 9 + 4.4, mx = (x0 + x1) / 2, h = TIPS[lab.tip].seat; prims.push(cbox(x + Math.cos(yaw) * mx, z - Math.sin(yaw) * mx, x1 - x0, 71.8, y + b.h, y + b.h + h, yaw)); }
      }
      add(lab.id, { tipbox: 'tip_rack', plate: 'plate', tuberack: 'tube_rack' }[lab.type], prims, lab.type !== 'plate');
      continue;
    }
    const V = VESSELS[lab.type], w = lab.wells[0];
    if (lab.type === 'trough') add(lab.id, 'trough', [cbox(x, z, V.w, V.l, y, y + V.height, yaw)], false);
    else if (lab.type === 'vial') add(lab.id, 'vial', [cyl(x, z, y, y + V.height, V.outerR)], false);
    else {
      add(lab.id, 'conical_tube', [cyl(x, z, y, y + 17, 4.3, V.outerR), cyl(x, z, y + 17, y + V.height, V.outerR)], false);
      if (w.capped) add(lab.id + '_cap', 'tube_cap', [cyl(x, z, y + V.height + 2 - V.cap.h, y + V.height + 2, V.cap.r)]);
    }
    const lvl = W.level(w), vol = volumeOf(w.mix);
    if (lvl > 1.5) {
      const y0 = y + V.bottom, dark = liquidOpacity(w.mix, V.pathCm) > 0.75;
      const prims = V.kind === 'box' ? [cbox(x, z, V.innerW, V.innerL, y0, y0 + lvl, yaw)]
        : lab.type === 'falcon' ? [cyl(x, z, y0, y0 + Math.min(lvl, 15), 3, V.profile.radiusAt(Math.min(lvl, 15))), ...(lvl > 15 ? [cyl(x, z, y0 + 15, y0 + lvl, 13.5)] : [])] : [cyl(x, z, y0, y0 + lvl, V.outerR - V.wall)];
      add(lab.id + '_liquid', 'liquid', prims, dark, { vol, host: lab.id });
    }
  }
  const P = sim.pose;
  add('channel', 'channel', [cyl(P.x, P.z, P.h, ROBOT.carriageBottom, ROBOT.rodR, ROBOT.rodR + 0.8)]);
  if (sim.tip) { const T = TIPS[sim.tip.tip]; add('tip_mounted', 'tip', [cyl(P.x, P.z, P.h - T.len, P.h, T.endR, T.topR), cyl(P.x, P.z, P.h, P.h + T.seat, T.collarR)]); }
  for (const t of W.loose) {
    const T = TIPS[t.tip], H = (T.len + T.seat) / 2, u = tipAxis(t), at = (k) => [t.pos.x + u.x * k, t.pos.y + u.y * k, t.pos.z + u.z * k];
    add(t.id, 'loose_tip', [cone(at(-H), at(T.len - H), T.endR, T.topR), cone(at(T.len - H), at(H), T.collarR)]);
  }
  for (const s of W.spills) add(s.id, 'spill', [cyl(s.x, s.z, s.y, s.y + 0.6, s.r)], false);
  for (const o of W.foreign) add(o.id, 'foreign_object', FOREIGN_SHAPES[o.kind].map((p) => placePrim(p, o)), true, { kind: o.kind });
  const A = armBoxes(P); for (const p of A) occ.push({ p, id: 'arm' });
  return { objs, occ };
}
export const armBoxes = (P) => [box(P.x - 34, 392, -90, P.x + 34, 462, 470), cbox(P.x, P.z, ROBOT.carriageHalf * 2, 60, ROBOT.carriageBottom, 392), box(-90, 385, -150, 620, 470, -92)];

// --- camera ----------------------------------------------------------------------------------------------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const n = Math.hypot(...a); return a.map((v) => v / n); };
/** Pinhole camera. fov is vertical, in degrees. Same convention as three.js PerspectiveCamera. */
export function makeCamera({ pos, target, up = [0, 1, 0], fov, w, h, roll = 0 }) {
  const zc = unit(sub(pos, target)); let xc = unit(cross(up, zc)), yc = cross(zc, xc);
  if (roll) { const c = Math.cos(roll), s = Math.sin(roll), x = xc, y = yc; xc = x.map((v, i) => c * v + s * y[i]); yc = y.map((v, i) => c * v - s * x[i]); }
  const f = h / 2 / Math.tan((fov * Math.PI) / 360);
  return { pos, target, fov, w, h, axes: [xc, yc, zc], f,
    project(p) { const d = sub(p, pos), z = -dot(d, zc); if (z < 1) return null; return [w / 2 + (f * dot(d, xc)) / z, h / 2 - (f * dot(d, yc)) / z, z]; } };
}
// --- sampling and visibility -------------------------------------------------------------------------------
export function samplePrim(p) {
  const out = [], n = 10; // boxes: 11 x 11 points per face; cones: a ring about every 4 mm
  if (p.t === 'box') {
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), at = (a, b, d) => { const x = a * p.h[0], z = d * p.h[2]; out.push([p.c[0] + c * x + s * z, p.c[1] + b * p.h[1], p.c[2] - s * x + c * z]); };
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { const u = (2 * i) / n - 1, v = (2 * j) / n - 1; at(u, v, 1); at(u, v, -1); at(u, 1, v); at(u, -1, v); at(1, u, v); at(-1, u, v); }
  } else if (p.t === 'cone') {
    const ax = unit(sub(p.b, p.a)), e = Math.abs(ax[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], u = unit(cross(ax, e)), v = cross(ax, u);
    const rings = Math.max(3, Math.min(45, Math.round(Math.hypot(...sub(p.b, p.a)) / 4)));
    for (let i = 0; i <= rings; i++) { const t = i / rings, r = p.ra + (p.rb - p.ra) * t; for (let k = 0; k < 16; k++) { const g = (k / 16) * 2 * Math.PI, cg = Math.cos(g) * r, sg = Math.sin(g) * r; out.push([0, 1, 2].map((m) => p.a[m] + (p.b[m] - p.a[m]) * t + u[m] * cg + v[m] * sg)); } }
  } else for (let i = 0; i <= 8; i++) for (let k = 0; k < 18; k++) { const th = (i / 8) * Math.PI, g = (k / 18) * 2 * Math.PI, c = Math.cos(p.yaw), s = Math.sin(p.yaw), x = Math.sin(th) * Math.cos(g) * p.r[0], z = Math.sin(th) * Math.sin(g) * p.r[2]; out.push([p.c[0] + c * x + s * z, p.c[1] + Math.cos(th) * p.r[1], p.c[2] - s * x + c * z]); }
  return out;
}
/** Does the segment from o to p (length L, unit direction d) enter the primitive before reaching p? */
export function blocks(prim, o, d, L) {
  const eps = 0.6;
  if (prim.t === 'box') {
    const c = Math.cos(prim.yaw), s = Math.sin(prim.yaw), q = sub(o, prim.c);
    const O = [c * q[0] - s * q[2], q[1], s * q[0] + c * q[2]], D = [c * d[0] - s * d[2], d[1], s * d[0] + c * d[2]];
    let t0 = 0, t1 = L - eps;
    for (let i = 0; i < 3; i++) { if (Math.abs(D[i]) < 1e-9) { if (Math.abs(O[i]) > prim.h[i]) return false; continue; } let a = (-prim.h[i] - O[i]) / D[i], b = (prim.h[i] - O[i]) / D[i]; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 >= t1 - 1e-6) return false; }
    return true;
  }
  if (prim.t === 'ball') { const q = sub(o, prim.c), r = Math.min(...prim.r) * 0.9 + 0.1 * Math.max(...prim.r), b = dot(q, d), k = b * b - dot(q, q) + r * r; if (k <= 0) return false; const t = -b - Math.sqrt(k); return t > 0 && t < L - eps; }
  // Cone or cylinder, any axis: closest approach of the segment to the axis, with the local radius.
  const u = sub(prim.b, prim.a), H = Math.hypot(...u), ax = u.map((v) => v / H), w0 = sub(o, prim.a), b = dot(d, ax), e = dot(ax, w0), den = 1 - b * b;
  const rm = Math.max(prim.ra, prim.rb), q = [0, 1, 2].map((i) => d[i] - b * ax[i]), m = [0, 1, 2].map((i) => w0[i] - e * ax[i]);
  const A = dot(q, q), B = dot(q, m), Cc = dot(m, m) - rm * rm;
  let t0 = 0, t1 = L - eps;
  if (den > 1e-9) { const k = B * B - A * Cc; if (k <= 0) return false; const s = Math.sqrt(k); t0 = Math.max(t0, (-B - s) / A); t1 = Math.min(t1, (-B + s) / A); } else if (Cc > 0) return false;
  if (Math.abs(b) > 1e-9) { let a0 = -e / b, a1 = (H - e) / b; if (a0 > a1) [a0, a1] = [a1, a0]; t0 = Math.max(t0, a0); t1 = Math.min(t1, a1); } else if (e < 0 || e > H) return false;
  return t1 - t0 > 1e-6;
}
/**
 * Bounding boxes [x0, y0, x1, y1] in pixels for every object the camera can see, from geometry alone.
 * A sample counts as visible when it projects into the frame and no opaque primitive of another object is in
 * front of it. `visible` is the visible share of the in-frame outline samples.
 */
export function labelScene(sim, cam, { minVisible = 0.18, minSize = 5, only } = {}) {
  const { objs, occ } = sceneObjects(sim), out = [];
  for (const o of objs) {
    if (only && !only(o)) continue;
    const blockers = occ.filter((q) => q.id !== o.id && q.id !== o.host + '_liquid');
    let hx0 = 1e9, hy0 = 1e9, hx1 = -1e9, hy1 = -1e9, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, inside = 0, vis = 0, total = 0;
    for (const prim of o.prims) for (const p of samplePrim(prim)) {
      total++;
      const s = cam.project(p); if (!s) continue;
      hx0 = Math.min(hx0, s[0]); hx1 = Math.max(hx1, s[0]); hy0 = Math.min(hy0, s[1]); hy1 = Math.max(hy1, s[1]);
      if (s[0] < 0 || s[1] < 0 || s[0] > cam.w || s[1] > cam.h) continue;
      inside++;
      const v = sub(p, cam.pos), L = Math.hypot(...v), d = v.map((c) => c / L);
      if (blockers.some((q) => blocks(q.p, cam.pos, d, L))) continue;
      vis++; x0 = Math.min(x0, s[0]); x1 = Math.max(x1, s[0]); y0 = Math.min(y0, s[1]); y1 = Math.max(y1, s[1]);
    }
    if (!inside || hx1 < 0) continue;
    const visible = vis / inside, clip = (v, m) => Math.max(0, Math.min(m, v));
    if (visible < minVisible || inside / total < 0.2) continue;
    const b = visible > 0.93 ? [clip(hx0, cam.w), clip(hy0, cam.h), clip(hx1, cam.w), clip(hy1, cam.h)] : [x0, y0, x1, y1];
    if (Math.max(b[2] - b[0], b[3] - b[1]) < minSize || Math.min(b[2] - b[0], b[3] - b[1]) < 1.5) continue;
    out.push({ id: o.id, cls: o.cls, box: b, visible, full: [hx0, hy0, hx1, hy1], inFrame: inside / total });
  }
  return out;
}
/** Named fixed cameras of the monitoring rig. */
export const CAMERAS = {
  oblique:  { label: 'Oblique', pos: [660, 560, 860], target: [262, 25, 185], fov: 33 },
  overhead: { label: 'Overhead', pos: [262, 1010, 200], target: [262, 0, 199], up: [0, 0, -1], fov: 34 },
  side:     { label: 'Vial close-up', pos: [905, 118, 178], target: [537, 40, 178], fov: 33 },
  front:    { label: 'Front', pos: [235, 330, 1010], target: [250, 40, 200], fov: 36 },
};
export const cameraFor = (name, w, h) => makeCamera({ ...CAMERAS[name], w, h });
void SINGLE;
