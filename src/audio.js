// Synthesised sound: a V8 engine, tyre roar, wind and scraping.
// Browsers only allow audio after a press on the page, so start() is called from the Drive button, or from the first
// key or touch at the wheel when a load went straight there (main.js).
//
// The engine is not a tone. One looped buffer holds a whole engine cycle (two turns of the crank) with its
// eight exhaust pulses, and is played faster or slower with the revs. In a cross-plane V8 the two banks do
// not fire alternately (left, right, right, left, right, left, left, right), and each bank has its own pipe,
// so the pulses arrive in an uneven pattern. That unevenness is the burble: it puts energy below the firing
// frequency. Fixed filters after the buffer stand in for the exhaust and the body, so the boom stays in the
// bass whatever the revs.

const CYCLE = 8192;                                           // samples in one engine cycle
const BANK = [0, 1, 1, 0, 1, 0, 0, 1];                        // firing order 1-8-4-3-6-5-7-2: 0 left bank, 1 right
const TRIM = [1, 0.94, 1.05, 0.97, 1.02, 0.91, 1.04, 0.96];   // no two cylinders are quite alike
const VOLUME = 0.4;

function engineCycle(ctx) {
  const buf = ctx.createBuffer(2, CYCLE, ctx.sampleRate), L = buf.getChannelData(0), R = buf.getChannelData(1);
  for (let c = 0; c < 8; c++) {
    const right = BANK[c] === 1;
    // The right bank is heard through a longer pipe: later, duller and much quieter. The stronger this
    // imbalance, the more of the sound sits at 1.5 and 2.5 times crank speed, well below the firing frequency.
    const width = right ? 100 : 60, amp = TRIM[c] * (right ? 0.42 : 1);
    const at = c * CYCLE / 8 + (right ? 160 : 0);
    for (let n = 0; n < 900; n++) {
      const x = n / width, p = amp * x * Math.exp(1 - x), i = (at + n) % CYCLE;   // sharp rise, slower fall
      L[i] += p * (right ? 0.5 : 1); R[i] += p * (right ? 1 : 0.5);
    }
  }
  // Rumble: the body and exhaust answer loudest at 1, 1.5, 2 and 2.5 times crank speed, which keeps the
  // note deep when the firing frequency itself climbs past 200 Hz at high revs.
  for (const [order, level, phase] of [[1, 0.03, 0.4], [1.5, 0.08, 1.9], [2, 0.09, 0.9], [2.5, 0.07, 2.7]]) {
    for (let i = 0; i < CYCLE; i++) { const v = level * Math.sin(2 * Math.PI * order * 2 * i / CYCLE + phase); L[i] += v; R[i] += v; }
  }
  for (const ch of [L, R]) { let mean = 0; for (const v of ch) mean += v; mean /= CYCLE; for (let i = 0; i < CYCLE; i++) ch[i] -= mean; }
  return buf;
}

export class Sound {
  constructor() { this.ctx = null; this.muted = false; this.parked = false; this.live = false; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.build(new AC());
    this.live = true;
  }

  /** Build the sound graph on any audio context (a live one, or an offline one for measuring). */
  build(ctx) {
    this.ctx = ctx;
    this.master = ctx.createGain(); this.master.gain.value = this.muted || this.parked ? 0 : VOLUME; this.master.connect(ctx.destination);   // it may be built while the truck is parked: see quiet
    const filter = (type, freq, q, gain = 0) => { const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q; f.gain.value = gain; return f; };

    this.cycle = ctx.createBufferSource(); this.cycle.buffer = engineCycle(ctx); this.cycle.loop = true;
    this.cycleLen = CYCLE / ctx.sampleRate;
    this.engGain = ctx.createGain(); this.engGain.gain.value = 0.1;

    // Growl: the pulses driven into soft clipping, then the exhaust boom and a low-pass that opens with throttle.
    const drive = ctx.createGain(); drive.gain.value = 2.2;
    const shaper = ctx.createWaveShaper(), curve = new Float32Array(512);
    for (let i = 0; i < 512; i++) curve[i] = Math.tanh(1.8 * (i / 256 - 1));
    shaper.curve = curve;
    this.engLp = filter('lowpass', 420, 0.8);
    this.cycle.connect(drive); drive.connect(shaper);
    shaper.connect(filter('highpass', 30, 0.7)).connect(filter('peaking', 75, 1.0, 7)).connect(filter('peaking', 150, 1.0, 4)).connect(this.engLp).connect(this.engGain);
    // Thump: the clean bottom end of the same pulses, kept out of the clipper.
    const thump = ctx.createGain(); thump.gain.value = 1.2;
    this.cycle.connect(filter('lowpass', 110, 0.7)).connect(thump).connect(this.engGain);
    this.engGain.connect(this.master);
    this.cycle.start();

    // One looped noise buffer feeds three filters.
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buf; this.hitAt = 0;
    const noise = ctx.createBufferSource(); noise.buffer = buf; noise.loop = true; noise.start();
    const band = (type, freq, q) => { const f = filter(type, freq, q), g = ctx.createGain(); g.gain.value = 0; noise.connect(f); f.connect(g); g.connect(this.master); return { f, g }; };
    this.tyre = band('bandpass', 700, 0.7); this.wind = band('lowpass', 420, 0.5); this.scrape = band('highpass', 1800, 0.8);
  }

