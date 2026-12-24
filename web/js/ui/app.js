import * as THREE from 'three';
import { OrbitControls } from 'three/addons/OrbitControls.js';
import RAPIER from '../../vendor/rapier.mjs';
import { initPhysics } from '../core/physics.js';
import { Sim } from '../core/sim.js';
import { PROTOCOLS, threeLiquidMix, worklistProtocol, SAMPLE_WORKLIST } from '../core/protocols.js';
import { REQUIREMENTS, faultPresets } from '../core/faults.js';
import { DYES, volumeOf, colorOf, colorName, hex } from '../core/liquids.js';
import { CAMERAS, cameraFor, makeCamera, labelScene } from '../core/geometry.js';
import { TwinView, threeCamera } from '../render/scene.js';
import { Vision } from '../vision/client.js';
import { Monitor, robotView } from '../vision/monitor.js';
import { SINGLE } from '../core/layout.js';
import { initPages } from './pages.js';

const $ = (id) => document.getElementById(id), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
const opt = (v, t) => { const o = el('option', '', t); o.value = v; return o; };
let sim, view, renderer, camera, controls, monitor, vision = null, th = {}, playing = false, preset = [], camName = 'orbit', readings = new Map(), latest = {}, busy = 0, dets = null, dirty = true, runId = 0;
initPages();

