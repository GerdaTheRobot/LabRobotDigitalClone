// Domain randomisation: random but physically valid worktable states, looks and cameras, all from one seed.
import { Sim } from '../core/sim.js';
import { makeRng } from '../core/rng.js';
import { ROBOT, BOX_TYPES, FOREIGN_KINDS, surfaceUnder } from '../core/layout.js';
import { VESSELS, TIPS } from '../core/vessels.js';
import { DYES, emptyMix, addTo, stockMix } from '../core/liquids.js';
import { CAMERAS, makeCamera } from '../core/geometry.js';
import { DEFAULT_LOOK } from './scene.js';

const hsl = (h, s, l) => { const f = (n) => { const k = (n + h * 12) % 12, a = s * Math.min(l, 1 - l); return Math.round(255 * (l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); }; return '#' + f(0) + f(8) + f(4); };
export const TRAIN_KINDS = Object.keys(FOREIGN_KINDS).filter((k) => k !== 'scissors');

export function randomMix(r, vol) {
  const m = emptyMix();
  if (r.chance(0.14)) { addTo(m, stockMix(r.pick(['water', 'ethanol']), vol)); return m; }
  const n = r.pick([1, 1, 1, 2, 2, 3]), names = r.shuffle(Object.keys(DYES)).slice(0, n), w = names.map(() => r.range(0.2, 1)), dil = r.chance(0.25) ? r.range(0, 0.6) : 0, t = w.reduce((a, b) => a + b, 0);
  names.forEach((d, i) => addTo(m, stockMix(d, (vol * (1 - dil) * w[i]) / t))); if (dil) addTo(m, stockMix('water', vol * dil));
  if (r.chance(0.2)) { const k = r.range(1, 1.5); for (const d in m.dyes) m.dyes[d] *= k; } // concentrated by evaporation
  return m;
}
export function randomState(r, { kinds = TRAIN_KINDS, faults = true } = {}) {
  const used = { Tips200: r.int(0, 90), Tips1000: r.int(0, 90), Tips50: r.int(0, 90) };
  const sim = new Sim({ id: 'random', title: 'Random scene', setup: [], steps: [], tipsUsed: used, tubes: [] }), W = sim.world;
  for (const lab of W.labware) {
    const wild = faults && r.chance(0.07), j = wild ? 14 : 1.2; lab.x += r.range(-j, j); lab.z += r.range(-j, j); if (lab.wells?.length !== 1 || lab.type === 'trough') lab.yaw = r.range(-1, 1) * (wild ? 0.2 : 0.012);
    if (faults && r.chance(0.05)) lab.present = false;
    if (lab.type === 'plate') { const n = r.pick([0, 0, 4, 12, 40]); for (let i = 0; i < n; i++) r.pick(lab.wells).mix = randomMix(r, r.range(40, 330)); }
    else if (lab.type === 'tuberack') { const n = r.pick([0, 1, 3, 10]); for (let i = 0; i < n; i++) { const w = r.pick(lab.wells); w.present = true; if (r.chance(0.7)) w.mix = randomMix(r, r.range(100, 1300)); } }
    else if (lab.type === 'trough') { if (r.chance(0.6)) lab.wells[0].mix = randomMix(r, r.range(6000, 95000)); }
    else if (lab.type === 'vial') { if (r.chance(0.85)) lab.wells[0].mix = randomMix(r, r.range(500, 12000)); }
    else if (lab.type === 'falcon') { if (r.chance(0.85)) lab.wells[0].mix = randomMix(r, r.range(4000, 52000)); lab.wells[0].capped = r.chance(0.5); }
  }
  for (let n = r.pick([0, 0, 0, 1, 1, 2]), i = 0; i < n; i++) placeForeign(r, W, r.pick(kinds));
  if (r.chance(0.35)) for (let i = 0; i < r.int(1, 2); i++) W.addSpill(r.range(100, 555), r.range(20, 350), randomMix(r, r.range(60, 1100)));
  if (sim.physics && r.chance(0.42)) { // let real tips fall and settle
    sim.physics.free(); sim.physics = new sim.physics.constructor(W);
    for (let i = 0; i < r.int(1, 2); i++) {
      const tip = { id: `tip_${i + 1}`, tip: r.pick([200, 1000, 1000]), mix: emptyMix(), pos: { x: r.range(20, 550), y: r.range(150, 230), z: r.range(30, 350) }, quat: { x: 0, y: 0, z: 0, w: 1 }, resting: false };
      const a = r.range(0, 1.4), g = r.range(0, 6.28); tip.quat = { x: Math.sin(a / 2) * Math.cos(g), y: 0, z: Math.sin(a / 2) * Math.sin(g), w: Math.cos(a / 2) };
      W.loose.push(tip); sim.physics.add(tip, { quat: tip.quat, kick: [r.range(-250, 250), 0, r.range(-250, 250)], spin: [r.range(-6, 6), r.range(-2, 2), r.range(-6, 6)] });
    }
    for (let i = 0; i < 150 && sim.physics.active; i++) sim.physicsStep(1 / 30);
    for (const t of W.loose) t.resting = true;
  }
  // Arm: free travel, or inside a vessel, never intersecting anything.
  if (r.chance(0.68)) { const t = r.pick([200, 1000, 1000, 50]); sim.tip = { tip: t, mix: r.chance(0.65) ? randomMix(r, r.range(0.15, 1) * t) : emptyMix(), air: 0 }; }
  const L = sim.tipLen, open = [...W.vessels.values()].filter((w) => w.present && w.lab.present && !w.capped);
  for (let k = 0; k < 40; k++) {
    const p = { x: r.range(...ROBOT.range.x), z: r.range(...ROBOT.range.z), h: ROBOT.travelTipY + L + r.range(-30, 25) };
    if (r.chance(0.35) && open.length) { const w = r.pick(open), q = W.pos(w); p.x = q.x; p.z = q.z; p.h = q.floor + r.range(2, 60) + L; }
    if (p.h > ROBOT.carriageBottom - 4) p.h = ROBOT.carriageBottom - 4;
    if (!sim.contact(p)) { sim.pose = p; break; }
  }
  if (r.chance(0.3)) sim.pose = { ...ROBOT.park, h: Math.min(ROBOT.carriageBottom - 4, ROBOT.travelTipY + L + 20) };
  sim.status = 'done'; return sim;
}
/** Put an object somewhere it can actually lie: a roughly level patch, clear of the vials. */
export function placeForeign(r, W, kind, region) {
  const [w, , l] = FOREIGN_KINDS[kind].size;
  for (let k = 0; k < 60; k++) {
    const x = r.range(...(region?.x || [110, 545])), z = r.range(...(region?.z || [20, 350])), yaw = r.range(-3.14, 3.14), c = Math.cos(yaw), s = Math.sin(yaw), hs = [];
    for (const u of [-0.45, 0, 0.45]) for (const v of [-0.4, 0, 0.4]) { const a = u * w, b = v * l; hs.push(surfaceUnder(W, x + c * a + s * b, z - s * a + c * b, 3).y); }
    const top = Math.max(...hs), level = hs.filter((h) => top - h < 3).length;
    if (top < 100 && level >= 5 && top > -5) { const o = W.addForeign(kind, x, z, yaw); o.y = Math.max(0, top); return o; }
  }
  return null;
}
export function randomLook(r) {
  const grey = (lo, hi, s = 0.06) => hsl(r.next(), r.range(0, s), r.range(lo, hi)), hue = (h, dh, s, l) => hsl((h + r.range(-dh, dh) + 1) % 1, r.range(...s), r.range(...l));
  const temp = r.range(-1, 1);
  return { ...DEFAULT_LOOK,
    bench: r.chance(0.3) ? hsl(r.next(), r.range(0.1, 0.6), r.range(0.2, 0.7)) : grey(0.15, 0.85), background: r.chance(0.2) ? hsl(r.next(), r.range(0.1, 0.5), r.range(0.2, 0.8)) : grey(0.25, 0.9),
    deck: grey(0.6, 0.88), white: grey(0.66, 0.9), dark: grey(0.1, 0.32), metal: grey(0.55, 0.85), rail: grey(0.55, 0.85), arm: grey(0.25, 0.8, 0.12), rack: r.chance(0.35) ? grey(0.12, 0.35) : grey(0.7, 0.9), plate: grey(0.6, 0.9),
    yellow: hue(0.155, 0.03, [0.6, 0.85], [0.45, 0.65]), blue: hue(0.575, 0.04, [0.5, 0.85], [0.35, 0.6]), green: hue(0.4, 0.06, [0.4, 0.7], [0.32, 0.55]), cap: hue(0.565, 0.05, [0.5, 0.85], [0.35, 0.62]),
    tipCollar: grey(0.04, 0.2), tipBody: r.chance(0.7) ? grey(0.06, 0.3) : grey(0.5, 0.8),
    keyIntensity: r.range(0.9, 3.0), keyColor: temp > 0 ? hsl(0.1, temp * 0.7, 0.92) : hsl(0.6, -temp * 0.7, 0.93), keyPos: [r.range(-700, 1200), r.range(600, 1400), r.range(-300, 1200)], env: r.range(0.3, 1.0), exposure: r.range(0.75, 1.3),
    benchTexture: r.chance(0.55) ? r.int(1, 1e6) : 0, objectColors: [hsl(r.next(), r.range(0.1, 0.9), r.range(0.15, 0.75)), hsl(r.next(), r.range(0, 0.8), r.range(0.1, 0.9)), grey(0.45, 0.8), grey(0.04, 0.2)], spillSeed: r.int(1, 1e6) };
}
export function randomCamera(r, w, h, only) {
  const u = r.next(), name = only || (u < 0.32 ? 'side' : u < 0.56 ? 'oblique' : u < 0.72 ? 'overhead' : u < 0.84 ? 'front' : 'free');
  if (name === 'free') { const az = r.range(0, 6.28), el = r.range(0.3, 1.35), d = r.range(650, 1250), t = [r.range(180, 380), r.range(10, 50), r.range(130, 240)]; return { name, cam: makeCamera({ pos: [t[0] + d * Math.cos(el) * Math.sin(az), t[1] + d * Math.sin(el), t[2] + d * Math.cos(el) * Math.cos(az)], target: t, fov: r.range(28, 44), w, h, roll: r.normal(0, 0.03) }) }; }
  const c = CAMERAS[name], k = name === 'side' ? 0.6 : 1, j = (a, s) => a.map((v) => v + r.range(-s, s) * k);
  return { name, cam: makeCamera({ ...c, pos: j(c.pos, 45), target: j(c.target, 18), fov: c.fov + r.range(-2.5, 2.5) * k, roll: r.normal(0, 0.015), w, h }) };
}
export function randomScene(seed, { look = true, camera = true, w = 1280, h = 960, only, ...opt } = {}) {
  const r = makeRng(seed * 7919 + 13), sim = randomState(r, opt), L = randomLook(r), c = randomCamera(r, w, h, only);
  if (!camera) c.cam = makeCamera({ ...CAMERAS[c.name === 'free' ? 'oblique' : c.name], w, h });
  return { sim, look: look ? L : { ...DEFAULT_LOOK }, cam: c.cam, camName: c.name, rng: r };
}
let NOISE = null; // one long table of unit Gaussian noise; each image starts at a random offset
const noise = () => { if (!NOISE) { const r = makeRng(77); NOISE = Float32Array.from({ length: 1 << 20 }, () => r.normal()); } return NOISE; };
/** Sensor model on a 2D canvas: white balance, blur, noise. Compression is applied when saving. */
export function sensor(r, src, w, h, on = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high'; if (on && r.chance(0.45)) g.filter = `blur(${r.range(0.2, 1.1).toFixed(2)}px)`; g.drawImage(src, 0, 0, w, h); g.filter = 'none';
  if (!on) return c;
  const im = g.getImageData(0, 0, w, h), d = im.data, wb = [r.range(0.93, 1.07), 1, r.range(0.93, 1.07)], s = r.range(0, 9), gm = r.range(0.88, 1.14), lut = wb.map((q) => Float32Array.from({ length: 256 }, (_, i) => 255 * Math.pow(Math.min(1, (i / 255) * q), gm)));
  const N = noise(), M = N.length - 1, k = s * 0.7; let o = r.int(0, M);
  for (let i = 0, x = 0; i < d.length; i += 4) { if (++x === w) { x = 0; o += r.int(0, 4096); } const n = N[++o & M] * k; d[i] = lut[0][d[i]] + n; d[i + 1] = lut[1][d[i + 1]] + n; d[i + 2] = lut[2][d[i + 2]] + n; }
  g.putImageData(im, 0, 0); return c;
}
void BOX_TYPES; void VESSELS; void TIPS;
