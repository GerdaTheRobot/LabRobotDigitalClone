// Render the demo videos. node tools/record_demos.mjs <outDir> [name ...]
import fs from 'node:fs'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { openRenderer } from './browser.mjs';
const vial = { pos: [820, 330, 560], target: [470, 45, 180] };
export const DEMOS = {
  nominal: { title: 'Nominal run: three-liquid mix', protocol: 'mix', speed: 4 },
  tip_loss: { title: 'Fault: tip falls off mid-transfer', protocol: 'mix', faults: [{ type: 'tip_loss', transfer: 3, progress: 0.5 }], speed: 3, stop: true },
  tip_loss_blind: { title: 'Same fault, camera only advises', protocol: 'mix', faults: [{ type: 'tip_loss', transfer: 3, progress: 0.5 }], speed: 5 },
  evaporation: { title: 'Fault: ethanol evaporates in the hold', protocol: 'mix', faults: [{ type: 'evaporation', vessel: 'Vial5', draft: 11 }], speed: 4, main: vial, orbit: 0.12 },
  wrong_liquid: { title: 'Fault: magenta loaded instead of yellow', protocol: 'mix', faults: [{ type: 'wrong_liquid', vessel: 'Vial2', liquid: 'magenta' }], speed: 4 },
  cap_collision: { title: 'Fault: cap left on, tip hits it', protocol: 'liposome', faults: [{ type: 'cap_on', vessel: 'Falcon1' }], speed: 4, watch: ['Falcon1', 'Vial5', 'Vial6', 'Trough3'] },
  dilution: { title: 'Serial dilution on a 96-well plate', protocol: 'dilution', speed: 5, watch: ['Vial1', 'Plate1:A1', 'Plate1:A4', 'Plate1:A8'], main: { pos: [560, 330, 330], target: [430, 20, 75] }, orbit: 0.12 },
  matrix: { title: 'Colour-mixing matrix', protocol: 'matrix', speed: 2, watch: ['Vial1', 'Vial2', 'Plate3:A1', 'Plate3:C1'], main: { pos: [620, 300, 520], target: [440, 20, 235] }, orbit: 0.15 },
};
const out = process.argv[2], names = process.argv.slice(3).length ? process.argv.slice(3) : Object.keys(DEMOS); fs.mkdirSync(out, { recursive: true });
const th = fs.existsSync('web/models/thresholds.json') ? JSON.parse(fs.readFileSync('web/models/thresholds.json')).thresholds : {}; let n = 0;
await Promise.all(Array.from({ length: Math.min(4, names.length) }, async () => { const { page, close } = await openRenderer(); for (let k = names[n++]; k; k = names[n++]) {
  await page.evaluate(([o, t]) => window.record(o, t), [DEMOS[k], th]); const f = spawn('ffmpeg', ['-v', 'error', '-y', '-f', 'image2pipe', '-framerate', '25', '-c:v', 'mjpeg', '-i', '-', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '25', '-preset', 'medium', '-movflags', '+faststart', path.join(out, k + '.mp4')]); f.stderr.pipe(process.stderr);
  let i = 0, poster = null; for (;;) { const j = await page.evaluate(() => window.rec.next()); if (!j) break; const b = Buffer.from(j, 'base64'); poster = b; if (!f.stdin.write(b)) await new Promise((r) => f.stdin.once('drain', r)); i++; }
  f.stdin.end(); await new Promise((r) => f.on('close', r)); fs.writeFileSync(path.join(out, k + '.jpg'), poster); console.log(k, i, 'frames', await page.evaluate(() => [rec.sim.status, JSON.stringify(Object.fromEntries(Object.entries(rec.latest).map(([a, b]) => [a, b.decision])))].join(' '))); } await close(); }));
