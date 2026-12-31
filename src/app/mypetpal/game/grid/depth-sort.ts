import { GridBox, GridPoint } from './grid-types';

/** Depth bands; everything standing in the room shares the OBJECTS band. */
export const DEPTH = {
  ROOM: -1,
  GRID: 0.002,
  RUG: 0.01,
  FOOTPRINT: 0.05,
  OBJECTS: 10,
  GHOST: 12
} as const;

const DEPTH_PER_UNIT = 0.01;

export function depthOf(key: number): number {
  return DEPTH.OBJECTS + key * DEPTH_PER_UNIT;
}

/**
 * Every part is a single cell or cell edge, and for those the sum of the midpoint's
 * coordinates is an exact back-to-front order in a 2:1 isometric view.
 */
export function boxKey([u0, v0, u1, v1]: GridBox): number {
  return (u0 + v0 + u1 + v1) / 2;
}

/** Is a point standing in front of (true) or behind (false) a box? */
export function isInFront({ u, v }: GridPoint, box: GridBox): boolean {
  const [u0, v0, u1, v1] = box;
  if (u <= u0 && v <= v1) return false;
  if (v <= v0 && u <= u1) return false;
  if (u >= u1 && v >= v0) return true;
  if (v >= v1 && u >= u0) return true;
  // Beside it: compare with the corner on that side.
  if (u > u1 && v < v0) return u + v >= u1 + v0;
  if (u < u0 && v > v1) return u + v >= u0 + v1;
  return u + v >= boxKey(box);
}

/**
 * A sort key for something standing at `foot`, between the parts it is in front of and those
 * it is behind. Only pass parts that overlap it on screen.
 */
export function standingKey(
  foot: GridPoint,
  nearby: ReadonlyArray<{ box: GridBox; key: number }>
): number {
  let after = -Infinity;
  let before = Infinity;
  for (const { box, key } of nearby) {
    if (isInFront(foot, box)) after = Math.max(after, key);
    else before = Math.min(before, key);
  }
  const natural = foot.u + foot.v;
  if (after < before) {
    if (natural > after && natural < before) return natural;
    if (after === -Infinity) return before - 0.01;
    if (before === Infinity) return after + 0.01;
    return (after + before) / 2;
  }
  // Only legacy overlaps can contradict each other; staying behind looks least wrong.
  return before - 0.01;
}
