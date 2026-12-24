// Verified demonstration protocols. `written` is the operator's short description; the remaining fields are
// its symbolic form (positions, expected inputs, checkpoints), which the verifier reads.
import { parseWorklist } from './gwl.js';
const T = (from, to, vol, rack = 'Tips1000', mix) => ({ op: 'transfer', from, to, vol, rack, mix, label: `Transfer ${vol} uL ${from} to ${to}` });

/** The proposal's reference workflow. Any three supported liquids can be named without changing code. */
export function threeLiquidMix(a = 'blue', b = 'yellow', c = 'red', vols = [2000, 2000, 1000]) {
  return {
    id: 'mix', title: 'Three-liquid mix with ethanol hold',
    written: `Vial1 holds ${a}, Vial2 holds ${b} and Vial3 holds ${c}, 7 mL each in 50% ethanol. Combine ${vols.map((v) => v / 1000).join(' + ')} mL in Vial5, mix, hold for 2 h, then plate four 200 uL samples. Vial5 must keep at least 90% of its fill during the hold.`,
    recipe: [a, b, c],
    setup: [
      { vessel: 'Vial1', liquid: a, vol: 7000 }, { vessel: 'Vial2', liquid: b, vol: 7000 }, { vessel: 'Vial3', liquid: c, vol: 7000 },
    ],
    steps: [
      { op: 'checkpoint', id: 'C1', label: 'C1 Loading check', checks: ['Vial1', 'Vial2', 'Vial3'].flatMap((v) => [{ req: 'R1', kind: 'color', vessel: v }, { req: 'R2', kind: 'fill', vessel: v, tol: 0.12 }]) },
      T('Vial1', 'Vial5', vols[0]), T('Vial2', 'Vial5', vols[1]),
      T('Vial3', 'Vial5', vols[2], 'Tips1000', { vol: 800, cycles: 3 }),
      { op: 'checkpoint', id: 'C2', label: 'C2 Mixture check', checks: [{ req: 'R1', kind: 'color', vessel: 'Vial5' }, { req: 'R2', kind: 'fill', vessel: 'Vial5', tol: 0.1 }] },
      { op: 'wait', seconds: 7200, label: 'Hold 2 h' },
      { op: 'checkpoint', id: 'C3', label: 'C3 Fill check after hold', checks: [{ req: 'R2', kind: 'fill', vessel: 'Vial5', tol: 0.1 }] },
      ...['A1', 'B1', 'C1', 'D1'].map((w) => T('Vial5', 'Plate2:' + w, 200, 'Tips200')),
    ],
  };
}
function serialDilution() {
  const steps = [{ op: 'checkpoint', id: 'C1', label: 'C1 Loading check', checks: [{ req: 'R1', kind: 'color', vessel: 'Vial1' }, { req: 'R2', kind: 'fill', vessel: 'Vial1', tol: 0.12 }] }];
  steps.push({ op: 'tip', rack: 'Tips1000', label: 'Take tip for diluent' });
  for (let g = 0; g < 2; g++) {
    steps.push({ op: 'aspirate', vessel: 'Trough1', vol: 600, label: 'Aspirate buffer' });
    for (let i = 0; i < 4; i++) steps.push({ op: 'dispense', vessel: `Plate1:A${g * 4 + i + 2}`, vol: 150, label: `Buffer into A${g * 4 + i + 2}` });
  }
  steps.push({ op: 'drop', label: 'Discard tip' });
  steps.push(T('Vial1', 'Plate1:A1', 200, 'Tips200'));
  steps[steps.length - 1].vol = 200;
  steps.push(T('Vial1', 'Plate1:A1', 100, 'Tips200'));
  for (let i = 1; i <= 7; i++) steps.push(T(`Plate1:A${i}`, `Plate1:A${i + 1}`, 150, 'Tips200', { vol: 120, cycles: 2 }));
  steps.push({ op: 'checkpoint', id: 'C2', label: 'C2 Final check', checks: [{ req: 'R2', kind: 'fill', vessel: 'Vial1', tol: 0.12 }] });
  return {
    id: 'dilution', title: 'Serial dilution across a 96-well plate',
    written: 'Vial1 holds 8 mL of purple. Put 150 uL buffer from Trough1 into wells A2 to A9 of Plate1 and 300 uL purple into A1, then carry 150 uL from well to well, mixing each time, so every well has half the concentration of the one before. A9 stays as the blank.',
    recipe: ['purple'],
    setup: [{ vessel: 'Vial1', liquid: 'purple', vol: 8000 }, { vessel: 'Trough1', liquid: 'buffer', vol: 40000 }],
    steps,
  };
}
function liposome() {
  return {
    id: 'liposome', title: 'Ethanol-injection liposome preparation',
    written: 'Falcon1 holds 25 mL lipid in ethanol with an orange tracer and must be uncapped. Trough3 holds aqueous buffer. Add 4 mL buffer to Vial5 and Vial6, inject 1 mL lipid into each while mixing, rest for 1 h, then draw 200 uL from each into Plate2 for light scattering.',
    recipe: ['lipid'],
    setup: [{ vessel: 'Falcon1', liquid: 'lipid', vol: 25000 }, { vessel: 'Falcon2', liquid: 'ethanol', vol: 30000 }, { vessel: 'Falcon3', liquid: 'buffer', vol: 35000 }, { vessel: 'Trough3', liquid: 'buffer', vol: 60000 }],
    capped: ['Falcon2', 'Falcon3'],
    steps: [
      { op: 'checkpoint', id: 'C1', label: 'C1 Loading check', checks: [{ req: 'R1', kind: 'color', vessel: 'Falcon1' }] },
      { op: 'tip', rack: 'Tips1000', label: 'Take tip for buffer' },
      ...['Vial5', 'Vial6'].flatMap((v) => Array.from({ length: 4 }, () => [{ op: 'aspirate', vessel: 'Trough3', vol: 1000, label: 'Aspirate buffer' }, { op: 'dispense', vessel: v, vol: 1000, label: `Buffer into ${v}` }]).flat()),
      { op: 'drop', label: 'Discard tip' },
      T('Falcon1', 'Vial5', 1000, 'Tips1000', { vol: 900, cycles: 4 }), T('Falcon1', 'Vial6', 1000, 'Tips1000', { vol: 900, cycles: 4 }),
      { op: 'checkpoint', id: 'C2', label: 'C2 Suspension check', checks: ['Vial5', 'Vial6'].flatMap((v) => [{ req: 'R1', kind: 'color', vessel: v }, { req: 'R2', kind: 'fill', vessel: v, tol: 0.1 }]) },
      { op: 'wait', seconds: 3600, label: 'Rest 1 h' },
      { op: 'checkpoint', id: 'C3', label: 'C3 Fill check after rest', checks: ['Vial5', 'Vial6'].map((v) => ({ req: 'R2', kind: 'fill', vessel: v, tol: 0.1 })) },
      T('Vial5', 'Plate2:A1', 200, 'Tips200'), T('Vial6', 'Plate2:B1', 200, 'Tips200'),
    ],
  };
}
function colourMatrix() {
  const plan = { cyan: [150, 100, 50, 0, 0, 0, 75], magenta: [0, 50, 100, 150, 75, 0, 0], yellow: [0, 0, 0, 0, 75, 150, 75] };
  const vials = { cyan: 'Vial1', magenta: 'Vial2', yellow: 'Vial3' };
  const steps = [{ op: 'checkpoint', id: 'C1', label: 'C1 Loading check', checks: Object.values(vials).flatMap((v) => [{ req: 'R1', kind: 'color', vessel: v }, { req: 'R2', kind: 'fill', vessel: v, tol: 0.12 }]) }];
  for (const [liq, vs] of Object.entries(plan)) {
    steps.push({ op: 'tip', rack: 'Tips1000', label: `Take tip for ${liq}` }, { op: 'aspirate', vessel: vials[liq], vol: vs.reduce((a, b) => a + b), label: `Aspirate ${liq}` });
    vs.forEach((v, i) => v && steps.push({ op: 'dispense', vessel: `Plate3:${'ABCDEFG'[i]}1`, vol: v, label: `${v} uL ${liq} into ${'ABCDEFG'[i]}1` }));
    steps.push({ op: 'drop', label: 'Discard tip' });
  }
  return {
    id: 'matrix', title: 'Colour-mixing matrix from three primaries',
    written: 'Vial1 holds cyan, Vial2 magenta and Vial3 yellow. Fill wells A1 to G1 of Plate3 with 150 uL two-colour blends in steps, using one tip per colour and several dispenses per aspiration.',
    recipe: ['cyan', 'magenta', 'yellow'],
    setup: Object.entries(vials).map(([l, v]) => ({ vessel: v, liquid: l, vol: 7000 })),
    steps,
  };
}
export const SAMPLE_WORKLIST = `C;Aliquot green and orange stock into 1.5 mL tubes
A;Vial1;;;1;;600;Water free dispense;;
D;Rack1;;;1;;300;Water free dispense;;
D;Rack1;;;2;;300;Water free dispense;;
W;
A;Vial2;;;1;;600;Water free dispense;;
D;Rack1;;;5;;300;Water free dispense;;
D;Rack1;;;6;;300;Water free dispense;;
W;
A;Rack1;;;1;;150;Water free dispense;;
D;Rack1;;;9;;150;Water free dispense;;
W;
A;Rack1;;;5;;150;Water free dispense;;
D;Rack1;;;9;;150;Water free dispense;;
W;`;
export const WORKLIST_SETUP = [{ vessel: 'Vial1', liquid: 'green', vol: 7000 }, { vessel: 'Vial2', liquid: 'orange', vol: 7000 }, { vessel: 'Vial3', liquid: 'blue', vol: 7000 }, { vessel: 'Trough1', liquid: 'buffer', vol: 40000 }, { vessel: 'Trough3', liquid: 'buffer', vol: 60000 }];
export function worklistProtocol(text = SAMPLE_WORKLIST) {
  const { steps, tubes } = parseWorklist(text);
  return {
    id: 'worklist', title: 'EVOware worklist (.gwl) import',
    written: 'Runs a Tecan .gwl worklist. The deck is loaded with Vial1 green, Vial2 orange, Vial3 blue, and buffer in Trough1 and Trough3. The sample splits two stocks into 1.5 mL tubes and blends them 1:1.',
    recipe: ['green', 'orange'], setup: WORKLIST_SETUP, tubes,
    steps: [{ op: 'checkpoint', id: 'C1', label: 'C1 Loading check', checks: ['Vial1', 'Vial2'].flatMap((v) => [{ req: 'R1', kind: 'color', vessel: v }, { req: 'R2', kind: 'fill', vessel: v, tol: 0.12 }]) }, ...steps,
      { op: 'checkpoint', id: 'C2', label: 'C2 Final check', checks: [{ req: 'R2', kind: 'fill', vessel: 'Vial1', tol: 0.12 }] }],
  };
}
export const PROTOCOLS = { mix: () => threeLiquidMix(), dilution: serialDilution, liposome, matrix: colourMatrix, worklist: () => worklistProtocol() };
