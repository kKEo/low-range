// How a robot takes a lane: as the lab itself says (slow, usually in low range with the differentials locked), or in
// high range at one steady speed. The measuring tool tries them all, and the robot drivers use what it found.
export const PACES = ['own', 5, 8, 12, 18, 25, 35, 250];
const OWN = { mode: '4L', locks: true, aired: false, throttle: 0.5, cap: 8, seconds: 60 };

/** The set-up and driving for a start: { mode, locks, aired, throttle, cap (km/h), seconds }. */
export const paceOf = (zone, pace) => (pace === 'own' ? { ...OWN, ...zone.run } : { mode: '4H', locks: false, aired: false, throttle: pace <= 12 ? 0.7 : 1, cap: pace, seconds: 60 });
