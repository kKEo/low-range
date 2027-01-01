// How a drive over a lane is scored. Plain numbers and no drawing: the page, the server, the robots and the
// tools all count the same way.
//
// Time alone would reward flooring it: at full throttle the bench driver is quickest on 21 of the 23 lanes with
// an obstacle. Ten eggs on board change that. At 5 s an egg, no obstacle lane is best driven flat out.
// The trail of Pine forest is: ten eggs are 50 s at most, and on 640 m a crawl costs more. Whoever steers round what lies there has both, the speed and the eggs, and beats the bench driver, which does not.

export const EGGS = 10;
export const KNOCK = 1.5;      // g: a knock harder than this breaks an egg, and each further g another
export const PER_EGG = 5;      // seconds added for each broken egg

/** The result of a lane that was cleared, seconds: less is better. */
export const total = (time, eggs) => time + (EGGS - eggs) * PER_EGG;

/** Which of two attempts { cleared, total, along } is better? For sorting: the better one first. A lane that was cleared beats any that was not; those go by how far they got. */
export const better = (a, b) => (a.cleared !== b.cleared ? (a.cleared ? -1 : 1) : a.cleared ? a.total - b.total : b.along - a.along);

export const MEDALS = ['none', 'bronze', 'silver', 'gold'];
/**
 * The medal for an attempt, 0 to 3: bronze for clearing the lane, silver for all ten eggs, gold for beating the
 * bench driver. best: its result, null when it cannot clear the lane (then clearing it is gold), or undefined
 * when the lane was not measured (then there is no gold to be had).
 */
export function medal(a, best) {
  if (!a.cleared) return 0;
  if (best === null || a.total < best) return 3;
  return a.eggs === EGGS ? 2 : 1;
}

/** The result to beat, in words. best: as medal takes it. server: as game.server has it: on the dev server a lane can be measured, and the game server measures the tracks that are published. */
export const toBeat = (best, server) => (best === undefined ? (server === 'dev' ? 'No gold here yet: run "make gold" to measure this lab.' : `No gold here${server === 'game' ? ' yet: a track is measured for it once it is published' : ': this track was not measured for it'}. Silver is the most: all ten eggs whole.`)
  : best === null ? 'Gold: just clear it. The bench driver cannot.' : `Gold: under ${best.toFixed(1)} s`);

/** 12.3 s, or 12.3 s + 2 eggs (10 s) = 22.3 s. */
export const inWords = (a) => (a.eggs === EGGS ? `${a.time.toFixed(1)} s with all ten eggs` : `${a.time.toFixed(1)} s + ${EGGS - a.eggs} broken egg${EGGS - a.eggs === 1 ? '' : 's'} (${(EGGS - a.eggs) * PER_EGG} s) = ${a.total.toFixed(1)} s`);
