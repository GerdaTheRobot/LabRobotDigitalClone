// Page used by the tools (tools/*.mjs) to render frames, datasets, evaluations and videos in headless Chromium.
import * as THREE from 'three';
import RAPIER from '../../vendor/rapier.mjs';
import { initPhysics } from '../core/physics.js';
import { Sim } from '../core/sim.js';
import * as P from '../core/protocols.js';
import { TwinView, threeCamera } from './scene.js';
import { labelScene, cameraFor, makeCamera } from '../core/geometry.js';
await initPhysics(RAPIER);
const canvas = document.createElement('canvas'); document.body.append(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const view = new TwinView(renderer);
export function renderCam(cam) { if (canvas.width !== cam.w || canvas.height !== cam.h) renderer.setSize(cam.w, cam.h, false); view.sync(); renderer.render(view.scene, threeCamera(cam)); return canvas; }
window.T = { THREE, Sim, P, view, renderer, canvas, renderCam, labelScene, cameraFor, makeCamera, jpeg: (q = 0.92) => canvas.toDataURL('image/jpeg', q).split(',')[1] };
window.ready = true;
import { randomScene, sensor } from './randomize.js';
import { CLASSES } from '../core/geometry.js';
import { colorOf } from '../core/liquids.js';
const b64 = (c, q) => c.toDataURL('image/jpeg', q).split(',')[1];
/** One training example: 640x480 image, YOLO labels, and normalised crops of every readable vessel. */
window.example = (seed, opt = {}) => {
  const tm = [performance.now()], tick = () => tm.push(performance.now());
  const { sim, look, cam, camName, rng } = randomScene(seed, opt), on = opt.look !== false; tick();
  view.setLook(look); view.attach(sim); renderCam(cam); view.renderer.getContext().finish(); tick();
  const labels = labelScene(sim, cam); tick(); const full = sensor(rng, canvas, cam.w, cam.h, on), small = sensor(rng, full, 640, 480, false);
  const crops = []; tick();
  for (const l of labels) {
    if (!['vial', 'conical_tube'].includes(l.cls) || l.visible < 0.55 || l.inFrame < 0.98 || camName === 'overhead') continue;
    const [x0, y0, x1, y1] = l.full, w = x1 - x0, h = y1 - y0; if (h < 45) continue;
    const c = document.createElement('canvas'); c.width = 80; c.height = 192; const m = 1 / 8; c.getContext('2d').drawImage(full, x0 - w * m, y0 - h * m, w * (1 + 2 * m), h * (1 + 2 * m), 0, 0, 80, 192);
    const v = sim.world.vessel(l.id); crops.push({ im: b64(c, 0.93), cls: l.cls, fill: sim.world.fraction(v), rgb: colorOf(v.mix, 1.76), cam: camName, px: h });
  }
  const txt = labels.map((l) => { const [a, b, c, d] = l.box; return [CLASSES.indexOf(l.cls), (a + c) / 2 / cam.w, (b + d) / 2 / cam.h, (c - a) / cam.w, (d - b) / cam.h].map((v, i) => (i ? v.toFixed(5) : v)).join(' '); }).join('\n');
  sim.physics?.free();
  return { im: b64(small, on ? rng.range(0.6, 0.95) : 0.93), txt, crops, cam: camName, ms: tm.slice(1).map((v, i) => Math.round(v - tm[i])), kinds: sim.world.foreign.map((f) => f.kind) };
};
import { Vision } from '../vision/client.js';
import * as EV from '../vision/evaluate.js';
import { Monitor, robotView } from '../vision/monitor.js';
window.EV = EV; Object.assign(window.T, { Vision, Monitor, robotView, sensor, randomScene });
window.trial = async (mode, seed, fault, thresholds, keep) => { window.vision ||= await new Vision().load(); const r = await EV.runTrial(EV.makeTrial(mode, seed, fault), { view, renderCam, vision, thresholds, keep }); if (keep) r.shots = r.shots.map((s) => Object.fromEntries(Object.entries(s.views).map(([k, v]) => [k, { im: v.img.toDataURL('image/jpeg', 0.85), dets: v.dets }]))); return r; };
import { Recorder } from './record.js';
window.record = async (opt, thresholds) => { window.vision ||= await new Vision().load(); window.rec = new Recorder({ view, renderCam, vision, thresholds }, opt); };
