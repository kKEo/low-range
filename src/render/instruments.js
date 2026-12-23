// The dials, lamps and read-outs on the truck's own dashboard, painted onto two panels: speed and revs with the gear, the
// transfer case and the warning lamps between them before the driver, roll and pitch with the differential locks in the
// middle. They show the same numbers as the instruments on the page. Only the truck you sit in has them.

import * as THREE from '../../vendor/three.module.js';
import { TRANSFER } from '../physics/drivetrain.js';
import { steerOf } from './movers.js';

const DEG = 180 / Math.PI, INK = '#f1ead2', DIM = '#8f8a76', AMBER = '#ffb321', RED = '#ff4b2b', GREEN = '#63d471', BLUE = '#58a6ff', FACE = '#0d0e0e';
const FONT = '"Saira Condensed", "Arial Narrow", sans-serif';
const SIZE = { dials_main: [0.474, 0.158, 1200, 400], dials_centre: [0.396, 0.144, 990, 360] };   // width and height in metres, then in dots
const FROM = 0.75 * Math.PI, SWEEP = 1.5 * Math.PI;   // a dial runs clockwise from lower left to lower right
const TOP_SPEED = 160;

function dialFace(g, x, y, r, max, step, small, label, red = Infinity, scale = 1) {
  g.save(); g.translate(x, y);
  g.fillStyle = FACE; g.beginPath(); g.arc(0, 0, r, 0, 7); g.fill();
  g.strokeStyle = '#4d4b43'; g.lineWidth = 5; g.stroke();
  if (red < max) { g.strokeStyle = RED; g.lineWidth = 11; g.beginPath(); g.arc(0, 0, r - 14, FROM + SWEEP * red / max, FROM + SWEEP); g.stroke(); }
  for (let v = 0; v <= max + 1e-6; v += small) {
    const a = FROM + SWEEP * v / max, big = Math.abs(v / step - Math.round(v / step)) < 1e-6, c = Math.cos(a), s = Math.sin(a);
    g.strokeStyle = v >= red ? RED : INK; g.lineWidth = big ? 5 : 2.5; g.beginPath(); g.moveTo(c * (r - 9), s * (r - 9)); g.lineTo(c * (r - (big ? 30 : 21)), s * (r - (big ? 30 : 21))); g.stroke();
    if (big) { g.fillStyle = v >= red ? RED : INK; g.font = `700 ${Math.round(r * 0.19)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(Math.round(v * scale)), c * (r - 54), s * (r - 54)); }
  }
  g.fillStyle = DIM; g.font = `600 ${Math.round(r * 0.135)}px ${FONT}`; g.fillText(label, 0, r * 0.38);
  g.restore();
}
function needle(g, x, y, r, share, colour = '#ff7a2a') {
  g.save(); g.translate(x, y); g.rotate(FROM + SWEEP * Math.max(0, Math.min(1.02, share)));
  g.fillStyle = colour; g.beginPath(); g.moveTo(-r * 0.18, -5); g.lineTo(r - 24, -2); g.lineTo(r - 24, 2); g.lineTo(-r * 0.18, 5); g.fill();
  g.fillStyle = '#26262a'; g.beginPath(); g.arc(0, 0, r * 0.11, 0, 7); g.fill(); g.restore();
}
/** A lamp: a word that lights up. */
function lamp(g, x, y, w, h, text, on, colour) {
  g.fillStyle = on ? colour : '#1b1b19'; g.fillRect(x, y, w, h);
  g.fillStyle = on ? '#14120c' : '#55524a'; g.font = `700 ${Math.round(h * 0.62)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x + w / 2, y + h / 2 + 2);
}

export class Instruments {
  /** find(name): the node a panel goes on. Panels without a node are left out; `fitted` says whether there are any. */
  constructor(vehicle, find) {
    this.v = vehicle; this.panels = []; this.last = -1;
    for (const [name, [w, h, pw, ph]] of Object.entries(SIZE)) {
      const node = find(name);
      if (!node) continue;
      const sheet = () => Object.assign(document.createElement('canvas'), { width: pw, height: ph }), canvas = sheet(), face = sheet();
      this[name === 'dials_main' ? '_mainFace' : '_centreFace'](face.getContext('2d'), pw, ph);
      const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.55, roughness: 0.5 }));
      node.add(mesh); this.panels.push({ name, canvas, face, map, key: '' });
    }
  }
  get fitted() { return this.panels.length > 0; }

  _mainFace(g, w, h) {
    g.fillStyle = '#141413'; g.fillRect(0, 0, w, h);
    dialFace(g, 205, 200, 190, TOP_SPEED, 20, 10, 'km/h');
    const limit = this.v.cfg.engine.limit, max = Math.ceil((limit + 600) / 1000) * 1000;
    this.maxRev = max; dialFace(g, w - 205, 200, 190, max, 1000, 250, 'x 1000 rpm', limit, 0.001);
  }
  _centreFace(g, w, h) {
    g.fillStyle = '#141413'; g.fillRect(0, 0, w, h);
    for (const x of [165, 495]) {
      g.save(); g.translate(x, 170); g.fillStyle = FACE; g.beginPath(); g.arc(0, 0, 150, 0, 7); g.fill(); g.strokeStyle = '#4d4b43'; g.lineWidth = 5; g.stroke();
      for (let a = -45; a <= 45; a += 5) for (const s of [0, Math.PI]) { const t = a / DEG + s, big = a % 15 === 0, k = Math.abs(a) >= (x < 300 ? 30 : 35); g.strokeStyle = k ? RED : INK; g.lineWidth = big ? 4 : 2; g.beginPath(); g.moveTo(Math.cos(t) * 142, Math.sin(t) * 142); g.lineTo(Math.cos(t) * (big ? 122 : 131), Math.sin(t) * (big ? 122 : 131)); g.stroke(); }
      g.restore();
    }
  }

  /** Paint what has changed since the last time. */
  update() {
    const v = this.v, d = v.drive, fit = v.cfg.features;
    for (const p of this.panels) {
      const main = p.name === 'dials_main';
      const key = main ? [Math.round(Math.abs(v.kmh) * 2), Math.round(d.rpm / 12), d.gearLabel, d.transfer, d.manual, v.hold, v.handbrake > 0.05, v.brake > 0.05, v.abs, v.aired, d.lockup > 0.5, d.lockF, d.lockR].join() : [Math.round(v.roll * DEG * 2), Math.round(v.pitch * DEG * 2), d.lockF, d.lockR, d.transfer, Math.round(steerOf(v) * DEG)].join();
      if (key === p.key) continue;
      p.key = key;
      const g = p.canvas.getContext('2d'), w = p.canvas.width; g.drawImage(p.face, 0, 0);
      if (main) this._main(g, w, v, d, fit); else this._centre(g, v, d, fit);
      p.map.needsUpdate = true;
    }
  }

  _main(g, w, v, d, fit) {
    needle(g, 205, 200, 190, Math.abs(v.kmh) / TOP_SPEED); needle(g, w - 205, 200, 190, d.rpm / this.maxRev);
    const cx = w / 2;
    g.fillStyle = '#0a1210'; g.fillRect(cx - 170, 14, 340, 190);
    g.textBaseline = 'middle'; g.textAlign = 'center';
    g.fillStyle = d.manual ? AMBER : INK; g.font = `700 150px ${FONT}`; g.fillText(d.gearLabel, cx - 92, 108);
    g.fillStyle = d.transfer === 2 ? AMBER : INK; g.font = `700 74px ${FONT}`; g.fillText(TRANSFER[d.transfer], cx + 78, 66);
    g.fillStyle = DIM; g.font = `600 32px ${FONT}`; g.fillText(d.manual ? 'MANUAL' : 'AUTO', cx + 78, 124);
    g.fillStyle = v.aired ? AMBER : INK; g.fillText(fit.airDown ? `${v.aired ? fit.airDown.low : fit.airDown.road} BAR` : '', cx + 78, 168);
    const lamps = [['BRAKE', v.hold || v.handbrake > 0.05 || v.brake > 0.05, RED], ['ABS', v.abs && d.transfer !== 2, GREEN], ['LOCK-UP', d.lockup > 0.5, BLUE], ['TYRES', v.aired, AMBER], ['FRONT DIFF', d.lockF, AMBER], ['REAR DIFF', d.lockR, AMBER]];
    lamps.forEach(([t, on, c], i) => lamp(g, cx - 170 + (i % 2) * 174, 216 + Math.floor(i / 2) * 58, 166, 50, t, on, c));
  }

  _centre(g, v, d, fit) {
    const dial = (x, angle, warn, label, draw) => {
      const hot = Math.abs(angle) * DEG > warn;
      g.save(); g.translate(x, 170); g.save(); g.rotate(angle); g.strokeStyle = g.fillStyle = hot ? RED : INK; g.lineWidth = 5; g.lineJoin = 'round'; draw(62);
      g.beginPath(); g.moveTo(-138, 0); g.lineTo(-104, 0); g.moveTo(104, 0); g.lineTo(138, 0); g.stroke(); g.restore();
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = hot ? RED : INK; g.font = `700 40px ${FONT}`; g.fillText(`${Math.round(Math.abs(angle) * DEG)}°`, 0, 98); g.fillStyle = DIM; g.font = `600 30px ${FONT}`; g.fillText(label, 0, -100); g.restore();
    };
    dial(165, v.roll, 30, 'ROLL', (s) => { g.strokeRect(-s * 0.62, -s * 0.9, s * 1.24, s * 0.55); g.strokeRect(-s * 0.8, -s * 0.35, s * 1.6, s * 0.55); g.fillRect(-s * 0.95, s * 0.12, s * 0.34, s * 0.62); g.fillRect(s * 0.61, s * 0.12, s * 0.34, s * 0.62); });
    dial(495, -v.pitch, 35, 'PITCH', (s) => { g.beginPath(); g.moveTo(-s * 1.2, s * 0.2); g.lineTo(-s * 1.2, -s * 0.75); g.lineTo(s * 0.1, -s * 0.75); g.lineTo(s * 0.35, -s * 0.3); g.lineTo(s * 1.2, -s * 0.25); g.lineTo(s * 1.2, s * 0.2); g.closePath(); g.stroke(); for (const x of [-0.72, 0.72]) { g.beginPath(); g.arc(x * s, s * 0.42, s * 0.36, 0, 7); g.fill(); } });
    // The driveline: which shafts are driven, which differentials are locked, and where the front wheels point.
    const x = 822, y0 = 74, y1 = 286, four = d.transfer !== 0, line = (a, b, c, e, on) => { g.strokeStyle = on ? INK : '#4a4840'; g.lineWidth = 7; g.beginPath(); g.moveTo(a, b); g.lineTo(c, e); g.stroke(); };
    line(x - 88, y0, x + 88, y0, four); line(x, y0, x, 180, four); line(x - 88, y1, x + 88, y1, true); line(x, 180, x, y1, true);
    for (const [y, on, has] of [[y0, d.lockF, fit.lockers.includes('front')], [y1, d.lockR, fit.lockers.includes('rear')]]) { g.fillStyle = on ? AMBER : FACE; g.strokeStyle = on ? AMBER : has ? INK : '#4a4840'; g.lineWidth = 5; g.beginPath(); g.arc(x, y, 21, 0, 7); g.fill(); g.stroke(); if (on) { g.fillStyle = '#14120c'; g.font = `700 28px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('L', x, y + 2); } }
    for (const s of [-1, 1]) for (const [y, a] of [[y0, -steerOf(v)], [y1, 0]]) { g.save(); g.translate(x + s * 100, y); g.rotate(a); g.fillStyle = '#c9c2a8'; g.fillRect(-13, -36, 26, 72); g.restore(); }
    g.fillStyle = d.transfer === 2 ? AMBER : INK; g.fillRect(x - 42, 156, 84, 48); g.fillStyle = '#14120c'; g.font = `700 40px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(TRANSFER[d.transfer], x, 182);
  }
}
