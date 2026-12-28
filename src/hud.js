// Instruments: tachometer tape, speed and gear, attitude (roll and pitch), and a driveline diagram
// that shows which wheels have load and grip and which differentials are locked.

import { SURFACES, FLUIDS } from './surfaces.js';
import { TRANSFER } from './physics/drivetrain.js';

const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
const DEG = 180 / Math.PI;

function fit(canvas) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
  const g = canvas.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
  return [g, w, h];
}

const _g = new Float64Array(3);
/** What the dash says a wheel is on or in. Under water it is how deep the ground is there, or what lies on it: in murky water nothing else tells. ground: what the wheel is driven on (see physics/ground.js). */
export function underWheel(wl, ground) {
  if (wl.contact && wl.mud > 0.005) return `mud ${Math.max(1, Math.round(wl.mud * 100))} cm`;
  const F = FLUIDS[wl.fluid], level = F && (F.covers ? wl.level : ground.poolLevel?.(wl.cx, wl.cz));   // a mud pit is seen, and tells no depth, unless a pool stands over it
  if (F && level >= wl.level) { ground.probe(wl.cx, wl.cz, _g); const deep = level - _g[0]; if (deep > 0.005) return `${F.name.toLowerCase()} ${Math.round(deep * 100)} cm`; }
  return wl.contact ? `${SURFACES[wl.surf].name.toLowerCase()}${wl.rut > 0.15 ? ' rut' : ''}` : '';
}

export class Hud {
  constructor() {
    const $ = (id) => document.getElementById(id);
    this.el = { speed: $('speed'), gear: $('gear'), mode: $('mode'), tach: $('tach'), att: $('attitude'), drv: $('driveline'), toast: $('toast'), zone: $('zone'), flags: $('flags'), rpm: $('rpm') };
    this.col = { bone: css('--bone'), khaki: css('--khaki'), amber: css('--amber'), signal: css('--signal'), moss: css('--moss'), soot: css('--soot') };
    this.font = { mono: css('--mono'), body: css('--body') };
    this.toastT = 0; this.next = null; this.slow = 0;
    this.wording = (text) => text;   // the page may put a message into other words (see main.js, touch)
  }

  toast(text, seconds = 3.2) { this.el.toast.textContent = this.wording(text); this.el.toast.classList.add('on'); this.toastT = seconds; this.next = null; }
  /** Say this once the message that shows has had its time, unless another one came meanwhile. */
  then(text, seconds = 3.2) { this.next = [text, seconds]; }
  zone(name) { if (this.el.zone.textContent !== name) this.el.zone.textContent = name; }

  update(v, dt) {
    const d = v.drive, e = this.el;
    if (this.toastT > 0 && (this.toastT -= dt) <= 0) { if (this.next) this.toast(...this.next); else e.toast.classList.remove('on'); }
    const kmh = String(Math.round(Math.abs(v.kmh)));
    if (e.speed.textContent !== kmh) e.speed.textContent = kmh;
    const gear = d.gearLabel;
    if (e.gear.textContent !== gear) e.gear.textContent = gear;
    e.gear.classList.toggle('manual', d.manual);
    const mode = TRANSFER[d.transfer];
    if (e.mode.textContent !== mode) { e.mode.textContent = mode; e.mode.classList.toggle('low', d.transfer === 2); }
    this._tach(d.rpm, v.cfg.engine.limit);
    if ((this.slow += dt) < 0.05) return;
    this.slow = 0;
    e.rpm.textContent = String(Math.round(d.rpm / 10) * 10);
    const flags = [[v.hold, 'HOLD'], [d.lockup > 0.5, 'LOCK-UP'], [v.abs && d.transfer !== 2, 'ABS'], [v.aired, `${v.cfg.features.airDown ? v.cfg.features.airDown.low : ''} BAR`], [d.manual, 'MANUAL']];
    const on = flags.filter((f) => f[0]).map((f) => f[1]), key = on.join('|');
    if (this.flagKey !== key) {
      this.flagKey = key;
      e.flags.replaceChildren(...on.map((text) => { const s = document.createElement('span'); s.textContent = text; return s; }));
    }
    this._attitude(v);
    this._driveline(v);
  }

