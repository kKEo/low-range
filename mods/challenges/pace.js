// How a robot takes a lane: as the lab itself says (slow, usually in low range with the differentials locked), or in
// high range at one steady speed. The measuring tool tries them all, and the robot drivers use what it found.
export const PACES = ['own', 5, 8, 12, 18, 25, 35, 250];
/** Along a road it tries every whole speed that a robot may take there: which eggs a log breaks hangs on the speed, by more than what lies between the seven above. */
export const ROAD_PACES = [...new Set([...PACES, ...Array.from({ length: 41 }, (_, i) => 8 + i)])];
/** The speed of a robot along a road, km/h: up to a fifth more or less than `about`, and one that was measured. chance: 0 to 1. */
export const roadSpeed = (about, chance) => Math.max(8, Math.min(48, Math.round(about * (0.8 + chance * 0.4))));
const OWN = { mode: '4L', locks: true, aired: false, throttle: 0.5, cap: 8, seconds: 60 };

/** The set-up and driving for a start: { mode, locks, aired, throttle, cap (km/h), seconds }. */
export const paceOf = (zone, pace) => (pace === 'own' ? { ...OWN, ...zone.run } : { mode: '4H', locks: false, aired: false, throttle: pace <= 12 ? 0.7 : 1, cap: pace, seconds: 60 });