  /** One short burst of the noise through a filter: type, frequency and Q of it, how loud, for how many seconds, and how far the frequency falls. */
  _burst(type, freq, q, gain, seconds, falls = 1) {
    const ctx = this.ctx, t = ctx.currentTime, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = this.noise; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(freq, t); f.frequency.exponentialRampToValueAtTime(freq * falls, t + seconds);
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
    s.connect(f).connect(g).connect(this.master); s.start(t, Math.random() * 1.5, seconds + 0.02);
  }
  get _silent() { return !this.ctx || this.muted || this.parked || (this.live && this.ctx.state !== 'running'); }

  /** A hit that did damage. hard: 0 .. 1. Hits that follow each other at once are one. */
  hit(hard) {
    if (this._silent || this.ctx.currentTime - this.hitAt < 0.12) return;
    this.hitAt = this.ctx.currentTime; const k = Math.min(1, Math.max(0, hard));
    this._burst('lowpass', 190, 1.2, 0.9 + 1.6 * k, 0.16 + 0.12 * k, 0.35); this._burst('bandpass', 900, 1.5, 0.15 + 0.5 * k, 0.09, 0.6);
  }
  /** A part breaks: a crack, and metal that rings after it. */
  snap() {
    if (this._silent) return;
    const ctx = this.ctx, t = ctx.currentTime; this._burst('highpass', 2200, 0.7, 0.9, 0.07); this._burst('lowpass', 260, 1, 2.2, 0.3, 0.4);
    for (const [freq, gain, seconds] of [[412, 0.20, 0.5], [687, 0.14, 0.42], [1130, 0.10, 0.3], [1790, 0.06, 0.2]]) {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = freq; g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + seconds);
      o.connect(g).connect(this.master); o.start(t); o.stop(t + seconds + 0.02);
    }
  }

  toggle() { this.muted = !this.muted; this._level(); return this.muted; }

  /** Fade everything out (true) or back in (false): the truck is parked while the terrain is edited. */
  quiet(on) { this.parked = on; this._level(); }

  _level() { if (this.master) this.master.gain.setTargetAtTime(this.muted || this.parked ? 0 : VOLUME, this.ctx.currentTime, 0.06); }

  /** rpm, throttle 0..1, speed m/s, slide m/s summed over wheels, rough 0..1 (loose ground), scrape 0..1. */
  update(rpm, throttle, speed, slide, rough, scrape) {
    const ctx = this.ctx;
    if (!ctx || (this.live && ctx.state !== 'running')) return;
    const t = ctx.currentTime;
    this.cycle.playbackRate.setTargetAtTime(rpm / 120 * this.cycleLen, t, 0.03);   // one cycle every two revolutions
    this.engLp.frequency.setTargetAtTime(240 + rpm * 0.06 + throttle * 800, t, 0.05);
    this.engGain.gain.setTargetAtTime(0.085 + 0.17 * throttle, t, 0.05);
    const v = Math.abs(speed);
    this.tyre.g.gain.setTargetAtTime(Math.min(0.3, v * 0.004 * (0.4 + rough) + slide * 0.02), t, 0.08);
    this.tyre.f.frequency.setTargetAtTime(500 + v * 25 + slide * 60, t, 0.1);
    this.wind.g.gain.setTargetAtTime(Math.min(0.25, v * v * 0.00018), t, 0.2);
    this.scrape.g.gain.setTargetAtTime(Math.min(0.35, scrape), t, 0.04);
  }
}
