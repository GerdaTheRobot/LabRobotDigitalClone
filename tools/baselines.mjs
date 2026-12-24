// Simple rules from the proposal, scored on the same trials as the trained verifier.
// node tools/baselines.mjs <trials.json> <out.json> <calibration.json ...>
import fs from 'node:fs'; import { exact } from './build_results.mjs';
const [file, out, ...cal] = process.argv.slice(2), read = (f) => JSON.parse(fs.readFileSync(f));
const arm = (R, m) => R.filter((r) => r.mode === m), worst = (r) => Math.max(...r.records.filter((d) => d.req === 'R1' && d.at === 'C1' && d.plainDE != null).map((d) => d.plainDE));
const C = arm(cal.flatMap(read), 'wrong_liquid').map((r) => [worst(r), r.fault]), T = arm(read(file), 'wrong_liquid');
// Fixed colour rule: mean pixel colour at the taught position, one threshold, chosen on calibration trials.
let best = null; for (let t = 5; t <= 140; t += 1) { const ok = C.filter(([v, f]) => (v > t) === f).length; if (!best || ok > best.ok) best = { t, ok, last: t }; else if (ok === best.ok && t === best.last + 1) best.last = t; }
const th = (best.t + best.last) / 2, tp = T.filter((r) => r.fault && worst(r) > th).length, tn = T.filter((r) => !r.fault && worst(r) <= th).length, F = T.filter((r) => r.fault).length, N = T.length - F;
// Elapsed-time rule: predict the remaining volume from the clock and the normal evaporation rate. The specified range is
// centred on that prediction, so the rule flags a run only if the clock itself is abnormal.
const E = arm(read(file), 'evaporation'), clock = (r) => r.records.find((d) => d.at === 'C3' && d.req === 'R2'), late = (r) => { const d = clock(r), ref = E.filter((q) => !q.fault).map((q) => clock(q).clock).sort((a, b) => a - b); return d.clock > ref.at(-1) * 1.01; };
const ef = E.filter((r) => r.fault), en = E.filter((r) => !r.fault), etp = ef.filter(late).length, etn = en.filter((r) => !late(r)).length;
const row = (a, n, b, m) => ({ tp: a, fn: n - a, tn: b, fp: m - b, sens_ci: exact(a, n), spec_ci: exact(b, m) });
const res = { colour: { threshold_dE: th, calibration: `${best.ok}/${C.length}`, ...row(tp, F, tn, N) }, elapsed: row(etp, ef.length, etn, en.length) };
fs.writeFileSync(out, JSON.stringify(res, null, 1)); console.log(JSON.stringify(res));
