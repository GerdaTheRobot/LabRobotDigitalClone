// Composes demo-video frames: main view, monitoring camera with detections, and the three accounts of the run.
import * as THREE from 'three';
import { Sim } from '../core/sim.js';
import { PROTOCOLS } from '../core/protocols.js';
import { REQUIREMENTS } from '../core/faults.js';
import { makeCamera, cameraFor, CAMERAS } from '../core/geometry.js';
import { volumeOf, colorOf, hex } from '../core/liquids.js';
import { Monitor, robotView } from '../vision/monitor.js';
const W = 1280, H = 720, MW = 850;
const COL = { tip_rack: '#ff9d2e', trough: '#16c0d8', tube_rack: '#ffffff', plate: '#9cd3ff', conical_tube: '#b08cff', tube_cap: '#4b7dff', vial: '#46e07c', liquid: '#ff5bd6', waste_chute: '#30363b', channel: '#ffe65c', tip: '#ff3d2e', loose_tip: '#ff3d2e', spill: '#00e5ff', foreign_object: '#ff3d2e' };
export class Recorder {
  constructor({ view, renderCam, vision, thresholds }, { protocol, faults = [], speed = 3, stop = false, orbit = 0.25, onCollision = 'halt', watch = ['Vial1', 'Vial2', 'Vial3', 'Vial5'], title, main }) {
    Object.assign(this, { view, renderCam, vision, speed, stop, orbit, watch, title, main });
    this.p = PROTOCOLS[protocol](); this.sim = new Sim(this.p, { faults, onCollision }); this.mon = new Monitor(vision, this.p, thresholds); view.setLook({}); view.attach(this.sim);
    this.c = document.createElement('canvas'); this.c.width = W; this.c.height = H; this.g = this.c.getContext('2d'); this.latest = {}; this.said = ['ready', '']; this.freeze = 0; this.show = null; this.queue = []; this.frameN = 0; this.tail = 0; this.reads = {};
    this.sim.on((e) => { if (e.type === 'ok' || e.type === 'finish') this.said = [e.msg, e.type]; if (e.truth && e.type !== 'tip_binned') this.truth = [e.msg, this.frameN]; if (e.type === 'collision') this.latest.R6 = { decision: 'discrepancy', observed: e.msg }; if (['checkpoint', 'tipcheck'].includes(e.type)) this.queue.push([e, robotView(this.sim)]); });
  }
  capture = (n) => { const s = this.renderCam(cameraFor(n, 1280, 960)), c = document.createElement('canvas'); c.width = 1280; c.height = 960; c.getContext('2d').drawImage(s, 0, 0); return c; };
  /** Returns a JPEG, or null when the video is over. */
  async next() {
    if (this.freeze > 0) this.freeze--; else if (['done', 'halted'].includes(this.sim.status)) { if (++this.tail > 75) return null; this.sim.physicsStep(1 / 25); } else for (let i = 0; i < this.speed * 2 && !this.queue.length; i++) this.sim.step(1 / 50);
    for (const [e, r] of this.queue.splice(0)) {
      const res = await this.mon[e.type](e, r, this.capture), D = e.type === 'checkpoint' ? res.decisions : [res], bad = D.find((d) => d.decision === 'discrepancy');
      for (const d of D) { if (this.latest[d.req]?.decision !== 'discrepancy' || d.decision === 'discrepancy') this.latest[d.req] = d; if (d.vol != null) this.reads[d.vessel] = { ...this.reads[d.vessel], vol: d.vol, bad: d.decision !== 'match' }; if (d.got) this.reads[d.vessel] = { ...this.reads[d.vessel], rgb: d.got }; }
      if (e.type === 'checkpoint') { const cam = bad?.camera || 'side'; this.show = { cam, dets: res.views[cam].dets, img: res.views[cam].img, bad, until: this.frameN + 60, label: e.msg }; this.freeze = 45; }
      else if (bad) { const v = res.views.at(-1); this.show = { cam: v.cam, dets: v.dets, img: v.img, bad: res, until: this.frameN + 110, label: 'Tip check' }; this.freeze = 60; }
      if (bad && this.stop) this.sim.halt('Stopped by the camera check');
    }
    this.draw(); this.frameN++; return this.c.toDataURL('image/jpeg', 0.9).split(',')[1];
  }
  text(t, x, y, w, size, weight = 400, color = '#14181b', max = 3) { const g = this.g; g.font = `${weight} ${size}px "Liberation Sans", Arial, sans-serif`; g.fillStyle = color; let line = '', n = 0; for (const q of String(t).split(' ')) { if (g.measureText(line + q).width > w && line) { g.fillText(line, x, y + n * size * 1.28); line = ''; if (++n >= max) return n; } line += q + ' '; } g.fillText(line, x, y + n * size * 1.28); return n + 1; }
  draw() {
    const g = this.g, s = this.sim, a = Math.sin(this.frameN / 170) * this.orbit, c = CAMERAS.oblique, t = this.main?.target || [285, 125, 150], b = this.main?.pos || c.pos, d = [b[0] - t[0], b[2] - t[2]], k = this.main ? 1 : 1.22;
    const cam = makeCamera({ pos: [t[0] + k * (d[0] * Math.cos(a) - d[1] * Math.sin(a)), t[1] + k * (b[1] - t[1]), t[2] + k * (d[0] * Math.sin(a) + d[1] * Math.cos(a))], target: t, fov: 33, w: MW, h: 560 });
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.drawImage(this.renderCam(cam), 0, 0);
    // monitoring camera
    const X = MW + 16, w = W - X - 16, h = (w * 3) / 4, live = !(this.show && this.frameN < this.show.until), sh = this.show;
    if (live) g.drawImage(this.renderCam(cameraFor('side', 640, 480)), X, 44, w, h); else g.drawImage(sh.img, X, 44, w, h);
    this.text(live ? 'Vial close-up camera' : `${CAMERAS[sh.cam].label} camera, ${sh.label}`, X, 30, w, 17, 700);
    if (!live) { const q = w / 640; g.lineWidth = 2; for (const o of sh.dets) if (o.conf > 0.35) { g.strokeStyle = COL[o.cls]; const [x0, y0, x1, y1] = o.box; g.strokeRect(X + x0 * q, 44 + y0 * q, (x1 - x0) * q, (y1 - y0) * q); } if (sh.bad?.box) { const [x0, y0, x1, y1] = sh.bad.box; g.lineWidth = 5; g.strokeStyle = '#e02b10'; g.strokeRect(X + x0 * q - 4, 44 + y0 * q - 4, (x1 - x0) * q + 8, (y1 - y0) * q + 8); } }
    // requirement states
    let y = 44 + h + 30; for (const [id, r] of Object.entries(REQUIREMENTS)) { const L = this.latest[id], st = L?.decision; g.fillStyle = st === 'match' ? '#157a43' : st === 'discrepancy' ? '#c8280f' : st ? '#8a5a00' : '#c4cbd0'; g.fillRect(X, y - 13, 14, 14); this.text(`${id} ${r.title}`, X + 24, y, 160, 16, 700); if (st) this.text(st === 'match' ? 'match' : st, X + 190, y, 190, 16, st === 'match' ? 400 : 700, g.fillStyle = st === 'match' ? '#157a43' : '#c8280f'); y += 25; }
    y += 2; const bad = Object.values(this.latest).find((q) => q.decision === 'discrepancy'); if (bad) this.text(`${bad.vessel ? bad.vessel + ': ' : ''}${bad.observed}${bad.expected ? ', expected ' + bad.expected : ''}`, X, y + 2, w, 15, 700, '#c8280f', 2);
    // three accounts
    y = 588; this.text(this.title, 16, y + 4, 400, 21, 700); this.text('Robot reports: ' + this.said[0], 16, y + 34, 400, 16, 400, this.said[1] === 'finish' ? '#157a43' : '#14181b', 2);
    if (this.truth) this.text('Really happened: ' + this.truth[0], 16, y + 78, 400, 16, 700, '#c8280f', 2);
    const cx = [440, 530, 635, 740]; ['', 'Believed', 'True', 'Camera, last check'].forEach((q, i) => this.text(q, cx[i], y, 160, 15, 700, '#555e65'));
    this.watch.forEach((v, i) => { const yy = y + 23 + i * 23, B = s.belief.mixes.get(v), M = s.world.vessel(v).mix, R = this.reads[v], cell = (x, vol, rgb, off) => { if (rgb) { g.fillStyle = hex(rgb); g.beginPath(); g.arc(x + 7, yy - 5, 7, 0, 7); g.fill(); g.strokeStyle = '#99a2a8'; g.lineWidth = 1; g.stroke(); } this.text(vol == null ? '-' : (vol / 1000).toFixed(2) + ' mL', x + 20, yy, 90, 15, off ? 700 : 400, off ? '#c8280f' : '#14181b', 1); }; const bv = B ? volumeOf(B) : 0, tv = volumeOf(M); this.text(v, cx[0], yy, 90, 15, 700); cell(cx[1], bv, bv > 1 && colorOf(B)); cell(cx[2], tv, tv > 1 && colorOf(M), !s.pumping && Math.abs(tv - bv) > Math.max(40, 0.04 * bv)); cell(cx[3], R?.vol, R?.rgb, R?.bad); });
    this.text(`Run ${Math.floor(s.t / 60)}:${String(Math.floor(s.t % 60)).padStart(2, '0')}   Lab clock ${Math.floor(s.clock / 3600)} h ${String(Math.floor((s.clock % 3600) / 60)).padStart(2, '0')} min${s.warp > 1 ? '   waiting' : ''}   ${this.speed}x`, 440, 709, 400, 14, 400, '#555e65'); void THREE;
  }
}
