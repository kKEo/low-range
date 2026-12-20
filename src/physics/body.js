// Rigid body with a diagonal inertia tensor in its own frame.
// Frame convention used everywhere in the simulator (right-handed, Y up):
//   +X = left, +Y = up, +Z = forward.
// World vector = R * local vector, R is cached in r00..r22 (row, column).
// All maths is on plain numbers: the physics runs at 1 kHz and must not allocate.

export class Body {
  constructor(mass, ix, iy, iz) {
    this.m = mass; this.im = 1 / mass;
    this.ix = ix; this.iy = iy; this.iz = iz;
    this.px = 0; this.py = 0; this.pz = 0;
    this.qx = 0; this.qy = 0; this.qz = 0; this.qw = 1;
    this.vx = 0; this.vy = 0; this.vz = 0;
    this.wx = 0; this.wy = 0; this.wz = 0;
    this.fx = 0; this.fy = 0; this.fz = 0;
    this.tx = 0; this.ty = 0; this.tz = 0;
    this.r00 = 1; this.r01 = 0; this.r02 = 0;
    this.r10 = 0; this.r11 = 1; this.r12 = 0;
    this.r20 = 0; this.r21 = 0; this.r22 = 1;
  }

  updateR() {
    const x = this.qx, y = this.qy, z = this.qz, w = this.qw;
    const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
    this.r00 = 1 - 2 * (yy + zz); this.r01 = 2 * (xy - wz); this.r02 = 2 * (xz + wy);
    this.r10 = 2 * (xy + wz); this.r11 = 1 - 2 * (xx + zz); this.r12 = 2 * (yz - wx);
    this.r20 = 2 * (xz - wy); this.r21 = 2 * (yz + wx); this.r22 = 1 - 2 * (xx + yy);
  }

  /** Set orientation from three orthonormal world axes (left, up, forward). */
  setBasis(lx, ly, lz, ux, uy, uz, fx, fy, fz) {
    const m00 = lx, m01 = ux, m02 = fx, m10 = ly, m11 = uy, m12 = fy, m20 = lz, m21 = uz, m22 = fz;
    const tr = m00 + m11 + m22;
    let x, y, z, w;
    if (tr > 0) {
      const s = Math.sqrt(tr + 1) * 2; w = 0.25 * s; x = (m21 - m12) / s; y = (m02 - m20) / s; z = (m10 - m01) / s;
    } else if (m00 > m11 && m00 > m22) {
      const s = Math.sqrt(1 + m00 - m11 - m22) * 2; w = (m21 - m12) / s; x = 0.25 * s; y = (m01 + m10) / s; z = (m02 + m20) / s;
    } else if (m11 > m22) {
      const s = Math.sqrt(1 + m11 - m00 - m22) * 2; w = (m02 - m20) / s; x = (m01 + m10) / s; y = 0.25 * s; z = (m12 + m21) / s;
    } else {
      const s = Math.sqrt(1 + m22 - m00 - m11) * 2; w = (m10 - m01) / s; x = (m02 + m20) / s; y = (m12 + m21) / s; z = 0.25 * s;
    }
    const n = 1 / Math.hypot(x, y, z, w);
    this.qx = x * n; this.qy = y * n; this.qz = z * n; this.qw = w * n;
    this.updateR();
  }

  toWorld(lx, ly, lz, o) {
    o[0] = this.px + this.r00 * lx + this.r01 * ly + this.r02 * lz;
    o[1] = this.py + this.r10 * lx + this.r11 * ly + this.r12 * lz;
    o[2] = this.pz + this.r20 * lx + this.r21 * ly + this.r22 * lz;
    return o;
  }

  velAt(x, y, z, o) {
    const rx = x - this.px, ry = y - this.py, rz = z - this.pz;
    o[0] = this.vx + this.wy * rz - this.wz * ry;
    o[1] = this.vy + this.wz * rx - this.wx * rz;
    o[2] = this.vz + this.wx * ry - this.wy * rx;
    return o;
  }

  addForceAt(fx, fy, fz, x, y, z) {
    this.fx += fx; this.fy += fy; this.fz += fz;
    const rx = x - this.px, ry = y - this.py, rz = z - this.pz;
    this.tx += ry * fz - rz * fy;
    this.ty += rz * fx - rx * fz;
    this.tz += rx * fy - ry * fx;
  }

  addTorque(tx, ty, tz) { this.tx += tx; this.ty += ty; this.tz += tz; }

  clearForces(g) {
    this.fx = 0; this.fy = -this.m * g; this.fz = 0;
    this.tx = 0; this.ty = 0; this.tz = 0;
  }

  /** Semi-implicit (symplectic) Euler step, with the gyroscopic term of Euler's equations. */
  integrate(dt) {
    this.vx += this.fx * this.im * dt; this.vy += this.fy * this.im * dt; this.vz += this.fz * this.im * dt;
    this.px += this.vx * dt; this.py += this.vy * dt; this.pz += this.vz * dt;

    const r00 = this.r00, r01 = this.r01, r02 = this.r02, r10 = this.r10, r11 = this.r11, r12 = this.r12, r20 = this.r20, r21 = this.r21, r22 = this.r22;
    let bx = r00 * this.wx + r10 * this.wy + r20 * this.wz;
    let by = r01 * this.wx + r11 * this.wy + r21 * this.wz;
    let bz = r02 * this.wx + r12 * this.wy + r22 * this.wz;
    const tbx = r00 * this.tx + r10 * this.ty + r20 * this.tz;
    const tby = r01 * this.tx + r11 * this.ty + r21 * this.tz;
    const tbz = r02 * this.tx + r12 * this.ty + r22 * this.tz;
    const hx = this.ix * bx, hy = this.iy * by, hz = this.iz * bz;
    const ax = (tbx - (by * hz - bz * hy)) / this.ix;
    const ay = (tby - (bz * hx - bx * hz)) / this.iy;
    const az = (tbz - (bx * hy - by * hx)) / this.iz;
    bx += ax * dt; by += ay * dt; bz += az * dt;
    const wx = this.wx = r00 * bx + r01 * by + r02 * bz;
    const wy = this.wy = r10 * bx + r11 * by + r12 * bz;
    const wz = this.wz = r20 * bx + r21 * by + r22 * bz;

    const h = 0.5 * dt, qx = this.qx, qy = this.qy, qz = this.qz, qw = this.qw;
    let nx = qx + h * (wx * qw + wy * qz - wz * qy);
    let ny = qy + h * (wy * qw + wz * qx - wx * qz);
    let nz = qz + h * (wz * qw + wx * qy - wy * qx);
    let nw = qw + h * (-wx * qx - wy * qy - wz * qz);
    const n = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
    this.qx = nx * n; this.qy = ny * n; this.qz = nz * n; this.qw = nw * n;
    this.updateR();
  }

  stop() { this.vx = this.vy = this.vz = 0; this.wx = this.wy = this.wz = 0; }
}