  // A gauge that is not on screen (narrow window, or the terrain editor is open) has no size: skip it.
  _tach(rpm, limit) {
    if (!this.el.tach.clientWidth) return;
    const [g, w, h] = fit(this.el.tach), c = this.col, n = 28, gap = 3, sw = (w - gap * (n - 1)) / n;
    for (let i = 0; i < n; i++) {
      const at = i * 250, lit = rpm > at + 60, red = at >= limit - 150;
      g.fillStyle = red ? c.signal : c.amber;
      g.globalAlpha = lit ? 1 : red ? 0.3 : 0.16;
      const bh = (h - 12) * (0.55 + 0.45 * i / n);
      g.fillRect(i * (sw + gap), h - 12 - bh, sw, bh);
    }
    g.globalAlpha = 1; g.fillStyle = c.khaki; g.font = `9px ${this.font.mono}`; g.textAlign = 'center';
    for (let k = 1; k <= 6; k++) g.fillText(String(k), (k * 4 + 0.5) * (sw + gap) - gap / 2 - sw / 2, h - 1);
  }

  _attitude(v) {
    if (!this.el.att.clientWidth) return;
    const [g, w, h] = fit(this.el.att), c = this.col, r = Math.min(w / 4 - 10, h / 2 - 16);
    const dial = (cx, angle, warn, label, draw) => {
      const hot = Math.abs(angle) * DEG > warn, cy = h / 2 - 6;
      g.save(); g.translate(cx, cy);
      g.strokeStyle = c.khaki; g.lineWidth = 1; g.globalAlpha = 0.6;
      g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
      for (let a = -45; a <= 45; a += 15) {   // scale on both flanks
        for (const s of [0, Math.PI]) { const t = a / DEG + s; g.beginPath(); g.moveTo(Math.cos(t) * (r - (a % 45 ? 4 : 7)), Math.sin(t) * (r - (a % 45 ? 4 : 7))); g.lineTo(Math.cos(t) * r, Math.sin(t) * r); g.stroke(); }
      }
      g.globalAlpha = 1; g.rotate(angle);
      g.strokeStyle = g.fillStyle = hot ? c.signal : c.bone; g.lineWidth = 1.6; g.lineJoin = 'round';
      draw(r * 0.62);
      g.beginPath(); g.moveTo(-r + 9, 0); g.lineTo(-r * 0.72, 0); g.moveTo(r * 0.72, 0); g.lineTo(r - 9, 0); g.stroke();
      g.restore();
      g.fillStyle = hot ? c.signal : c.bone; g.font = `13px ${this.font.mono}`; g.textAlign = 'center';
      g.fillText(`${Math.round(Math.abs(angle) * DEG)}°`, cx, h - 4);
      g.fillStyle = c.khaki; g.font = `10px ${this.font.body}`; g.fillText(label, cx, 10);
    };
    dial(w / 4, v.roll, 30, 'ROLL', (s) => {   // seen from behind
      g.strokeRect(-s * 0.62, -s * 0.9, s * 1.24, s * 0.55); g.strokeRect(-s * 0.8, -s * 0.35, s * 1.6, s * 0.55);
      g.fillRect(-s * 0.95, s * 0.12, s * 0.34, s * 0.62); g.fillRect(s * 0.61, s * 0.12, s * 0.34, s * 0.62);
      g.beginPath(); g.moveTo(-s * 0.6, s * 0.42); g.lineTo(s * 0.6, s * 0.42); g.stroke();
    });
    dial(w * 3 / 4, -v.pitch, 35, 'PITCH', (s) => {   // seen from the left, nose to the right
      g.beginPath(); g.moveTo(-s * 1.2, s * 0.2); g.lineTo(-s * 1.2, -s * 0.75); g.lineTo(s * 0.1, -s * 0.75); g.lineTo(s * 0.35, -s * 0.3); g.lineTo(s * 1.2, -s * 0.25); g.lineTo(s * 1.2, s * 0.2); g.closePath(); g.stroke();
      for (const x of [-0.72, 0.72]) { g.beginPath(); g.arc(x * s, s * 0.42, s * 0.36, 0, Math.PI * 2); g.fill(); }
    });
  }

