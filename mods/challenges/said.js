// Whether the results to beat that gold.js keeps for a lab were measured on the lanes as they are now. The tool that measures them (measure.mjs) and the page ask here, so
// that no driver is offered a result from another ground or from a lane of another width.
import { lanesOf } from '../../src/lanes.js';
import { groundHash } from '../../src/together.js';

/**
 * What the lanes of a lab say of themselves, in one line: how wide they are, and how long the road is that they follow. The result to beat goes by both, and neither is in the
 * fingerprint of the ground. undefined for a lab whose lanes say nothing: they are as the ground makes them.
 */
export function saidOf(terrain, lanes = lanesOf(terrain)) {
  const said = [];
  for (const { index, name, side, length } of lanes) {
    const z = terrain.zones[index], own = [...(z.side !== null ? [`${side} m to either side`] : []), ...(z.follow ? [`${length.toFixed(1)} m of road`] : [])];
    if (own.length) said.push(`${name}: ${own.join(', ')}`);
  }
  return said.length ? said.join('; ') : undefined;
}

/** Do the results `was`, a lab's entry in gold.js, belong to this ground and these lanes? */
export const stands = (was, terrain, lanes) => was.ground === groundHash(terrain) && was.said === saidOf(terrain, lanes);

/** The results the game server measured on a track that was published (track.js), as they came with it; null for a track without. */
export const sent = (lab) => { const own = lab?.mods?.challenges; return own && typeof own.ground === 'string' && own.lanes && typeof own.lanes === 'object' ? own : null; };
