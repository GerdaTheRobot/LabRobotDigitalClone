// Three.js view of a Sim. It only reads state, so any number of cameras can look at the same run.
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/RoundedBoxGeometry.js';
import { DECK, CHUTE, STATICS, BOX_TYPES, FALCON_RACK, ROBOT, WELL_GRID, BENCH_Y } from '../core/layout.js';
import { VESSELS, TIPS } from '../core/vessels.js';
import { volumeOf, absorbance, linearColor } from '../core/liquids.js';
import { FOREIGN_SHAPES, liquidOpacity } from '../core/geometry.js';
import { makeRng } from '../core/rng.js';

const V3 = THREE.Vector3;
export const DEFAULT_LOOK = {
  bench: '#83888d', background: '#a4a8ab', deck: '#cfd2d4', white: '#d6d8d9', dark: '#34353a', metal: '#c3c6c9', arm: '#5b6168', rail: '#c9cccf',
  yellow: '#e2d94a', blue: '#3b8fd6', green: '#35b56f', rack: '#d9dadb', plate: '#ccd2d6', cap: '#3b9fe0', tipCollar: '#17181a', tipBody: '#3a3c40',
  keyIntensity: 2.1, keyColor: '#fff6ea', keyPos: [420, 1100, 620], env: 0.62, exposure: 1.0, benchTexture: 0, objectColors: ['#2456a8', '#d8d8d8', '#b9bec4', '#111317'], spillSeed: 1,
};
const lathe = (pts, seg = 32) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(Math.max(r, 0.001), y)), seg);

function plateGeometry(type, holeR, seg) {
  const b = BOX_TYPES[type], w = b.w / 2, l = b.l / 2, c = 3;
  const s = new THREE.Shape();
  s.moveTo(-w + c, -l); s.lineTo(w - c, -l); s.quadraticCurveTo(w, -l, w, -l + c); s.lineTo(w, l - c); s.quadraticCurveTo(w, l, w - c, l); s.lineTo(-w + c, l); s.quadraticCurveTo(-w, l, -w, l - c); s.lineTo(-w, -l + c); s.quadraticCurveTo(-w, -l, -w + c, -l);
  for (const g of WELL_GRID[type]) { const h = new THREE.Path(); h.absarc(g.x, g.z, holeR, 0, Math.PI * 2, true); s.holes.push(h); }
  return { shape: s, b };
}
const cache = {};
function holedBox(type, holeR, depth, seg = 14) {
  const k = type + depth; if (cache[k]) return cache[k];
  const { shape, b } = plateGeometry(type, holeR, seg);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: Math.max(4, Math.round(seg / 2)) });
  g.rotateX(Math.PI / 2); g.translate(0, b.h, 0); // top face at y = h
  return (cache[k] = g);
}

