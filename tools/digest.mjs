// A fingerprint of everything a vehicle carries from one step to the next: the three bodies, the wheels, the
// tyre tread, the contact bristles and the driveline. Two runs that give the same fingerprint drove the same,
// to the last bit. It reads the fields by name on purpose, so it does not depend on Vehicle.getState.
const BODY = ['px', 'py', 'pz', 'qx', 'qy', 'qz', 'qw', 'vx', 'vy', 'vz', 'wx', 'wy', 'wz'];
const WHEEL = ['omega', 'angle', 'dx', 'dy', 'psi', 'absK'];

let f64 = new Float64Array(512), u8 = new Uint8Array(f64.buffer);

export function digest(v) {
  const need = BODY.length * (1 + v.axles.length) + WHEEL.length * v.wheels.length + v.hullB.length + v.axles.reduce((n, a) => n + a.bristle.length, 0) + v.drive.w.length + v.drive.lam.length + 16;
  if (f64.length < need) { f64 = new Float64Array(need * 2); u8 = new Uint8Array(f64.buffer); }
  let n = 0;
  const body = (b) => { for (const k of BODY) f64[n++] = b[k]; };
  body(v.chassis);
  for (const a of v.axles) { body(a.body); for (const x of a.bristle) f64[n++] = x; }
  for (const w of v.wheels) for (const k of WHEEL) f64[n++] = w[k];
  for (const x of v.hullB) f64[n++] = x;
  const d = v.drive;
  for (const x of d.w) f64[n++] = x;
  for (const x of d.lam) f64[n++] = x;
  f64[n++] = d.gear; f64[n++] = d.lockup; f64[n++] = d.idleI; f64[n++] = v.throttle; f64[n++] = v.brake; f64[n++] = v.steer;
  // Two 32-bit FNV-1a sums with different seeds, over the bytes of the numbers.
  let a = 0x811c9dc5, b = 0x01000193;
  for (let i = 0, e = n * 8; i < e; i++) { a = Math.imul(a ^ u8[i], 0x01000193); b = Math.imul(b ^ u8[i], 0x85ebca6b) + 0x9e3779b9 | 0; }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
