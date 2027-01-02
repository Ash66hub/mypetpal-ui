/**
 * The beach's tide. It goes by the clock, so it's the same for every player and after a reload, and
 * anything can ask what it is without being told: the finds, the scene and the Tide Chart.
 */

export type Tide = 'low' | 'high';

/** How long the tide stays out, then in (ms). */
export const LOW_TIDE_MS = 90_000;
export const HIGH_TIDE_MS = 90_000;
const CYCLE_MS = LOW_TIDE_MS + HIGH_TIDE_MS;
/** How long the water takes to come in or go out once the tide turns (ms). */
export const TIDE_TURN_MS = 10_000;

/** How far into the cycle `now` is: low tide first, then high. */
function cycleTime(now: number): number {
  return ((now % CYCLE_MS) + CYCLE_MS) % CYCLE_MS;
}

export function tideAt(now: number): Tide {
  return cycleTime(now) < LOW_TIDE_MS ? 'low' : 'high';
}

/** How long until the tide turns (ms). */
export function msUntilTurn(now: number): number {
  const time = cycleTime(now);
  return time < LOW_TIDE_MS ? LOW_TIDE_MS - time : CYCLE_MS - time;
}

/**
 * How far in the water is, from 0 (all the way out) to 1 (all the way in). It starts moving as the
 * tide turns, and takes TIDE_TURN_MS to get there.
 */
export function waterLevel(now: number): number {
  const time = cycleTime(now);
  if (time < LOW_TIDE_MS) {
    return 1 - Math.min(1, time / TIDE_TURN_MS);
  }
  return Math.min(1, (time - LOW_TIDE_MS) / TIDE_TURN_MS);
}