export class TwinView {
  constructor(renderer, look = {}) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    if (!renderer.__env) { const p = new THREE.PMREMGenerator(renderer); renderer.__env = p.fromScene(new RoomEnvironment(), 0.03).texture; p.dispose(); }
    this.scene.environment = renderer.__env;
    this.root = new THREE.Group(); this.scene.add(this.root);
    this.key = new THREE.DirectionalLight(); this.key.castShadow = true; this.key.shadow.mapSize.set(2048, 2048);
    Object.assign(this.key.shadow.camera, { left: -480, right: 480, top: 480, bottom: -480, near: 100, far: 2600 }); this.key.shadow.bias = -0.0006; this.key.shadow.normalBias = 0.8; this.key.shadow.radius = 5;
    this.fill = new THREE.DirectionalLight('#dfe9ff', 0.5); this.fill.position.set(-600, 500, -300);
    this.scene.add(this.key, this.key.target, this.fill);
    this.key.target.position.set(260, 0, 180);
    this.setLook(look);
  }
  setLook(look) { this.look = { ...DEFAULT_LOOK, ...look }; this.sim = null; }
  mats() {
    const L = this.look, std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0, ...o });
    const M = {
      deck: std(L.deck, { roughness: 0.42, metalness: 0.15 }), white: std(L.white, { roughness: 0.5 }), dark: std(L.dark, { roughness: 0.6 }), metal: std(L.metal, { roughness: 0.35, metalness: 0.6 }), rail: std(L.rail, { roughness: 0.35, metalness: 0.5 }),
      arm: std(L.arm, { roughness: 0.45, metalness: 0.35 }), rack: std(L.rack), black: std('#1b1c1e', { roughness: 0.7 }), hole: std('#101113', { roughness: 0.9 }),
      yellow: std(L.yellow, { roughness: 0.45 }), blue: std(L.blue, { roughness: 0.45 }), green: std(L.green, { roughness: 0.45 }), cap: std(L.cap, { roughness: 0.4 }),
      collar: std(L.tipCollar, { roughness: 0.5 }), rod: std('#d3d6d9', { roughness: 0.22, metalness: 0.85 }),
      plate: new THREE.MeshPhysicalMaterial({ color: L.plate, roughness: 0.25, transparent: true, opacity: 0.72, clearcoat: 0.6 }),
      glass: new THREE.MeshPhysicalMaterial({ color: '#f4fbff', roughness: 0.04, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 2.2, clearcoat: 1 }),
      rim: new THREE.MeshPhysicalMaterial({ color: '#f2f8fb', roughness: 0.08, transparent: true, opacity: 0.55, envMapIntensity: 2 }),
      tipBody: new THREE.MeshPhysicalMaterial({ color: L.tipBody, roughness: 0.25, transparent: true, opacity: 0.42, depthWrite: false, side: THREE.DoubleSide }),
    };
    M.obj = L.objectColors.map((c, i) => std(c, i === 2 ? { metalness: 0.85, roughness: 0.3 } : { roughness: i === 3 ? 0.12 : 0.5 }));
    return M;
  }
  mesh(g, m, x = 0, y = 0, z = 0, parent = this.root, shadow = true) { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = shadow; o.receiveShadow = true; parent.add(o); return o; }
  box(m, x, z, w, l, y0, y1, parent) { const h = y1 - y0, r = Math.min(1.8, w / 5, h / 5, l / 5); return this.mesh(r > 0.7 ? new RoundedBoxGeometry(w, h, l, 2, r) : new THREE.BoxGeometry(w, h, l), m, x, (y0 + y1) / 2, z, parent); }

  /** Build all meshes for a simulation. Called again when another run is loaded. */
  attach(sim) {
    this.sim = sim; this.dispose();
    const L = this.look, M = (this.M = this.mats()), R = this.root;
    this.scene.background = new THREE.Color(L.background);
    this.scene.environmentIntensity = L.env; this.key.color.set(L.keyColor); this.key.intensity = L.keyIntensity; this.key.position.set(...L.keyPos);
    this.renderer.toneMapping = THREE.NeutralToneMapping; this.renderer.toneMappingExposure = L.exposure;
    // Bench, base frame, deck.
    const benchMat = new THREE.MeshStandardMaterial({ color: L.bench, roughness: 0.8 });
    if (L.benchTexture) benchMat.map = noiseTexture(L.benchTexture);
    const bench = this.mesh(new THREE.PlaneGeometry(3600, 3000), benchMat, 260, BENCH_Y, 300, R, false); bench.rotation.x = -Math.PI / 2;
    this.box(M.arm, 265, 176, 560, 330, BENCH_Y, -DECK.t);
    this.box(M.deck, 265, 186, 600, 372, -DECK.t, 0);
    for (const b of STATICS) this.box(M[b.color], b.x, b.z, b.w, b.l, b.y0, b.y1);
    { const n = 23, slots = new THREE.InstancedMesh(new THREE.BoxGeometry(13, 1, 9), M.black, n), pins = new THREE.InstancedMesh(new THREE.CylinderGeometry(2.4, 2.4, 9, 10), M.black, n), m = new THREE.Matrix4();
      for (let i = 0; i < n; i++) { m.makeTranslation(-10 + i * 25, 5.1, 363); slots.setMatrixAt(i, m); m.makeTranslation(-10 + i * 25, 4.5, 6); pins.setMatrixAt(i, m); } R.add(slots, pins); }
    this.buildChute(M); this.buildFalconRack(M);
    // Gantry: rear rail with end posts, moving arm, carriage, Z-rod.
    this.box(M.arm, 265, -121, 710, 58, 385, 470); for (const x of [-78, 608]) this.box(M.metal, x, -121, 26, 40, BENCH_Y, 385);
    this.arm = new THREE.Group(); R.add(this.arm); this.box(M.arm, 0, 190, 68, 560, 392, 462, this.arm); this.box(M.metal, 0, 200, 40, 520, 388, 392.5, this.arm); this.box(M.white, 0, 474, 62, 8, 398, 456, this.arm);
    this.car = new THREE.Group(); R.add(this.car); this.box(M.black, 0, 0, ROBOT.carriageHalf * 2, 60, ROBOT.carriageBottom, 392, this.car); this.box(M.metal, 0, 0, 20, 20, ROBOT.carriageBottom - 6, ROBOT.carriageBottom, this.car);
    this.rod = new THREE.Group(); R.add(this.rod);
    this.mesh(lathe([[0, 0], [1.5, 0], [ROBOT.rodR, 7], [ROBOT.rodR, 60], [ROBOT.rodR + 0.8, 64], [ROBOT.rodR + 0.8, ROBOT.rodLen], [0, ROBOT.rodLen]], 16), M.rod, 0, 0, 0, this.rod);
    this.tipMesh = {}; for (const [k, T] of Object.entries(TIPS)) { const g = this.makeTip(T, M); g.visible = false; g.position.y = -T.len; this.rod.add(g); this.tipMesh[k] = g; }
    this.tipLiquid = this.liquidMesh(); this.rod.add(this.tipLiquid);
    // Labware.
    this.labs = new Map(); for (const lab of sim.world.labware) this.buildLab(lab, M);
    this.foreign = new Map(); this.spills = new Map(); this.loose = new Map();
    this.sync();
  }
  buildChute(M) {
    const c = CHUTE, s = c.slot, sh = (a) => { const p = new THREE.Shape(); a.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y))); return p; };
    // Peaked housing drawn as two solid halves plus end pieces, leaving the slot really open.
    const L = s.x - s.w / 2, Rr = s.x + s.w / 2, prof = (x0, x1) => [[x0, c.yBottom], [x1, c.yBottom], ...(x1 === c.x1 ? [[x1, c.yShoulder], [c.x1 - 30, c.yTop], [x0, c.yTop]] : [[x1, c.yTop], [c.x0 + 30, c.yTop], [x0, c.yShoulder]])];
    const ext = (pts, z0, z1) => { const g = new THREE.ExtrudeGeometry(sh(pts), { depth: z1 - z0, bevelEnabled: false }); this.mesh(g, M.white, 0, 0, z0); };
    ext(prof(c.x0, L), c.z0, c.z1); ext(prof(Rr, c.x1), c.z0, c.z1);
    this.box(M.white, s.x, (c.z0 + s.z0) / 2, s.w, s.z0 - c.z0, c.yBottom, c.yTop); this.box(M.white, s.x, (s.z1 + c.z1) / 2, s.w, c.z1 - s.z1, c.yBottom, c.yTop);
    const inner = new THREE.MeshStandardMaterial({ color: '#17181a', roughness: 0.9, side: THREE.BackSide }); this.mesh(new THREE.BoxGeometry(s.w - 0.4, 200, s.z1 - s.z0 - 0.4), inner, s.x, c.yTop - 100.6, (s.z0 + s.z1) / 2, this.root, false);
  }
  buildFalconRack(M) {
    const f = FALCON_RACK, t = 2.5, m = M.white; this.box(m, f.x, f.z, f.w, f.l, f.y0, f.y0 + 3);
    for (const s of [-1, 1]) { this.box(m, f.x + (s * (f.w - t)) / 2, f.z, t, f.l, f.y0, f.y1); this.box(m, f.x, f.z + (s * (f.l - t)) / 2, f.w, t, f.y0, f.y1); }
  }
  makeTip(T, M) {
    const g = new THREE.Group(), body = this.mesh(lathe([[T.endR, 0], [T.topR, T.len]], 18), M.tipBody, 0, 0, 0, g); body.renderOrder = 6;
    this.mesh(new THREE.CylinderGeometry(T.collarR, T.collarR * 0.92, T.seat, 18), M.collar, 0, T.len + T.seat / 2, 0, g); return g;
  }
  liquidMesh() { const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshPhysicalMaterial({ roughness: 0.12, transparent: true, clearcoat: 0.5, side: THREE.DoubleSide })); m.renderOrder = 2; m.visible = false; m.userData.key = ''; return m; }
  buildLab(lab, M) {
    const g = new THREE.Group(); this.root.add(g); const e = { g, lab, liquids: [] }; this.labs.set(lab.id, e);
    if (lab.type === 'tipbox') {
      this.mesh(holedBox('tipbox', 3.2, 6, 10), M[lab.color], 0, 0, 0, g); const b = BOX_TYPES.tipbox; this.box(M[lab.color], 0, 0, b.w, b.l, 0, b.h - 6, g); this.box(M.hole, 0, 0, 112, 76, b.h - 6, b.h - 5.4, g);
      const T = TIPS[lab.tip]; e.tips = new THREE.InstancedMesh(new THREE.CylinderGeometry(T.collarR, T.collarR * 0.92, T.seat, 12), M.collar, 96); e.tips.castShadow = true; e.tips.frustumCulled = false; g.add(e.tips); e.tipKey = '';
    } else if (lab.type === 'plate' || lab.type === 'tuberack') {
      const plate = lab.type === 'plate', b = BOX_TYPES[lab.type];
      const body = this.mesh(holedBox(lab.type, plate ? 3.5 : 5.7, plate ? b.h - 1 : 9, plate ? 12 : 18), plate ? M.plate : M.rack, 0, 0, 0, g);
      if (plate) { body.renderOrder = 4; this.box(M.plate, 0, 0, b.w - 1, b.l - 1, 0, 1, g); } else { this.box(M.rack, 0, 0, b.w, b.l, 0, 14, g); for (const s of [-1, 1]) { this.box(M.rack, s * (b.w / 2 - 1.5), 0, 3, b.l, 14, b.h - 9, g); this.box(M.rack, 0, s * (b.l / 2 - 1.5), b.w, 3, 14, b.h - 9, g); } }
      if (plate) { e.wells = new THREE.InstancedMesh(new THREE.CylinderGeometry(3.4, 3.3, 1, 14), new THREE.MeshPhysicalMaterial({ roughness: 0.15, clearcoat: 0.6 }), 96); e.wells.frustumCulled = false; e.wells.count = 0; e.wells.renderOrder = 1; g.add(e.wells); e.wellKey = ''; }
      else e.tubes = lab.wells.map((w) => { const t = new THREE.Group(), V = VESSELS.eppi; t.position.set(w.lx, 5, w.lz); const q = this.mesh(lathe([[0, 0], [2, 0], [V.outerR, 18], [V.outerR, 37], [6.6, 37], [6.6, 39], [4.7, 39]], 20), M.glass, 0, 0, 0, t); q.renderOrder = 5; const r = this.mesh(new THREE.TorusGeometry(5.6, 0.8, 6, 20), M.rim, 0, 38.4, 0, t); r.rotation.x = Math.PI / 2; g.add(t); const l = this.liquidMesh(); l.position.y = 1; t.add(l); return { t, w, l }; });
    } else {
      const V = VESSELS[lab.type], w = lab.wells[0], liq = this.liquidMesh(); liq.position.y = V.bottom; g.add(liq); e.liquids.push({ w, l: liq });
      if (lab.type === 'trough') {
        const t = V.wall, wall = (x, z, ww, ll, y0, y1) => { const q = this.box(M.trough ||= new THREE.MeshPhysicalMaterial({ color: '#eef2f4', roughness: 0.18, transparent: true, opacity: 0.4, depthWrite: false, envMapIntensity: 1.6 }), x, z, ww, ll, y0, y1, g); q.renderOrder = 5; };
        wall(0, 0, V.w, V.l, 0, V.bottom); for (const s of [-1, 1]) { wall((s * (V.w - t)) / 2, 0, t, V.l, V.bottom, V.height); wall(0, (s * (V.l - t)) / 2, V.w - 2 * t, t, V.bottom, V.height); }
        for (const s of [-1, 1]) { this.box(M.rim, (s * (V.w - t)) / 2, 0, t, V.l, V.height - 1.2, V.height, g).renderOrder = 6; this.box(M.rim, 0, (s * (V.l - t)) / 2, V.w - 2 * t, t, V.height - 1.2, V.height, g).renderOrder = 6; }
      } else {
        const o = V.outerR, i = o - V.wall, H = V.height;
        const shell = lab.type === 'vial' ? [[0, 0], [o - 1, 0], [o, 1.2], [o, H - 9], [o - 0.8, H - 7.5], [o - 0.8, H], [i - 0.6, H], [i, H - 9], [i, V.bottom], [0, V.bottom]] : [[0, 0], [3.8, 0], [o, 17], [o, H], [i, H], [i, 17.5], [2.6, 2], [0, 2]];
        const s = this.mesh(lathe(shell, 40), M.glass, 0, 0, 0, g); s.renderOrder = 5; s.castShadow = false;
        const rim = this.mesh(new THREE.TorusGeometry(o - 0.7, 0.75, 8, 36), M.rim, 0, H - 0.6, 0, g); rim.rotation.x = Math.PI / 2; rim.renderOrder = 6;
        if (lab.type === 'vial') { const b = this.mesh(new THREE.CylinderGeometry(o - 0.5, o - 1, 1.7, 36), M.rim, 0, 0.9, 0, g); b.renderOrder = 1; for (const y of [H - 5.6, H - 3.2]) { const q = this.mesh(new THREE.TorusGeometry(o - 0.5, 0.45, 6, 36), M.rim, 0, y, 0, g); q.rotation.x = Math.PI / 2; q.renderOrder = 6; } }
        if (V.cap) { const c = V.cap, k = (e.cap = new THREE.Group()); g.add(k); this.mesh(new THREE.CylinderGeometry(c.r, c.r, c.h, 40), M.cap, 0, H + 2 - c.h / 2, 0, k); const ribs = new THREE.InstancedMesh(new THREE.BoxGeometry(0.9, c.h - 3, 0.9), M.cap, 36), m = new THREE.Matrix4(); for (let n = 0; n < 36; n++) { const a = (n / 36) * 2 * Math.PI; m.makeTranslation(Math.cos(a) * c.r, H + 1 - c.h / 2, Math.sin(a) * c.r); ribs.setMatrixAt(n, m); } k.add(ribs); }
      }
    }
  }
  /** Shape a liquid mesh to the true surface height and tint it by Beer-Lambert absorbance. */
  setLiquid(mesh, mix, profile, kind, pathCm, box) {
    const vol = volumeOf(mix), h = profile.heightFor(vol); mesh.visible = h > 0.25; if (!mesh.visible) return;
    const key = h.toFixed(2);
    if (mesh.userData.key !== key) {
      mesh.userData.key = key; mesh.geometry.dispose();
      if (kind === 'box') { mesh.geometry = new THREE.BoxGeometry(box[0], h, box[1]); mesh.geometry.translate(0, h / 2, 0); }
      else { const pts = [[0, 0]], k = 0.985; for (const [y] of profile.s) if (y < h - 0.01) pts.push([profile.radiusAt(y) * k, y]); pts.push([profile.radiusAt(h) * k, h]); if (kind === 'vial') pts.push([profile.radiusAt(h) * k * 0.86, h - 0.7]); pts.push([0, h - (kind === 'vial' ? 0.9 : 0)]); mesh.geometry = lathe(pts, 32); }
    }
    this.tint(mesh.material, mix, pathCm);
  }
  tint(mat, mix, pathCm) { const c = linearColor(mix, pathCm), clear = absorbance(mix).every((a) => a < 1e-3); if (clear) mat.color.setRGB(0.80, 0.90, 0.95); else mat.color.setRGB(...c.map((v) => 0.015 + 0.985 * v)); mat.opacity = liquidOpacity(mix, pathCm); }
  sync() {
    const s = this.sim, W = s.world, P = s.pose, m = new THREE.Matrix4();
    this.arm.position.x = P.x; this.car.position.set(P.x, 0, P.z); this.rod.position.set(P.x, P.h, P.z);
    for (const k in this.tipMesh) this.tipMesh[k].visible = !!s.tip && String(s.tip.tip) === k;
    if (s.tip && volumeOf(s.tip.mix) > 0.5) { const T = TIPS[s.tip.tip]; this.setLiquid(this.tipLiquid, s.tip.mix, T.profile, 'round', 1.1); this.tipLiquid.position.y = -T.len; } else this.tipLiquid.visible = false;
    for (const e of this.labs.values()) {
      const l = e.lab; e.g.visible = l.present; if (!l.present) continue; e.g.position.set(l.x, l.y, l.z); e.g.rotation.y = l.yaw;
      if (e.tips) { const k = l.tips.map((t) => (t ? 1 : 0)).join(''); if (k !== e.tipKey) { e.tipKey = k; let n = 0; const T = TIPS[l.tip]; l.tips.forEach((t, i) => { if (t) { const g = WELL_GRID.tipbox[i]; m.makeTranslation(g.x, BOX_TYPES.tipbox.h + T.seat / 2, g.z); e.tips.setMatrixAt(n++, m); } }); e.tips.count = n; e.tips.instanceMatrix.needsUpdate = true; } }
      if (e.wells) { let k = ''; for (const w of l.wells) { const v = volumeOf(w.mix); if (v > 1) k += w.index + ':' + v.toFixed(0) + ','; } if (k !== e.wellKey) { e.wellKey = k; let n = 0; const c = new THREE.Color(), V = VESSELS.well; for (const w of l.wells) { if (volumeOf(w.mix) <= 1) continue; const h = Math.max(0.4, W.level(w)); m.makeScale(1, h, 1).setPosition(w.lx, BOX_TYPES.plate.h - V.profile.depth + h / 2, w.lz); e.wells.setMatrixAt(n, m); const q = linearColor(w.mix, V.pathCm * Math.min(1.4, 0.5 + h / 10.8)); c.setRGB(...q.map((v) => 0.02 + 0.9 * v)); e.wells.setColorAt(n++, c); } e.wells.count = n; e.wells.instanceMatrix.needsUpdate = true; if (e.wells.instanceColor) e.wells.instanceColor.needsUpdate = true; } }
      if (e.tubes) for (const t of e.tubes) { t.t.visible = t.w.present; if (t.w.present) this.setLiquid(t.l, t.w.mix, VESSELS.eppi.profile, 'round', VESSELS.eppi.pathCm); }
      for (const q of e.liquids) { const V = VESSELS[l.type]; this.setLiquid(q.l, q.w.mix, V.profile, V.kind === 'box' ? 'box' : l.type, V.pathCm, [V.innerW - 0.3, V.innerL - 0.3]); }
      if (e.cap) e.cap.visible = l.wells[0].capped;
    }
    this.syncList(this.foreign, W.foreign, (o) => this.makeForeign(o), (g, o) => { g.position.set(o.x, o.y, o.z); g.rotation.y = o.yaw; });
    this.syncList(this.loose, W.loose, (t) => { const T = TIPS[t.tip], g = new THREE.Group(), b = this.makeTip(T, this.M); b.position.y = -(T.len + T.seat) / 2; g.add(b); const l = this.liquidMesh(); l.position.y = -(T.len + T.seat) / 2; g.add(l); g.userData.l = l; return g; },
      (g, t) => { g.position.set(t.pos.x, t.pos.y, t.pos.z); g.quaternion.set(t.quat.x, t.quat.y, t.quat.z, t.quat.w); this.setLiquid(g.userData.l, t.mix, TIPS[t.tip].profile, 'round', 1.1); });
    this.syncList(this.spills, W.spills, (p) => this.makeSpill(p), (g, p) => { g.position.set(p.x, p.y + 0.5, p.z); g.scale.set(p.r, 1, p.r); this.tint(g.children[0].material, p.mix, 0.5); g.children[0].material.opacity = Math.max(0.5, g.children[0].material.opacity); });
  }
  syncList(map, items, make, upd) {
    const ids = new Set(items.map((i) => i.id)); for (const [id, g] of map) if (!ids.has(id)) { this.root.remove(g); map.delete(id); }
    for (const it of items) { let g = map.get(it.id); if (!g) { g = make(it); map.set(it.id, g); this.root.add(g); } upd(g, it); }
  }
  makeSpill() { const g = new THREE.Group(), r = makeRng(this.look.spillSeed + 5), s = new THREE.Shape(), n = 40, a = [r.range(0, 6), r.range(0, 6), r.range(0, 6)]; for (let i = 0; i <= n; i++) { const t = (i / n) * 2 * Math.PI, q = 0.9 + 0.06 * Math.sin(2 * t + a[0]) + 0.04 * Math.sin(3 * t + a[1]) + 0.03 * Math.sin(5 * t + a[2]); s[i ? 'lineTo' : 'moveTo'](Math.cos(t) * q, Math.sin(t) * q); } const q = this.mesh(new THREE.ShapeGeometry(s), new THREE.MeshPhysicalMaterial({ roughness: 0.05, transparent: true, clearcoat: 1, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }), 0, 0, 0, g, false); q.rotation.x = -Math.PI / 2; q.renderOrder = 1; return g; }
  makeForeign(o) {
    const g = new THREE.Group();
    for (const p of FOREIGN_SHAPES[o.kind]) {
      const mat = this.M.obj[p.m]; let q;
      if (p.t === 'box') { q = this.mesh(new THREE.BoxGeometry(2 * p.h[0], 2 * p.h[1], 2 * p.h[2]), mat, ...p.c, g); q.rotation.y = p.yaw || 0; }
      else if (p.t === 'ball') { let geo = new THREE.SphereGeometry(1, 24, 16); if (p.rough) { geo = new THREE.IcosahedronGeometry(1, 3); const a = geo.attributes.position, v = new V3(); for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i); const k = 0.9 + 0.1 * Math.sin(9 * v.x + 4 * v.y) * Math.cos(7 * v.z + 5 * v.x); a.setXYZ(i, v.x * k, v.y * k, v.z * k); } geo.computeVertexNormals(); } q = this.mesh(geo, mat, ...p.c, g); q.scale.set(...p.r); }
      else { const a = new V3(...p.a), b = new V3(...p.b), H = a.distanceTo(b); const geo = p.hole ? lathe([[p.hole, -H / 2], [p.ra, -H / 2], [p.rb, H / 2], [p.hole, H / 2], [p.hole, -H / 2]], p.seg || 36) : new THREE.CylinderGeometry(p.rb, p.ra, H, p.seg || 20); q = this.mesh(geo, mat, 0, 0, 0, g); q.position.copy(a).add(b).multiplyScalar(0.5); q.quaternion.setFromUnitVectors(new V3(0, 1, 0), b.clone().sub(a).normalize()); if (p.hole) q.material.side = THREE.DoubleSide; }
    }
    return g;
  }
  /** Old meshes are freed only after the next scene has rendered, so compiled shaders are reused. */
  dispose() { this.flush(); this.trash = this.root.children.slice(); this.root.clear(); }
  flush() { for (const g of this.trash || []) g.traverse((o) => { if (o.geometry && !Object.values(cache).includes(o.geometry)) o.geometry.dispose(); if (o.material) for (const m of [].concat(o.material)) { m.map?.dispose(); m.dispose(); } }); this.trash = null; }
}
/** Speckled bench pattern used for domain randomisation. */
function noiseTexture(seed) {
  const r = makeRng(seed), n = 128, d = new Uint8Array(n * n * 4), k = r.range(20, 110), mode = r.int(0, 2);
  for (let i = 0; i < n * n; i++) { const x = i % n, y = (i / n) | 0; let v = 255 - r.next() * k; if (mode === 1 && (((x / 16) | 0) + ((y / 16) | 0)) % 2) v *= 0.72; if (mode === 2) v *= 0.8 + 0.2 * Math.sin(y / 3 + Math.sin(x / 9)); d.set([v, v, v, 255], i * 4); }
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(r.range(3, 14), r.range(3, 14)); t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; t.magFilter = THREE.LinearFilter; return t;
}
/** three.js camera with exactly the pose and projection used by the labeller. */
export function threeCamera(cam, out = new THREE.PerspectiveCamera()) {
  out.fov = cam.fov; out.aspect = cam.w / cam.h; out.near = 5; out.far = 6000; out.updateProjectionMatrix();
  const [x, y, z] = cam.axes; out.matrixAutoUpdate = false; out.matrix.makeBasis(new V3(...x), new V3(...y), new V3(...z)).setPosition(...cam.pos); out.matrixWorldNeedsUpdate = true; out.updateMatrixWorld(true); return out;
}