// ---------------------------------------------------------------- set-up
async function boot() {
  try {
    renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  } catch { $('loading').textContent = 'This browser has no WebGL, so the 3D twin cannot run here. The recorded runs and results still work.'; return; }
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.setPixelRatio(1);
  view = new TwinView(renderer); await initPhysics(RAPIER).catch((e) => console.warn('No rigid-body physics, loose tips will not tumble:', e.message));
  camera = new THREE.PerspectiveCamera(33, 1.6, 5, 6000); controls = new OrbitControls(camera, $('gl')); controls.enableDamping = true; controls.minDistance = 180; controls.maxDistance = 2200; controls.maxPolarAngle = 1.6;
  controls.addEventListener('start', () => { if (camName !== 'orbit') useCam('orbit', true); }); controls.addEventListener('change', () => (dirty = true));
  for (const [k, l] of [['orbit', 'Free'], ...Object.entries(CAMERAS).map(([k, c]) => [k, c.label])]) { const b = el('button', '', l); b.id = 'cam-' + k; b.onclick = () => useCam(k); $('cams').append(b); }
  for (const [k, f] of Object.entries(PROTOCOLS)) $('protocol').append(opt(k, f().title));
  for (const [id, d] of [['liqA', 'blue'], ['liqB', 'yellow'], ['liqC', 'red']]) { for (const n of Object.keys(DYES)) $(id).append(opt(n, n)); $(id).value = d; $(id).onchange = load; }
  $('gwlText').value = SAMPLE_WORKLIST;
  $('protocol').onchange = load; $('fault').onchange = () => reset(); $('policy').onchange = $('collision').onchange = () => reset(); $('gwlLoad').onclick = load;
  $('play').onclick = () => { if (['done', 'halted'].includes(sim.status)) reset(); setPlaying(!playing); }; $('restart').onclick = () => { reset(); setPlaying(true); };
  $('showGeo').onchange = $('showDet').onchange = () => { dets = null; dirty = true; };
  new ResizeObserver(() => { size(); dirty = true; }).observe($('port')); document.addEventListener('visibilitychange', () => (last = 0));
  size(); useCam('orbit'); load(); $('loading').hidden = true; requestAnimationFrame(frame);
  loadVision();
}
async function loadVision() {
  try {
    const t = await fetch('models/thresholds.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({})); th = t.thresholds || t;
    const v = await new Vision().load(); vision = v; if (sim) monitor = new Monitor(vision, sim.protocol, th);
    $('visionState').textContent = 'Vision model ready. It runs in this browser and only sees rendered camera images.';
  } catch (e) { $('visionState').textContent = 'The vision model could not be loaded here (' + e.message.replace(/^\S+\//, '') + '), so live camera checks are off. Public links do not include the model files. The twin still runs, and Recorded runs shows the checks at work.'; }
}
function size() { const r = $('port').getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, 2); renderer.setSize(Math.max(2, r.width * k), Math.max(2, r.height * k), false); camera.aspect = r.width / r.height; camera.updateProjectionMatrix(); $('overlay').width = r.width; $('overlay').height = r.height; }
function useCam(k, keep) {
  camName = k; for (const b of $('cams').children) b.setAttribute('aria-pressed', b.id === 'cam-' + k); dirty = true; dets = null; if (keep) return;
  const c = CAMERAS[k === 'orbit' ? 'oblique' : k], narrow = camera.aspect < 1.25 ? 1.33 / camera.aspect : 1; camera.fov = c.fov; camera.up.set(0, 1, 0);
  const t = new THREE.Vector3(...c.target), p = new THREE.Vector3(...c.pos); if (k === 'overhead') p.z += 1; p.sub(t).multiplyScalar(narrow).add(t); controls.enableDamping = false; controls.target.copy(t); camera.position.copy(p); controls.update(); controls.enableDamping = true; camera.updateProjectionMatrix();
}
// ---------------------------------------------------------------- runs
function currentProtocol() {
  const k = $('protocol').value; if (k === 'mix') return threeLiquidMix($('liqA').value, $('liqB').value, $('liqC').value);
  if (k === 'worklist') { try { const p = worklistProtocol($('gwlText').value); $('gwlMsg').textContent = `${p.steps.length - 2} steps loaded.`; return p; } catch (e) { $('gwlMsg').textContent = e.message; return worklistProtocol(); } }
  return PROTOCOLS[k]();
}
function load() {
  const p = currentProtocol(), k = $('protocol').value, keep = $('fault').value; $('recipe').hidden = k !== 'mix'; $('gwl').hidden = k !== 'worklist'; $('written').textContent = p.written;
  preset = faultPresets(p); $('fault').replaceChildren(...preset.map((f) => opt(f.key, f.title))); if (preset.some((f) => f.key === keep)) $('fault').value = keep; reset(p);
}
function reset(p = currentProtocol()) {
  runId++; sim?.physics?.free(); setPlaying(false); readings = new Map(); latest = {}; dets = null; busy = 0;
  sim = new Sim(p, { faults: preset.find((f) => f.key === $('fault').value)?.faults || [], onCollision: $('collision').value }); sim.on(onEvent); view.attach(sim); monitor = vision ? new Monitor(vision, p, th) : null;
  $('log').replaceChildren(); $('alarm').hidden = true; $('steps').replaceChildren(...p.steps.map((s) => { const l = el('li', s.op === 'checkpoint' ? 'cp' : ''); l.title = s.label || s.op; return l; }));
  drawMatrix(); drawLedger(); dirty = true;
}
function setPlaying(v) { playing = v; $('play').textContent = v ? 'Pause' : sim && ['done', 'halted'].includes(sim.status) ? 'Run again' : sim?.t > 0 ? 'Continue' : 'Run protocol'; }
function alarm(text, cls = '') { const a = $('alarm'); a.className = 'alarm ' + cls; a.textContent = text; a.hidden = false; }
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
function log(t, msg, cls) { const l = el('li', cls), tm = el('time', '', fmt(t)); l.append(tm, el('span', '', msg)); const o = $('log'), end = o.scrollHeight - o.scrollTop - o.clientHeight < 40; o.append(l); if (end) o.scrollTop = o.scrollHeight; }
function onEvent(e) {
  if (e.type === 'step') { [...$('steps').children].forEach((l, i) => { l.classList.toggle('done', i < e.step); l.classList.toggle('now', i === e.step); }); return; }
  if (e.type === 'tipcheck') return void look('tipcheck', e);
  if (e.type === 'checkpoint') { log(e.t, `${e.msg}: cameras inspect the worktable`, ''); return void look('checkpoint', e); }
  log(e.t, e.msg, e.truth ? 'tru' : e.type === 'halt' ? 'bad' : '');
  if (e.type === 'collision') { latest.R6 = { decision: 'discrepancy', observed: e.msg, t: e.t }; drawMatrix(); alarm(e.msg); }
  if (e.type === 'finish') { for (const l of $('steps').children) { l.classList.add('done'); l.classList.remove('now'); } const wrong = sim.events.some((x) => ['tip_lost', 'short_aspirate', 'spill', 'collision', 'overflow'].includes(x.type)); if ($('alarm').hidden || wrong) alarm(wrong ? 'The controller reports success, but the run physically failed.' : 'Run completed. Controller, twin and cameras agree.', wrong ? '' : 'ok'); }
  if (['finish', 'halt'].includes(e.type)) setTimeout(() => setPlaying(false), 0);
}
// ---------------------------------------------------------------- cameras and checks
/** Render one monitoring camera into its own 1280 x 960 canvas, then put the main view back. */
function capture(name) {
  const cam = typeof name === 'string' ? cameraFor(name, 1280, 960) : name, c = document.createElement('canvas'); c.width = cam.w; c.height = cam.h; const s = renderer.getSize(new THREE.Vector2());
  renderer.setSize(cam.w, cam.h, false); view.sync(); renderer.render(view.scene, threeCamera(cam)); c.getContext('2d').drawImage(renderer.domElement, 0, 0); renderer.setSize(s.x, s.y, false); renderer.render(view.scene, camera); return c;
}
async function look(kind, e) {
  if (!monitor) return; const id = runId, r = robotView(sim), hold = kind === 'checkpoint'; if (hold) { sim.hold = true; alarm('Cameras are inspecting the worktable', 'info'); } busy++;
  try {
    const res = await monitor[kind](e, r, capture); if (id !== runId) return; const D = hold ? res.decisions : [res]; if (hold) $('alarm').hidden = true;
    for (const d of D) {
      const old = latest[d.req]; if (!old || old.decision !== 'discrepancy' || d.decision === 'discrepancy') latest[d.req] = d;
      if (d.req === 'R1' || d.req === 'R2') { const q = readings.get(d.vessel) || {}; if (d.got) q.rgb = d.got; if (d.vol != null) q.vol = d.vol; q.bad = d.decision === 'discrepancy' || (q.bad && q.t === d.t); q.t = d.t; readings.set(d.vessel, q); }
      if (d.decision !== 'match') log(d.t, `${d.req} ${REQUIREMENTS[d.req].title}: ${d.vessel}, expected ${d.expected}, observed ${d.observed}`, 'cam bad');
    }
    if (hold) { const n = D.filter((d) => d.decision === 'match').length; log(e.t, `${e.id}: ${n} of ${D.length} checks match (${(res.ms / 1000).toFixed(1)} s)`, 'cam'); $('steps').children[e.step]?.classList.add(n === D.length ? 'ok' : 'no'); }
    drawMatrix(); drawLedger(); const bad = D.find((d) => d.decision === 'discrepancy');
    if (bad) { alarm(`Camera: ${bad.vessel} ${bad.vessel === 'channel' ? 'has' : ''} ${bad.observed}. Expected ${bad.expected}.`.replace(/ +/g, ' ')); if ($('policy').value === 'stop') sim.halt('Stopped by the camera check'); }
  } catch (x) { log(e.t, 'Camera check failed: ' + x.message, 'cam bad'); } finally { if (id === runId) { busy--; if (hold) sim.hold = false; } }
}
function drawMatrix() {
  $('matrix').replaceChildren(...Object.entries(REQUIREMENTS).map(([k, q]) => { const d = latest[k], r = el('div', 'req'), s = d?.decision || 'idle'; r.append(el('b', '', `${k} ${q.title}`), el('span', 'state ' + s, s === 'idle' ? (k === 'R6' ? 'no contact' : 'not checked yet') : s), el('span', '', d ? `${d.vessel ? d.vessel + ': ' : ''}${d.observed}${d.expected ? ` (expected ${d.expected})` : ''}` : q.text)); return r; }));
}
function drawLedger() {
  const ids = [...new Set([...sim.protocol.setup.map((s) => s.vessel), ...sim.belief.mixes.keys()])].filter((v) => { const b = sim.belief.mixes.get(v); return (b && volumeOf(b) > 0.5) || sim.world.volume(v) > 0.5; }).slice(0, 16);
  const cell = (vol, rgb, off) => { const t = el('td', off ? 'off' : ''); if (vol == null) { t.textContent = '-'; return t; } const s = el('span', 'sw'); if (rgb) s.style.background = hex(rgb); else s.hidden = true; t.append(s, document.createTextNode(`${vol >= 1000 ? (vol / 1000).toFixed(2) + ' mL' : Math.round(vol) + ' uL'}${rgb ? ', ' + colorName(rgb) : ''}`)); return t; };
  const tip = sim.belief.tip ? [['Tip', sim.belief.tipVol, sim.belief.tipMix, sim.tip ? sim.tip.mix : null]] : [];
  const rows = ids.map((v) => { const b = sim.belief.mixes.get(v), m = sim.world.vessel(v).mix, bv = b ? volumeOf(b) : 0, tv = volumeOf(m), rb = b && bv > 0.5 ? colorOf(b, 1.76) : null, rt = tv > 0.5 ? colorOf(m, 1.76) : null, q = readings.get(v), w = SINGLE.has(sim.world.vessel(v).lab.type); const r = el('tr'); r.append(el('td', 'name', v), cell(bv, rb), cell(tv, rt, (!sim.pumping && Math.abs(bv - tv) > Math.max(25, 0.04 * bv)) || (rb && rt && colorName(rb) !== colorName(rt) && hex(rb) !== hex(rt) && Math.hypot(...rb.map((c, i) => c - rt[i])) > 0.15)), q ? cell(q.vol ?? null, q.rgb, q.bad) : el('td', '', w ? '-' : 'not read')); return r; });
  for (const [n, bv, , tm] of tip) { const r = el('tr'); r.append(el('td', 'name', n), cell(bv), tm ? cell(volumeOf(tm), volumeOf(tm) > 0.5 ? colorOf(tm, 1.76) : null, !sim.pumping && Math.abs(volumeOf(tm) - bv) > 10) : el('td', 'off', 'no tip attached'), el('td', '', latest.R3 ? latest.R3.observed : '-')); rows.unshift(r); }
  $('ledger').tBodies[0].replaceChildren(...rows);
}
// ---------------------------------------------------------------- frame loop
let last = 0, acc = 0, uiT = 0, boxT = 0, geo = [];
const COL = { tip_rack: '#ff9d2e', trough: '#16c0d8', tube_rack: '#ffffff', plate: '#9cd3ff', conical_tube: '#b08cff', tube_cap: '#4b7dff', vial: '#46e07c', liquid: '#ff5bd6', waste_chute: '#30363b', channel: '#ffe65c', tip: '#ff3d2e', loose_tip: '#ff3d2e', spill: '#00e5ff', foreign_object: '#ff3d2e' };
function orbitCam(w, h) { camera.updateMatrixWorld(); const e = camera.matrixWorld.elements, p = [e[12], e[13], e[14]]; return makeCamera({ pos: p, target: [p[0] - e[8], p[1] - e[9], p[2] - e[10]], up: [e[4], e[5], e[6]], fov: camera.fov, w, h }); }
function drawBoxes(now) {
  const o = $('overlay'), g = o.getContext('2d'); g.clearRect(0, 0, o.width, o.height); const G = $('showGeo').checked, D = $('showDet').checked; if (!G && !D) return;
  if (G && now - boxT > 120) { boxT = now; geo = labelScene(sim, orbitCam(o.width, o.height)); }
  if (D && vision && !busy) { busy++; const id = runId, img = capture(orbitCam(1280, 960)); vision.detect(img, 0.3).then((r) => { if (id === runId) { busy--; dets = r.dets; dirty = true; } }, () => busy--); }
  const k = o.height / 480, ox = (o.width - 640 * k) / 2, list = [...(G ? geo.map((b) => ({ ...b, dash: false })) : []), ...(D && dets ? dets.map((b) => ({ ...b, box: b.box.map((v, i) => v * k + (i % 2 ? 0 : ox)), dash: G })) : [])]; g.font = '600 12px Archivo, sans-serif'; g.lineWidth = 2;
  for (const b of list) { const [x0, y0, x1, y1] = b.box; g.strokeStyle = COL[b.cls]; g.setLineDash(b.dash ? [5, 4] : []); g.strokeRect(x0, y0, x1 - x0, y1 - y0); const t = b.cls.replace('_', ' ') + (b.conf ? ' ' + b.conf.toFixed(2) : ''), w = g.measureText(t).width + 6; if (x1 - x0 > 34 || ['tip', 'loose_tip', 'channel'].includes(b.cls)) { g.fillStyle = 'rgba(15,18,20,.78)'; g.fillRect(x0, Math.max(0, y0 - 15), w, 15); g.fillStyle = '#fff'; g.fillText(t, x0 + 3, Math.max(11, y0 - 4)); } }
}
function frame(now) {
  requestAnimationFrame(frame); if ($('view-twin').hidden) { last = 0; return; } const dt = last ? Math.min(0.1, (now - last) / 1000) : 0; last = now; controls.update();
  const moving = (playing && !sim.hold) || sim.physics?.active;
  if (moving) { acc += dt * (playing ? +$('speed').value : 1); let n = 0; while (acc >= 1 / 60 && n++ < 60) { acc -= 1 / 60; if (playing) sim.step(1 / 60); else sim.physicsStep(1 / 60); if (sim.hold) { acc = 0; break; } } dirty = true; }
  if (dirty || $('showDet').checked) { view.sync(); renderer.render(view.scene, camera); drawBoxes(now); dirty = false; }
  if (now - uiT > 200) { uiT = now; if (moving) drawLedger(); $('clock').textContent = `Run ${fmt(sim.t)}   Lab clock ${Math.floor(sim.clock / 3600)} h ${String(Math.floor((sim.clock % 3600) / 60)).padStart(2, '0')} min`; }
}
window.twin = { get sim() { return sim; }, get monitor() { return monitor; }, get vision() { return vision; } };
boot();
