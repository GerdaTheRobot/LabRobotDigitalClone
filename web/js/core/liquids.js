// Liquids are tracked as amounts of real components, never as "a colour":
//   water, ethanol  -> microlitres
//   dyes            -> stock-equivalent microlitres (concentration 1 = undiluted stock)
// Colour is derived with Beer-Lambert, so mixing blue and yellow gives green for the right reason
// and evaporation, which removes solvent but not dye, makes a mixture darker.

/** Decadic absorbance per cm in R, G, B for each dye at stock concentration. */
export const DYES = {
  yellow:  [0.005, 0.045, 0.95],
  orange:  [0.008, 0.33, 1.10],
  red:     [0.020, 0.95, 0.78],
  magenta: [0.060, 0.85, 0.16],
  purple:  [0.420, 0.80, 0.09],
  blue:    [0.950, 0.36, 0.035],
  cyan:    [0.780, 0.075, 0.035],
  green:   [0.750, 0.075, 0.56],
};

/** Stock liquids an operator can load. */
export const STOCKS = {
  water:   { label: 'Water',   water: 1.0, ethanol: 0.0, dyes: {} },
  buffer:  { label: 'Aqueous buffer', water: 1.0, ethanol: 0.0, dyes: {} },
  ethanol: { label: 'Ethanol', water: 0.04, ethanol: 0.96, dyes: {} },
  lipid:   { label: 'Lipid in ethanol (orange tracer)', water: 0.04, ethanol: 0.96, dyes: { orange: 1 } },
};
for (const d of Object.keys(DYES)) {
  STOCKS[d] = { label: d[0].toUpperCase() + d.slice(1) + ' dye, 50% ethanol', water: 0.5, ethanol: 0.5, dyes: { [d]: 1 } };
}

export const emptyMix = () => ({ water: 0, ethanol: 0, dyes: {} });
export const volumeOf = (m) => m.water + m.ethanol;

export function stockMix(name, vol) {
  const s = STOCKS[name];
  if (!s) throw new Error(`Unknown liquid "${name}"`);
  const m = { water: s.water * vol, ethanol: s.ethanol * vol, dyes: {} };
  for (const [d, c] of Object.entries(s.dyes)) m.dyes[d] = c * vol;
  return m;
}
export const cloneMix = (m) => ({ water: m.water, ethanol: m.ethanol, dyes: { ...m.dyes } });

/** Remove `vol` from a well-mixed liquid and return what was removed. */
export function takeFrom(m, vol) {
  const V = volumeOf(m);
  const f = V > 0 ? Math.min(1, vol / V) : 0;
  const out = { water: m.water * f, ethanol: m.ethanol * f, dyes: {} };
  m.water -= out.water; m.ethanol -= out.ethanol;
  for (const d in m.dyes) { out.dyes[d] = m.dyes[d] * f; m.dyes[d] -= out.dyes[d]; }
  if (f === 1) { m.water = 0; m.ethanol = 0; m.dyes = {}; }
  return out;
}
export function addTo(m, x) {
  m.water += x.water; m.ethanol += x.ethanol;
  for (const d in x.dyes) m.dyes[d] = (m.dyes[d] || 0) + x.dyes[d];
}

export function absorbance(m) {
  const V = volumeOf(m); const A = [0, 0, 0];
  if (V <= 0) return A;
  for (const d in m.dyes) { const c = m.dyes[d] / V; for (let i = 0; i < 3; i++) A[i] += c * DYES[d][i]; }
  return A;
}
/** Transmitted colour (linear RGB 0..1) through `pathCm` of liquid under white light. */
export function linearColor(m, pathCm = 1.76) {
  return absorbance(m).map((a) => 10 ** (-a * pathCm));
}
const enc = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
export const toSRGB = (lin) => lin.map((c) => Math.max(0, Math.min(1, enc(c))));
export const colorOf = (m, pathCm) => toSRGB(linearColor(m, pathCm));
export const hex = (rgb) => '#' + rgb.map((c) => Math.round(c * 255).toString(16).padStart(2, '0')).join('');

/** sRGB 0..1 -> CIELAB (D65). */
export function toLab(rgb) {
  const l = rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const X = (0.4124 * l[0] + 0.3576 * l[1] + 0.1805 * l[2]) / 0.95047;
  const Y = 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2];
  const Z = (0.0193 * l[0] + 0.1192 * l[1] + 0.9505 * l[2]) / 1.08883;
  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
export function deltaE(a, b) { const p = toLab(a), q = toLab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); }

/** Everyday colour name of a mixture, for the written description. */
export function colorName(rgb) {
  const names = { clear: [1, 1, 1], black: [0.06, 0.06, 0.06], brown: [0.42, 0.26, 0.12], olive: [0.45, 0.45, 0.1] };
  for (const d of Object.keys(DYES)) names[d] = colorOf(stockMix(d, 1));
  let best = null, bd = 1e9;
  for (const n in names) { const e = deltaE(rgb, names[n]); if (e < bd) { bd = e; best = n; } }
  return best;
}

// --- Evaporation -----------------------------------------------------------------------------
// Flux of each solvent = k * activity * exposed area * air-flow factor. Ethanol activity uses the
// two-parameter Margules model for ethanol/water, so a dilute mixture still loses ethanol first.
const K_ETOH = 0.50, K_WATER = 0.075; // uL per mm^2 per hour, still air, 25 C
const MOL_ETOH = 0.789 / 46.07, MOL_WATER = 0.997 / 18.015; // mmol per uL
export function activities(m) {
  const ne = m.ethanol * MOL_ETOH, nw = m.water * MOL_WATER, n = ne + nw;
  if (n <= 0) return { ethanol: 0, water: 0, xEthanol: 0 };
  const x1 = ne / n, x2 = nw / n, A12 = 1.6022, A21 = 0.7947;
  const g1 = Math.exp(x2 * x2 * (A12 + 2 * (A21 - A12) * x1));
  const g2 = Math.exp(x1 * x1 * (A21 + 2 * (A12 - A21) * x2));
  return { ethanol: x1 * g1, water: x2 * g2, xEthanol: x1 };
}
export function evaporate(m, areaMm2, hours, draft = 1) {
  const V0 = volumeOf(m);
  if (V0 <= 0 || hours <= 0) return 0;
  const a = activities(m);
  m.ethanol = Math.max(0, m.ethanol - K_ETOH * a.ethanol * areaMm2 * hours * draft);
  m.water = Math.max(0, m.water - K_WATER * a.water * areaMm2 * hours * draft);
  return V0 - volumeOf(m);
}
