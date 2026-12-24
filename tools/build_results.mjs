// Build web/data/results.json from saved reports only. node tools/build_results.mjs [reportsDir=reports]
// Every number on the site comes from here; sentences are assembled from the same numbers.
import fs from 'node:fs'; import path from 'node:path'; import { MODES } from '../web/js/vision/modes.js';
const dir = process.argv[2] || 'reports', J = (f, need = true) => { const p = path.join(dir, f); if (!fs.existsSync(p)) { if (need) throw new Error('missing report ' + p); return null; } return JSON.parse(fs.readFileSync(p)); };
/** Exact (Clopper-Pearson) 95% interval for k successes in n. */
export function exact(k, n) {
  const cdf = (x, p) => { let s = 0, c = 1; for (let i = 0; i <= x; i++) { s += c * p ** i * (1 - p) ** (n - i); c = (c * (n - i)) / (i + 1); } return s; };
  const solve = (f) => { let a = 0, b = 1; for (let i = 0; i < 60; i++) { const m = (a + b) / 2; f(m) ? (a = m) : (b = m); } return (a + b) / 2; };
  return [k ? solve((p) => 1 - cdf(k - 1, p) < 0.025) : 0, k < n ? solve((p) => cdf(k, p) > 0.025) : 1];
}
const median = (a) => { const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const score = (q) => { const F = q.filter((r) => r.fault), N = q.filter((r) => !r.fault), tp = F.filter((r) => r.flagged).length, tn = N.filter((r) => r.clear).length; return { tp, fn: F.length - tp, tn, fp: N.length - tn, sens_ci: exact(tp, F.length), spec_ci: exact(tn, N.length) }; };
/** The page shows docs/CHECKLIST.md, so there is one list to keep true. */
const checklist = () => fs.readFileSync('docs/CHECKLIST.md', 'utf8').split(/^## /m).slice(1).map((g) => { const [title, ...l] = g.trim().split('\n'); return { title, items: l.map((q) => /^- \[(x| )\] (.+)/.exec(q)).filter(Boolean).map((m) => ({ text: m[2], done: m[1] === 'x' })) }; });
export function build() {
  const trials = J('trials.json'), notes = J('notes.json'), st = J('state.json'), rand = J('state_rand.json'), fixed = J('state_fixed.json'), det = J('det_test.json'), isaac = J('isaac.json'), ds = J('dataset.json'), labels = J('labels.json');
  const modes = Object.entries(MODES).map(([k, m]) => { const s = score(trials.filter((r) => r.mode === k)); return { mode: k, title: m.title, req: m.req, note: m.note, ...s, pass: s.tp >= 0.9 * (s.tp + s.fn) && s.tn >= 0.9 * (s.tn + s.fp) }; });
  const idle = J('latency.json').flatMap((r) => r.latency); const met = modes.filter((m) => m.pass).length, total = score(trials), lat = trials.filter((r) => r.mode !== 'tip_loss').flatMap((r) => r.latency);
  return {
    trials: { total, modes, latency_ms: median(lat), latency_max_ms: Math.max(...lat), latency_over: lat.filter((v) => v > 5000).length, latency_n: lat.length, latency_idle_ms: median(idle), misses: notes.misses, baseline: J('baseline.json', false),
      summary: `${trials.length} simulated runs in scenes the networks never saw, each followed up to the checkpoint that has to catch the fault. ${met} of ${modes.length} failure modes meet the pilot bar. These are simulated cameras: the numbers show the method works in the twin, not yet on a real instrument.` },
    detector: { test: det, scissors: J('scissors.json'), known: J('known_objects.json') }, state: { params: st.params, train_crops: st.train_crops, test: st.test, scatter: st.scatter, breakdown: J('state_breakdown.json', false) },
    ablation: { text: `Two copies of the vessel network were trained on the same number of crops (${rand.train_crops.toLocaleString('en')} each), one from scenes with random light, colours and cameras, one from a fixed look. Both were then tested on ${rand.test.n} crops with random looks. Shorter bars are better. One training run each, so this is an indication, not proof.`,
      rows: [['Randomised training, fill error', rand], ['Fixed-look training, fill error', fixed]].map(([name, r]) => ({ name, v: Math.min(1, r.test.fill_mae_pct / Math.max(rand.test.fill_mae_pct, fixed.test.fill_mae_pct)), text: r.test.fill_mae_pct.toFixed(1) + '%' })) },
    ablation_detector: ((q) => ({ text: `The same comparison for the object detector: ${q.images} images and ${q.epochs} passes each. On the supplied Isaac Sim video, which neither had seen, the randomised one found ${q.rand.isaac.all[0]} of ${q.rand.isaac.all[1]} objects and the fixed-look one ${q.fixed.isaac.all[0]}. Longer bars are better. One training run each. The full detector used everywhere else had more images and passes.`,
      rows: [['Randomised, Isaac Sim objects found', q.rand.isaac.all], ['Fixed look, Isaac Sim objects found', q.fixed.isaac.all]].map(([name, [k, n]]) => ({ name, v: k / n, text: `${k}/${n}` })).concat([['Randomised, mAP50 on our test images', q.rand.map50], ['Fixed look, mAP50 on our test images', q.fixed.map50]].map(([name, v]) => ({ name, v, text: v.toFixed(2) }))) }))(J('ablation_detector.json')),
    isaac: { text: `The detector was run, without any retraining, on ${notes.isaac_frames} frames of the supplied Isaac Sim video, a renderer and robot model it never saw. It found ${isaac.all[0]} of ${isaac.all[1]} objects annotated by eye at IoU 0.5. ${notes.isaac}`,
      rows: Object.entries(isaac).filter(([k]) => k !== 'all').map(([k, [a, b]]) => ({ name: k.replace(/_/g, ' '), v: a / b, text: `${a}/${b}` })), images: notes.isaac_images },
    dataset: ds, labels, videos: notes.videos, requirements: notes.requirements, limits: notes.limits, checklist: checklist(),
  };
}
if (process.argv[1] === new URL(import.meta.url).pathname) { const r = build(); fs.mkdirSync('web/data', { recursive: true }); fs.writeFileSync('web/data/results.json', JSON.stringify(r)); console.log(JSON.stringify(r.trials.total), r.trials.latency_ms); }
