import { FLOOR2_STAIRS_ID } from '../../../core/decor/decor.service';
import { GridPoint, Placement } from './grid-types';
import { Occupancy, claims, nearestFree } from './placement';
import { FLOOR_MARGIN, GRID_COLS, GRID_ROWS } from './room-projection';

/**
 * The fixed doormat on the ground floor's front-left edge (v = GRID_ROWS). Walking out over it
 * takes the pet outside into the overworld; coming back in puts the pet just inside it.
 *
 * Units are grid cells, like the rest of grid/.
 */
export const HOUSE_EXIT = {
  /** Centre of the mat along the front-left edge. */
  u: GRID_COLS / 2,
  /** Which floor edge the mat sits on (the front-left edge). */
  v: GRID_ROWS,
  /** Half the mat's width along the edge (1 = two cells wide total). */
  halfWidth: 1,
  /** How far the mat reaches into the room (it overhangs the edge by the same amount). */
  depth: 1
} as const;

/** Whether `foot` is over the mat, measured along the front-left edge only. */
export function isAlongDoormat(foot: GridPoint): boolean {
  return Math.abs(foot.u - HOUSE_EXIT.u) <= HOUSE_EXIT.halfWidth;
}

/**
 * True when a step from `fromFoot` to `toFoot` walks out of the house over the doormat: it heads
 * towards the front-left edge and would cross the floor's edge margin while over the mat.
 */
export function exitWalkedInto(
  fromFoot: GridPoint,
  toFoot: GridPoint
): boolean {
  return (
    toFoot.v > fromFoot.v &&
    toFoot.v > HOUSE_EXIT.v - FLOOR_MARGIN &&
    isAlongDoormat(fromFoot) &&
    isAlongDoormat(toFoot)
  );
}

/** Where the pet stands when it comes back inside: centred on the mat's inner half. */
export function doormatArrival(): GridPoint {
  return { u: HOUSE_EXIT.u, v: HOUSE_EXIT.v - HOUSE_EXIT.depth / 2 };
}

/**
 * Occupancy keys (doubled midpoints, see placement.claims) for the cells and edges under the mat's
 * inner half, including the front-left edge itself, so no furniture or wall can be placed over it.
 */
export function doormatClaims(): string[] {
  const keys = new Set<string>();
  const u0 = 2 * (HOUSE_EXIT.u - HOUSE_EXIT.halfWidth);
  const u1 = 2 * (HOUSE_EXIT.u + HOUSE_EXIT.halfWidth);
  const v0 = 2 * (HOUSE_EXIT.v - HOUSE_EXIT.depth);
  const v1 = 2 * HOUSE_EXIT.v;
  // Every cell centre (odd, odd) and edge midpoint (one even coordinate) in [u0, u1] × [v0, v1].
  for (let u = u0; u <= u1; u++) {
    for (let v = v0; v <= v1; v++) {
      const onCorner = u % 2 === 0 && v % 2 === 0;
      if (onCorner) continue;
      // Side edges are left free for walls beside the mat; its back edge (v = v0), front edge
      // (v = v1) and everything inside it are reserved.
      if (u === u0 || u === u1) continue;
      keys.add(`${u},${v}`);
    }
  }
  return [...keys];
}

/** The mat's four corners in grid units, for drawing it as an iso diamond. */
export function doormatCorners(): GridPoint[] {
  const { u, v, halfWidth, depth } = HOUSE_EXIT;
  return [
    { u: u - halfWidth, v: v - depth },
    { u: u + halfWidth, v: v - depth },
    { u: u + halfWidth, v: v + depth },
    { u: u - halfWidth, v: v + depth }
  ];
}

/** How far (cells) furniture may be moved to get it off the doormat. */
const CLEAR_DOORMAT_RADIUS = 8;

/**
 * Moves any furniture or wall sitting on the doormat (placed before the mat existed) to the
 * nearest free spot, so the pet can always get outside. Rugs lie flat and stay put, and so do
 * the stairs, which have to line up with the floor above. Returns the new placements and how
 * many were moved; anything with nowhere to go is left where it is.
 */
export function clearDoormat(placements: readonly Placement[]): {
  placements: Placement[];
  moved: number;
} {
  const mat = new Set(doormatClaims());
  const result = [...placements];
  let moved = 0;
  result.forEach((placement, i) => {
    if (placement.decorId === FLOOR2_STAIRS_ID) return;
    if (!claims(placement).some(key => mat.has(key))) return;
    const others = new Occupancy(
      result.filter((_, j) => j !== i),
      { reservedKeys: mat }
    );
    const spot = nearestFree(placement, others, CLEAR_DOORMAT_RADIUS);
    if (spot) {
      result[i] = spot;
      moved++;
    }
  });
  return { placements: result, moved };
}
