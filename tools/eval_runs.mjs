// Closed-loop trials. node tools/eval_runs.mjs <out.json> <perArm> <firstSeed> [--thresholds file] [--modes a,b] [--workers 3]
import fs from 'node:fs'; import { openRenderer } from './browser.mjs';
const [out, per, first] = process.argv.slice(2), arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const th = arg('--thresholds') ? JSON.parse(fs.readFileSync(arg('--thresholds'))).thresholds : {}, W = +arg('--workers', 4), modes = arg('--modes', 'wrong_liquid,evaporation,low_source,tip_loss,foreign_object,cap_on,misplaced').split(',');
const jobs = []; modes.forEach((m, k) => { for (let i = 0; i < +per; i++) for (const f of [false, true]) jobs.push([m, +first + k * 1000 + i * 2 + (f ? 1 : 0), f]); });
const res = []; let n = 0; const t0 = Date.now();
await Promise.all(Array.from({ length: Math.min(W, jobs.length) }, async () => { const { page, close } = await openRenderer(); for (let j = jobs[n++]; j; j = jobs[n++]) { const r = await page.evaluate(([m, s, f, t]) => window.trial(m, s, f, t), [...j, th]); res.push(r); console.log(`${res.length}/${jobs.length} ${((Date.now() - t0) / 1000).toFixed(0)}s ${r.mode} fault=${r.fault} flagged=${r.flagged} clear=${r.clear} ${JSON.stringify(r.alarms).slice(0, 200)}`); } await close(); }));
res.sort((a, b) => a.seed - b.seed); fs.writeFileSync(out, JSON.stringify(res));
for (const m of modes) { const q = res.filter((r) => r.mode === m), F = q.filter((r) => r.fault), N = q.filter((r) => !r.fault); console.log(m.padEnd(16), `flagged ${F.filter((r) => r.flagged).length}/${F.length}  cleared ${N.filter((r) => r.clear).length}/${N.length}`); }
