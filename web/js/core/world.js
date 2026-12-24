// Physical truth: what is really on the worktable. The robot controller never reads this.
import { defaultLabware, WELL_GRID, SINGLE, vesselTypeOf, wellFloor, wellTop, wellName, toWorld, FOREIGN_KINDS, restingHeight } from './layout.js';
import { VESSELS } from './vessels.js';
import { emptyMix, stockMix, addTo, volumeOf, evaporate, colorOf } from './liquids.js';

export function makeWell(lab, i, g) {
  const type = vesselTypeOf(lab.type);
  return { id: SINGLE.has(lab.type) ? lab.id : `${lab.id}:${g.name}`, lab, index: i, name: g.name || lab.id, type,
    lx: g.x, lz: g.z, mix: emptyMix(), capped: false, draft: 1, present: lab.type !== 'tuberack' };
}
export class World {
  constructor() {
    this.labware = defaultLabware();
    this.vessels = new Map();
    for (const lab of this.labware) {
      if (lab.type === 'tipbox') { lab.tips = new Array(96).fill(true); continue; }
      const cells = SINGLE.has(lab.type) ? [{ x: 0, z: 0 }]
        : WELL_GRID[lab.type].map((g, i) => ({ ...g, name: wellName(i, lab.type === 'plate' ? 8 : 4) }));
      lab.wells = cells.map((g, i) => makeWell(lab, i, g));
      for (const w of lab.wells) this.vessels.set(w.id, w);
    }
    this.foreign = [];   // {id, kind, x, y, z, yaw, size}
    this.spills = [];    // {id, x, y, z, r, mix}
    this.loose = [];     // free tips: {id, tip, mix, pos, quat, resting}
    this.binCount = 0; this.binWaste = emptyMix();
    this.evaporated = 0; // total uL lost to air, for conservation checks
    this.spilled = 0;
  }
  lab(id) { const l = this.labware.find((x) => x.id === id); if (!l) throw new Error(`No labware "${id}"`); return l; }
  vessel(id) { const v = this.vessels.get(id); if (!v) throw new Error(`No vessel "${id}"`); return v; }
  pos(w) { const p = toWorld(w.lab, w.lx, w.lz); return { x: p.x, z: p.z, floor: w.lab.y + wellFloor(w.lab.type), top: w.lab.y + wellTop(w.lab.type) }; }
  volume(id) { return volumeOf(this.vessel(id).mix); }
  level(w) { return VESSELS[w.type].profile.heightFor(volumeOf(w.mix)); }
  fraction(w) { return this.level(w) / VESSELS[w.type].profile.depth; }
  color(w) { return colorOf(w.mix, VESSELS[w.type].pathCm); }
  fill(id, liquid, vol) { const w = this.vessel(id); w.mix = stockMix(liquid, vol); w.present = true; w.liquid = liquid; return w; }
  addForeign(kind, x, z, yaw = 0) {
    const size = FOREIGN_KINDS[kind].size;
    const y = restingHeight(this, x, z, Math.min(size[0], size[2]) / 2);
    const o = { id: `foreign_${this.foreign.length + 1}`, kind, x, y, z, yaw, size };
    this.foreign.push(o); return o;
  }
  addSpill(x, z, mix) {
    const v = volumeOf(mix); if (v <= 0) return null;
    this.spilled += v;
    let s = this.spills.find((q) => Math.hypot(q.x - x, q.z - z) < q.r + 3);
    if (s) addTo(s.mix, mix);
    else { s = { id: `spill_${this.spills.length + 1}`, x, z, y: restingHeight(this, x, z, 1), mix }; this.spills.push(s); }
    s.r = Math.sqrt(volumeOf(s.mix) / (Math.PI * 1.3)); // about 1.3 mm deep film
    return s;
  }
  evaporate(hours) {
    for (const w of this.vessels.values()) {
      if (w.capped || (w.mix.water + w.mix.ethanol) <= 0) continue;
      this.evaporated += evaporate(w.mix, VESSELS[w.type].profile.areaAt(this.level(w)), hours, w.draft);
    }
  }
  totalLiquid() { let t = 0; for (const w of this.vessels.values()) t += volumeOf(w.mix); return t; }
}
