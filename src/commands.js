// Driver commands: everything a driver does to a truck, as plain data.
//
// A command is { step, car, type, ... }: `car` is the vehicle's place in the world's list, `step` the fixed
// step it takes effect at (see World.send, which fills both in). The keyboard, the gamepad, the bench driver,
// a replay and, later, the network all drive the truck through these, so what one of them can do, all can.
//
//   { type: 'drive', fwd, back, steer, hand, dt }   the pedals (0 .. 1), the wheel (-1 .. 1, left positive) and
//                                                   the handbrake, held for dt seconds (a frame)
//   { type: 'transfer', value: '2H' | '4H' | '4L' }
//   { type: 'lock', axle: 'front' | 'rear', value: true | false }
//   { type: 'air', value: true | false }            true: tyres aired down
//   { type: 'abs', value: true | false }
//   (a vehicle takes these four only as far as it is fitted for them: see "features" in its spec)
//   { type: 'gearbox', value: 'manual' | 'auto' }
//   { type: 'shift', value: 1 | -1 }                manual gearbox: one gear up or down, through R, N, 1 ..
//   { type: 'recover' }                             back on its wheels, where it is or as near as it can stand, and
//                                                   repaired: it is held for the seconds that takes (v.recovery.wait)
//
// Commands set a value; they never toggle. Sent twice, or late, a command still means the same.
// The world adds two of its own, which also touch its rules: 'start' and 'place' (see world.js).

import { TRANSFER } from './physics/drivetrain.js';

export const REFUSED = {
  UNKNOWN: 'unknown',            // not a command, or a value it cannot take
  NOT_FITTED: 'not-fitted',      // this vehicle does not have it: that transfer position, locker, ABS or air-down
  TOO_FAST: 'too-fast',          // low range is engaged and left at a crawl only
  AUTOMATIC: 'automatic',        // shifting by hand needs the manual gearbox
  ROLLING_BACK: 'rolling-back',  // stop before leaving reverse
  ROLLING: 'rolling',            // stop before selecting reverse
  RECOVERING: 'recovering',      // it is being recovered already, and that goes no faster
  MOD: 'mod',                    // a game mod does not allow it just now; World.said has its words for the driver
};

/**
 * Carry out one command on a vehicle. Returns null when it was done, or one of REFUSED when the truck would
 * not take it; the caller puts that into words for the driver.
 */
export function applyCommand(v, cmd) {
  const d = v.drive, fit = v.cfg.features;
  switch (cmd.type) {
    case 'drive': v.applyDriver(cmd.fwd, cmd.back, cmd.steer, cmd.hand, cmd.dt); return null;
    case 'transfer': {
      const next = TRANSFER.indexOf(cmd.value);
      if (next < 0) return REFUSED.UNKNOWN;
      if (!fit.transfer.includes(cmd.value)) return REFUSED.NOT_FITTED;
      if (next === d.transfer) return null;
      if ((next === 2 || d.transfer === 2) && Math.abs(v.speed) > 2.2) return REFUSED.TOO_FAST;
      d.transfer = next;
      return null;
    }
    case 'lock':
      if (cmd.axle !== 'front' && cmd.axle !== 'rear') return REFUSED.UNKNOWN;
      if (cmd.value && !fit.lockers.includes(cmd.axle)) return REFUSED.NOT_FITTED;
      if (cmd.axle === 'front') d.lockF = !!cmd.value; else d.lockR = !!cmd.value;
      return null;
    case 'air': if (cmd.value && !fit.airDown) return REFUSED.NOT_FITTED; v.aired = !!cmd.value; return null;
    case 'abs': if (cmd.value && !fit.abs) return REFUSED.NOT_FITTED; v.abs = !!cmd.value; return null;
    case 'gearbox':
      if (cmd.value !== 'manual' && cmd.value !== 'auto') return REFUSED.UNKNOWN;
      d.manual = cmd.value === 'manual';
      if (!d.manual && d.gear === 0) d.select(1);
      return null;
    case 'shift':
      if (!d.manual) return REFUSED.AUTOMATIC;
      if (cmd.value === 1) { if (d.gear === -1 && v.speed < -1) return REFUSED.ROLLING_BACK; d.select(d.gear + 1); return null; }
      if (cmd.value === -1) { if (d.gear === 0 && v.speed > 1) return REFUSED.ROLLING; d.select(d.gear - 1); return null; }
      return REFUSED.UNKNOWN;
    case 'recover': return v.recover() ? null : REFUSED.RECOVERING;
    default: return REFUSED.UNKNOWN;
  }
}
