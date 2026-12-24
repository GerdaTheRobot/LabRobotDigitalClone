// Render a labelled dataset. node tools/make_dataset.mjs <outDir> <split> <count> <firstSeed> [--fixed] [--unseen] [--kinds a,b] [--workers 3]
import fs from 'node:fs'; import path from 'node:path'; import { openRenderer } from './browser.mjs';
const [out, split, count, first] = process.argv.slice(2), flag = (f) => process.argv.includes(f), W = +(process.argv[process.argv.indexOf('--workers') + 1]) || 3, N = +count, S = +first;
const opt = { look: !flag('--fixed'), camera: !flag('--fixed'), ...(flag('--unseen') ? { kinds: ['scissors', 'pen', 'tape', 'glove', 'phone'] } : {}), ...(flag('--kinds') ? { kinds: process.argv[process.argv.indexOf('--kinds') + 1].split(',') } : {}) };
for (const d of ['images', 'labels', 'crops']) fs.mkdirSync(path.join(out, d, split), { recursive: true });
const rows = []; let next = 0; const t0 = Date.now();
await Promise.all(Array.from({ length: Math.min(W, N) }, async () => {
  const { page, close } = await openRenderer();
  for (let i = next++; i < N; i = next++) {
    const seed = S + i, e = await page.evaluate(([s, o]) => window.example(s, o), [seed, opt]), id = String(seed).padStart(6, '0');
    fs.writeFileSync(path.join(out, 'images', split, id + '.jpg'), Buffer.from(e.im, 'base64')); fs.writeFileSync(path.join(out, 'labels', split, id + '.txt'), e.txt);
    e.crops.forEach((c, k) => { const f = `${id}_${k}.jpg`; fs.writeFileSync(path.join(out, 'crops', split, f), Buffer.from(c.im, 'base64')); rows.push([f, c.cls, c.fill.toFixed(5), ...c.rgb.map((v) => v.toFixed(5)), c.cam, c.px.toFixed(0)].join(',')); });
    if (i % 100 === 99) console.log(`${split} ${i + 1}/${N} ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  await close();
}));
fs.writeFileSync(path.join(out, 'crops', split + '.csv'), 'file,cls,fill,r,g,b,cam,px\n' + rows.sort().join('\n') + '\n');
console.log(`${split}: ${N} images, ${rows.length} crops, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
