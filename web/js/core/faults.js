// Catalogue of injectable faults, used by the page, the tests and the evaluation.
export const REQUIREMENTS = {
  R1: { title: 'Correct liquid', text: 'Each source, and the receiving vessel after mixing, has the colour given in the written description.', evidence: 'Loading manifest and Beer-Lambert mixture colour from the twin' },
  R2: { title: 'Acceptable fill', text: 'The liquid volume in the vessel is inside the specified range at the checkpoint.', evidence: 'True volume from the twin' },
  R3: { title: 'Tip attached', text: 'Whenever the controller believes a tip is mounted, a tip is visible on the channel.', evidence: 'True tool state from the twin' },
  R4: { title: 'Clear worktable', text: 'No foreign object, loose tip or spill is on the worktable.', evidence: 'True object list from the twin' },
  R5: { title: 'Labware ready', text: 'Labware stands at its taught position and tubes to be used are uncapped.', evidence: 'True labware poses from the twin' },
  R6: { title: 'No contact', text: 'The arm, channel and tip touch nothing except liquid and the tip being collected.', evidence: 'Collision engine' },
};
export const FAULTS = {
  tip_loss:       { title: 'Tip falls off mid-transfer', req: 'R3', origin: 'mechanical' },
  evaporation:    { title: 'Ethanol evaporates during the hold', req: 'R2', origin: 'environment' },
  wrong_liquid:   { title: 'Wrong liquid loaded', req: 'R1', origin: 'operator' },
  low_source:     { title: 'Source vessel under-filled', req: 'R2', origin: 'operator' },
  foreign_object: { title: 'Object left on the worktable', req: 'R4', origin: 'operator' },
  cap_on:         { title: 'Tube cap left on', req: 'R5', origin: 'operator' },
  misplaced:      { title: 'Labware shifted from its position', req: 'R5', origin: 'operator' },
  missing:        { title: 'Labware missing', req: 'R5', origin: 'operator' },
  low_travel:     { title: 'Travel height taught too low', req: 'R6', origin: 'script' },
};
/** Ready-made faults that make sense for a given protocol. */
export function faultPresets(p) {
  const src = p.setup[0].vessel, first = p.setup.find((s) => /^Vial/.test(s.vessel)) || p.setup[0], id = p.id, out = [{ key: 'none', title: 'No fault (nominal run)', faults: [] }];
  const add = (key, title, ...faults) => out.push({ key, title, faults });
  add('tip_loss', 'Tip falls off mid-transfer', { type: 'tip_loss', transfer: id === 'mix' ? 3 : 2, progress: 0.5 });
  if (id === 'mix') add('evaporation', 'Ethanol evaporates from Vial5 during the hold', { type: 'evaporation', vessel: 'Vial5', draft: 11 });
  if (id === 'liposome') { add('cap_on', 'Cap left on Falcon1', { type: 'cap_on', vessel: 'Falcon1' }); add('evaporation', 'Ethanol evaporates from Vial6 during the rest', { type: 'evaporation', vessel: 'Vial6', draft: 26 }); }
  const wrong = first.liquid === 'magenta' ? 'green' : 'magenta', target = id === 'mix' ? p.setup[1].vessel : id === 'liposome' ? 'Falcon1' : first.vessel;
  add('wrong_liquid', `Wrong liquid in ${target}`, { type: 'wrong_liquid', vessel: target, liquid: wrong === p.setup.find((s) => s.vessel === target).liquid ? 'green' : wrong });
  if (id !== 'liposome') add('low_source', `${target} almost empty`, { type: 'low_source', vessel: target, vol: 1300 });
  const plate = { mix: [437, 152], liposome: [437, 152], dilution: [430, 60], matrix: [430, 248], worklist: [290, 60] }[id] || [437, 152];
  add('foreign_object', 'Phone left on the labware', { type: 'foreign_object', kind: 'phone', x: plate[0], z: plate[1], yaw: 0.35 });
  add('foreign_pen', 'Pen left on the worktable', { type: 'foreign_object', kind: 'pen', x: 430, z: 336, yaw: 0.12 });
  const lab = /^Vial/.test(target) ? target : 'Vial5'; add('misplaced', `${lab} shifted by 10 mm`, { type: 'misplaced', labware: lab, dx: 0, dz: 10 });
  if (id === 'mix' || id === 'liposome') add('missing', 'Receiving vial missing', { type: 'missing', labware: 'Vial5' });
  add('low_travel', 'Travel height taught too low', { type: 'low_travel', height: 55 });
  void src; return out;
}
