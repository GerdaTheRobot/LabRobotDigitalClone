// The real page in a real browser with the trained models. Only the clock is hurried along.
import test from 'node:test'; import assert from 'node:assert/strict'; import { openRenderer } from '../tools/browser.mjs';
async function open(ctx = {}) {
  const errors = [], o = await openRenderer('index.html', { viewport: { width: 1200, height: 800 }, ...ctx }); o.page.on('pageerror', (e) => errors.push(e.message));
  await o.page.waitForFunction(() => window.twin?.sim && window.twin.vision, null, { timeout: 60000 }); return { ...o, errors };
}
const set = (page, id, v) => page.evaluate(([i, x]) => { const e = document.getElementById(i); if (![...e.options].some((o) => o.value === x)) throw new Error(`no option ${x} in ${i}`); e.value = x; e.onchange(); }, [id, v]);
/** Step the simulation in small slices, yielding so that camera checks run and can stop the robot. */
const run = (page, limit = 900) => page.evaluate(async (max) => { const s = twin.sim, idle = () => new Promise((r) => setTimeout(r, 0)); while (!['done', 'halted'].includes(s.status) && s.t < max) { if (s.hold) { await new Promise((r) => setTimeout(r, 50)); continue; } const n = s.events.length; for (let i = 0; i < 30 && !s.hold && !['done', 'halted'].includes(s.status); i++) s.step(1 / 60); if (s.events.slice(n).some((e) => e.type === 'tipcheck')) { const k = twin.monitor.records.length; for (let i = 0; i < 100 && twin.monitor.records.length === k; i++) await new Promise((r) => setTimeout(r, 50)); } await idle(); } await new Promise((r) => setTimeout(r, 400)); return { status: s.status, bad: twin.monitor.records.filter((d) => d.decision !== 'match').map((d) => `${d.at}:${d.req}:${d.vessel} ${d.observed}`), n: twin.monitor.records.length, alarm: document.getElementById('alarm').textContent, log: document.getElementById('log').textContent }; }, limit);
const CASES = [['none', 'mix', 'done', null], ['tip_loss', 'mix', 'halted', /R3/], ['evaporation', 'mix', 'halted', /C3:R2:Vial5/], ['wrong_liquid', 'mix', 'halted', /C1:R1/], ['cap_on', 'liposome', 'halted', /C1:R5:Falcon1 cap/], ['foreign_object', 'mix', 'halted', /R4/]];
test('live page: a clean run passes and each fault is flagged', { concurrency: 2 }, async (t) => {
  await Promise.all(CASES.map(([fault, protocol, status, want]) => t.test(`${protocol} with ${fault}`, async () => {
    const { page, close, errors } = await open(); try { await set(page, 'protocol', protocol); await set(page, 'fault', fault); const r = await run(page); assert.equal(r.status, status, JSON.stringify(r.bad)); if (want) assert.match(r.bad.join(' | '), want); else { assert.deepEqual(r.bad, []); assert.ok(r.n > 15); assert.match(r.alarm, /cameras agree/); } assert.deepEqual(errors, []); } finally { await close(); }
  })));
});
test('controls: every preset loads and steps, recipe, worklist, cameras, boxes, restart', async () => {
  const { page, close, errors } = await open(); try {
    const seen = await page.evaluate(() => { let n = 0; const P = document.getElementById('protocol'), F = document.getElementById('fault'); for (const p of [...P.options].map((o) => o.value)) { P.value = p; P.onchange(); for (const f of [...F.options].map((o) => o.value)) { F.value = f; F.onchange(); for (let i = 0; i < 40; i++) twin.sim.step(1 / 60); n++; } } return n; }); assert.ok(seen >= 12, `${seen} presets`);
    await set(page, 'protocol', 'mix'); await set(page, 'fault', 'none'); await set(page, 'liqA', 'cyan'); assert.match(await page.textContent('#written'), /cyan/);
    await set(page, 'protocol', 'worklist'); await page.fill('#gwlText', 'A;Vial1;;;1;;600;x;;\nD;Rack1;;;1;;600;x;;\nW;'); await page.click('#gwlLoad'); assert.match(await page.textContent('#gwlMsg'), /steps loaded/);
    await page.fill('#gwlText', 'A;Nowhere;;;1;;600;x;;'); await page.click('#gwlLoad'); assert.doesNotMatch(await page.textContent('#gwlMsg'), /steps loaded/); assert.ok((await page.textContent('#gwlMsg')).length > 5);
    await set(page, 'protocol', 'mix'); for (const c of ['overhead', 'front', 'side', 'oblique', 'orbit']) { await page.click('#cam-' + c); assert.equal(await page.getAttribute('#cam-' + c, 'aria-pressed'), 'true'); }
    const ink = () => page.evaluate(() => { const o = document.getElementById('overlay'), d = o.getContext('2d').getImageData(0, 0, o.width, o.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) n += d[i] > 0; return n; });
    await page.check('#showGeo'); await page.waitForTimeout(800); assert.ok((await ink()) > 500, 'true boxes drawn'); await page.uncheck('#showGeo'); await page.check('#showDet'); await page.waitForTimeout(5000); assert.ok((await ink()) > 500, 'detector boxes drawn'); await page.uncheck('#showDet');
    await page.click('#play'); await page.waitForTimeout(1500); await page.click('#restart'); await page.waitForTimeout(600); assert.ok((await page.evaluate(() => twin.sim.t)) < 6); for (const p of ['stop', 'advise']) await set(page, 'policy', p); assert.deepEqual(errors, []);
  } finally { await close(); }
});
for (const [name, ctx] of [['phone', { viewport: { width: 390, height: 844 } }], ['half pane, dark', { viewport: { width: 720, height: 900 }, colorScheme: 'dark' }]]) test(`layout fits: ${name}`, async () => {
  const { page, close } = await open(ctx); try { for (const v of ['twin', 'runs', 'results', 'data', 'method']) { await page.evaluate((h) => { location.hash = h; }, v); await page.waitForTimeout(150); const [w, c] = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth]); assert.ok(w <= c, `${v}: ${w} > ${c}`); } } finally { await close(); }
});
test('results pages show the saved figures, and every image and video exists', async () => {
  const { page, url, close, errors } = await open(); try {
    const R = await (await fetch(url + 'data/results.json')).json(), T = R.trials.total; await page.evaluate(() => { location.hash = 'results'; }); assert.match(await page.textContent('#view-results h1'), new RegExp(`^${T.tp} of ${T.tp + T.fn} `));
    assert.equal(await page.locator('#view-results table').first().locator('tbody tr').count(), 7); assert.ok(R.videos.length >= 8);
    for (const f of [...R.videos.flatMap((v) => [v.file + '.mp4', v.file + '.jpg']), ...R.isaac.images.map((i) => 'isaac/' + i), ...R.dataset.samples.map((i) => 'data/' + i)]) assert.ok((await fetch(url + 'media/' + f)).ok, f);
    await page.evaluate(() => { location.hash = 'method'; }); assert.match(await page.textContent('#view-method'), /No footage of a real/); assert.deepEqual(errors, []);
  } finally { await close(); }
});
test('keyboard: every control can be reached and shows focus', async () => {
  const { page, close } = await open(); try {
    const seen = new Set(); let plain = 0; for (let i = 0; i < 60; i++) { await page.keyboard.press('Tab'); const [id, o] = await page.evaluate(() => { const e = document.activeElement; return [e.id || e.textContent.trim().slice(0, 20), getComputedStyle(e).outlineStyle]; }); seen.add(id); plain += o === 'none' && id !== '' && !(await page.evaluate(() => document.activeElement === document.body)); }
    for (const id of ['protocol', 'fault', 'play', 'restart', 'cam-overhead', 'showGeo', 'Results']) assert.ok(seen.has(id), `${id} not reached: ${[...seen]}`); assert.equal(plain, 0, 'controls without a focus ring');
  } finally { await close(); }
});
test('without WebGL the page says so and still shows results', async () => {
  const o = await openRenderer('index.html', {}); try { await o.page.addInitScript(() => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return /webgl/.test(t) ? null : g.call(this, t, ...a); }; }); await o.page.reload(); await o.page.waitForFunction(() => /no WebGL/.test(document.getElementById('loading').textContent), null, { timeout: 20000 }); await o.page.evaluate(() => { location.hash = 'results'; }); await o.page.waitForSelector('#view-results table'); } finally { await o.close(); }
});
test('without WebAssembly the twin still runs and says camera checks are off', async () => {
  const o = await openRenderer('index.html', {}); try { await o.page.addInitScript(() => { delete window.WebAssembly; }); await o.page.route('**/worker.js', (r) => r.abort()); await o.page.reload(); await o.page.waitForFunction(() => window.twin?.sim && /could not be loaded/.test(document.getElementById('visionState').textContent), null, { timeout: 30000 }); assert.equal(await o.page.evaluate(() => { const s = twin.sim; for (let i = 0; i < 600; i++) s.step(1 / 60); return s.t > 5; }), true); } finally { await o.close(); }
});
