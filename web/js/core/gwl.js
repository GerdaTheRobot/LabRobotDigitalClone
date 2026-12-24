// Tecan worklist (.gwl) reader. Records: A (aspirate), D (dispense), W/W1-W4 (wash, here: new tip),
// F (flush), B (break), C (comment). Fields: type;RackLabel;RackID;RackType;Position;TubeID;Volume;...
import { SINGLE, defaultLabware, wellName } from './layout.js';
export function parseWorklist(text) {
  const labs = new Map(defaultLabware().map((l) => [l.id, l]));
  const steps = [], tubes = new Set();
  let tip = false, held = 0;
  const lines = text.split(/\r?\n/);
  const need = lines.map((l) => { const f = l.trim().split(';'); return f[0] === 'A' ? Number(f[6]) : null; });
  lines.forEach((raw, n) => {
    const line = raw.trim(); if (!line) return;
    const f = line.split(';'), rec = f[0].toUpperCase(), fail = (m) => { throw new Error(`Line ${n + 1}: ${m}`); };
    if (rec === 'C') return;
    if (/^(W[1-4]?|WD|F)$/.test(rec)) { if (tip) steps.push({ op: 'drop', label: 'Discard tip' }); tip = false; held = 0; return; }
    if (rec === 'B') return;
    if (rec !== 'A' && rec !== 'D') fail(`record "${f[0]}" is not supported (use A, D, W, F, B or C)`);
    const lab = labs.get(f[1]); if (!lab || lab.type === 'tipbox') fail(`unknown rack label "${f[1]}"`);
    const pos = Number(f[4]), vol = Number(f[6]);
    const size = SINGLE.has(lab.type) ? 1 : lab.type === 'plate' ? 96 : 24;
    if (!Number.isInteger(pos) || pos < 1 || pos > size) fail(`position "${f[4]}" is outside 1 to ${size}`);
    if (!(vol > 0) || vol > 1000) fail(`volume "${f[6]}" must be between 0 and 1000 uL`);
    const vessel = size === 1 ? lab.id : `${lab.id}:${wellName(pos - 1, size === 96 ? 8 : 4)}`;
    if (lab.type === 'tuberack') tubes.add(vessel);
    if (rec === 'A') {
      if (!tip) { let m = 0; for (let i = n; i < lines.length && !/^\s*(W|F)/i.test(lines[i]); i++) m = Math.max(m, need[i] || 0); steps.push({ op: 'tip', rack: m > 200 ? 'Tips1000' : 'Tips200', label: 'Take tip' }); tip = true; }
      held += vol; steps.push({ op: 'aspirate', vessel, vol, label: `Aspirate ${vol} uL from ${vessel}` });
    } else {
      if (!tip || vol > held + 1e-6) fail('dispenses more than was aspirated');
      held -= vol; steps.push({ op: 'dispense', vessel, vol, label: `Dispense ${vol} uL into ${vessel}` });
    }
  });
  if (tip) steps.push({ op: 'drop', label: 'Discard tip' });
  if (!steps.length) throw new Error('The worklist has no A or D records');
  return { steps, tubes: [...tubes] };
}