  _driveline(v) {
    if (!this.el.drv.clientWidth) return;
    const [g, w, h] = fit(this.el.drv), c = this.col, d = v.drive;
    const cx = w / 2, top = 30, bot = h - 34, half = 26, ww = 17, wh = 36;
    const four = d.transfer !== 0;
    g.lineWidth = 3; g.lineCap = 'round';
    const line = (x1, y1, x2, y2, on) => { g.strokeStyle = on ? c.bone : c.khaki; g.globalAlpha = on ? 0.9 : 0.3; g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke(); g.globalAlpha = 1; };
    const mid = (top + bot) / 2 + 8;
    line(cx - half, top, cx + half, top, four); line(cx - half, bot, cx + half, bot, true);
    line(cx, top, cx, mid, four); line(cx, mid, cx, bot, true);
    const diff = (y, locked, on) => {
      g.fillStyle = locked ? c.amber : c.soot; g.strokeStyle = locked ? c.amber : on ? c.bone : c.khaki; g.lineWidth = 2;
      g.beginPath(); g.arc(cx, y, 8, 0, Math.PI * 2); g.fill(); g.stroke();
      if (locked) { g.strokeStyle = c.soot; g.beginPath(); g.moveTo(cx - 3.5, y - 3.5); g.lineTo(cx + 3.5, y + 3.5); g.moveTo(cx + 3.5, y - 3.5); g.lineTo(cx - 3.5, y + 3.5); g.stroke(); }
      g.lineWidth = 3;
    };
    diff(top, d.lockF, four); diff(bot, d.lockR, true);
    g.fillStyle = d.transfer === 2 ? c.amber : c.bone; g.fillRect(cx - 15, mid - 9, 30, 18);
    g.fillStyle = c.soot; g.font = `700 11px ${this.font.mono}`; g.textAlign = 'center'; g.fillText(TRANSFER[d.transfer], cx, mid + 4);

    const R = v.cfg.tire.radius;
    v.wheels.forEach((wl, i) => {
      const x = cx + (wl.side > 0 ? -1 : 1) * (half + ww / 2 + 2), y = i < 2 ? top : bot;
      const spin = Math.abs(wl.omega * R - wl.vLong);
      const col = !wl.contact ? null : wl.slide > 2.5 || spin > 4 ? c.signal : wl.slide > 0.6 || spin > 1.2 ? c.amber : c.moss;
      g.save(); g.translate(x, y); if (i < 2) g.rotate(-wl.steer);
      g.lineWidth = 1.5; g.strokeStyle = col || c.khaki;
      if (col) { g.fillStyle = col; g.globalAlpha = 0.25 + 0.75 * Math.min(1, wl.N / 9000); g.fillRect(-ww / 2, -wh / 2, ww, wh); g.globalAlpha = 1; }
      else g.setLineDash([3, 3]);
      g.strokeRect(-ww / 2, -wh / 2, ww, wh);
      g.restore();
      g.fillStyle = col ? c.bone : c.khaki; g.font = `10px ${this.font.mono}`; g.textAlign = wl.side > 0 ? 'right' : 'left';
      const tx = x + (wl.side > 0 ? -ww / 2 - 6 : ww / 2 + 6);
      g.fillText(wl.contact ? `${(wl.N / 1000).toFixed(1)}` : 'air', tx, y - 2);
      g.fillStyle = c.khaki; g.fillText(underWheel(wl, v.terrain), tx, y + 10, w / 2 - half - ww - 12);   // squeezed when it is wider than what is left beside the wheel
    });
    g.fillStyle = c.khaki; g.font = `10px ${this.font.body}`; g.textAlign = 'center';
    g.fillText('LOAD kN · GRIP', cx, 10);
  }
}
