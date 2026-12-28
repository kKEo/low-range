// The page's part: U, or its button on a touch screen, sounds the horn here and tells the others; theirs are heard from where their trucks are.

/** Two notes, a little rough, as a truck's horn is. loud: 0 .. 1. */
function honk(ctx, out, loud) {
  const t = ctx.currentTime, gain = ctx.createGain(), soft = ctx.createBiquadFilter();
  soft.type = 'lowpass'; soft.frequency.value = 1800;
  gain.gain.setValueAtTime(0, t); gain.gain.linearRampToValueAtTime(0.5 * loud, t + 0.02); gain.gain.setValueAtTime(0.5 * loud, t + 0.45); gain.gain.linearRampToValueAtTime(0, t + 0.55);
  soft.connect(gain); gain.connect(out);
  for (const hz of [311, 392]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz; o.connect(soft); o.start(t); o.stop(t + 0.6); }
}

export default (game) => {
  let last = -1;
  game.key('KeyU', () => {
    const now = performance.now() / 1000;
    if (now - last < 0.6) return;
    last = now;
    game.play((ctx, out) => honk(ctx, out, 1));
    if (!game.net.send({ honk: true })) game.toast('Only you can hear this: there is no line to the server. Start it with "make dev", then reload the page.', 4);
  }, { label: 'Horn' });
  return {
    message(m) {
      const there = game.others.at(m.from), c = game.vehicle.chassis;
      const far = there ? Math.hypot(there.x - c.px, there.z - c.pz) : 0;
      game.play((ctx, out) => honk(ctx, out, 1 / (1 + far / 25)));
      game.toast(`${m.name} honks${far > 15 ? `, ${far.toFixed(0)} m away` : ''}.`, 2);
    },
  };
};
