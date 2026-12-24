// Vessel interiors as stacks of frusta: exact volume <-> liquid height conversion for every shape.
export class Profile {
  /** sections: [[y, area], ...] from the inner bottom upward (mm, mm^2) */
  constructor(sections) {
    this.s = sections;
    this.cum = [0];
    for (let i = 1; i < sections.length; i++) this.cum.push(this.cum[i - 1] + Profile.frustum(sections[i - 1], sections[i], sections[i][0]));
    this.depth = sections.at(-1)[0];
    this.capacity = this.cum.at(-1); // mm^3 == uL
  }
  static areaIn(a, b, y) {
    const t = (y - a[0]) / (b[0] - a[0]);
    const r = Math.sqrt(a[1]) + (Math.sqrt(b[1]) - Math.sqrt(a[1])) * t;
    return r * r;
  }
  static frustum(a, b, y) {
    const A = a[1], B = Profile.areaIn(a, b, y);
    return ((y - a[0]) / 3) * (A + B + Math.sqrt(A * B));
  }
  areaAt(y) {
    const s = this.s;
    if (y <= s[0][0]) return s[0][1];
    for (let i = 1; i < s.length; i++) if (y <= s[i][0]) return Profile.areaIn(s[i - 1], s[i], y);
    return s.at(-1)[1];
  }
  radiusAt(y) { return Math.sqrt(this.areaAt(y) / Math.PI); }
  volumeAt(y) {
    if (y <= 0) return 0;
    const s = this.s;
    for (let i = 1; i < s.length; i++) if (y <= s[i][0]) return this.cum[i - 1] + Profile.frustum(s[i - 1], s[i], y);
    return this.capacity;
  }
  heightFor(vol) {
    if (vol <= 0) return 0;
    if (vol >= this.capacity) return this.depth;
    let lo = 0, hi = this.depth;
    for (let i = 0; i < 48; i++) { const m = (lo + hi) / 2; if (this.volumeAt(m) < vol) lo = m; else hi = m; }
    return (lo + hi) / 2;
  }
}
const round = (pts) => new Profile(pts.map(([y, r]) => [y, Math.PI * r * r]));

export const VESSELS = {
  vial:   { kind: 'round', label: '12 mL glass vial', outerR: 10, wall: 1.2, height: 62, bottom: 1.8, profile: round([[0, 8.8], [57, 8.8]]), pathCm: 1.76, clear: true },
  falcon: { kind: 'round', label: '50 mL conical tube', outerR: 14.8, wall: 1.3, height: 114, bottom: 2, profile: round([[0, 3], [15, 13.5], [110, 13.5]]), pathCm: 1.76, clear: true, cap: { r: 17.5, h: 14 } },
  eppi:   { kind: 'round', label: '1.5 mL tube', outerR: 5.4, wall: 0.8, height: 39, bottom: 1, profile: round([[0, 1.4], [17, 4.6], [36, 4.6]]), pathCm: 0.92, clear: true },
  well:   { kind: 'round', label: '96-well plate well', outerR: 3.9, wall: 0.4, height: 11.3, bottom: 1.2, profile: round([[0, 3.3], [10.8, 3.45]]), pathCm: 0.9, clear: true },
  trough: { kind: 'box', label: '100 mL trough', w: 34, l: 88, wall: 1.6, height: 46, bottom: 2, innerW: 30.8, innerL: 84.8, profile: new Profile([[0, 30.8 * 84.8], [43, 30.8 * 84.8]]), pathCm: 2.0, clear: true },
};

// Disposable tips. `len` is the exposed length below the channel once mounted.
export const TIPS = {
  50:   { cap: 50,   len: 42, seat: 9, topR: 2.6, endR: 0.45, collarR: 3.6 },
  200:  { cap: 200,  len: 52, seat: 9, topR: 3.1, endR: 0.5,  collarR: 3.8 },
  1000: { cap: 1000, len: 84, seat: 10, topR: 4.1, endR: 0.6, collarR: 4.4 },
};
for (const t of Object.values(TIPS)) {
  const inner = 0.78;
  t.profile = round([[0, t.endR * inner], [t.len, t.topR * inner]]);
}
