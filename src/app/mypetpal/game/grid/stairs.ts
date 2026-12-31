import { FLOOR2_STAIRS_ID } from '../../../core/decor/decor.service';
import { PET_RADIUS, isWallBetween } from './collision';
import { DECOR_SPECS } from './decor-manifest';
import { GridBox, GridPoint, Placement, Rotation } from './grid-types';
import { offsetBox, viewOf } from './placement';
import { GRID_COLS, GRID_ROWS } from './room-projection';

/** Unit grid vector from the bottom step (Floor 1 entry) toward the top landing (Floor 2 entry). */
const CLIMB: Record<Rotation, GridPoint> = {
  SE: { u: 0, v: -1 },
  SW: { u: 1, v: 0 },
  NW: { u: 0, v: 1 },
  NE: { u: -1, v: 0 }
};

const HEAD_ON = 0.45;

export { CLIMB as STAIRS_CLIMB };

export function isStairsId(decorId: string): boolean {
  return decorId === FLOOR2_STAIRS_ID;
}

/** The cell centre directly outside the stairs' open end on `floor` (1 = bottom step, 2 = top landing). */
export function stairsEntryPoint(stairs: Placement, floor: 1 | 2): GridPoint {
  const sign = floor === 1 ? -1 : 1;
  const climb = CLIMB[stairs.rotation];
  return {
    u: stairs.u + 1.5 * sign * climb.u,
    v: stairs.v + 1.5 * sign * climb.v
  };
}

/** Whether both the stairs footprint and its Floor 1 & Floor 2 entry landings lie inside the room. */
export function stairsEndsFitInRoom(stairs: Placement): boolean {
  return ([1, 2] as const).every(floor => {
    const entry = stairsEntryPoint(stairs, floor);
    return (
      entry.u - 0.5 >= 0 &&
      entry.v - 0.5 >= 0 &&
      entry.u + 0.5 <= GRID_COLS &&
      entry.v + 0.5 <= GRID_ROWS
    );
  });
}

/**
 * Extra occupancy keys (doubled midpoints) claimed by the stairs' open entry cell and threshold
 * edge on `floor`, keeping walkways clear of furniture and walls.
 */
export function stairsWalkwayClaims(stairs: Placement, floor: 1 | 2): string[] {
  const sign = floor === 1 ? -1 : 1;
  const climb = CLIMB[stairs.rotation];
  const cell = stairsEntryPoint(stairs, floor);
  const edge = {
    u: stairs.u + sign * climb.u,
    v: stairs.v + sign * climb.v
  };
  return [`${cell.u * 2},${cell.v * 2}`, `${edge.u * 2},${edge.v * 2}`];
}

function footprintBox(stairs: Placement): GridBox {
  const [cols, rows] = viewOf(stairs.decorId, stairs.rotation).span;
  return offsetBox([-cols / 2, -rows / 2, cols / 2, rows / 2], stairs);
}

/** True when `foot` is inside or immediately at the open threshold of the stairs on `floor`. */
export function isNearStairsEntry(
  stairs: Placement,
  floor: 1 | 2,
  foot: GridPoint,
  margin = 0.22
): boolean {
  const [a, b, c, d] = footprintBox(stairs);
  const sign = floor === 1 ? -1 : 1;
  const climb = CLIMB[stairs.rotation];
  const dirU = sign * climb.u;
  const dirV = sign * climb.v;
  if (dirU !== 0) {
    const edgeU = dirU < 0 ? a : c;
    return (
      Math.abs(foot.u - edgeU) <= PET_RADIUS + margin &&
      foot.v >= b - PET_RADIUS - margin &&
      foot.v <= d + PET_RADIUS + margin
    );
  }
  const edgeV = dirV < 0 ? b : d;
  return (
    Math.abs(foot.v - edgeV) <= PET_RADIUS + margin &&
    foot.u >= a - PET_RADIUS - margin &&
    foot.u <= c + PET_RADIUS + margin
  );
}

/**
 * True when the step `from -> to` walks into the open entrance of the stairs (Floor 1 bottom step
 * or Floor 2 stairwell top landing), without hitting a wall or nearer obstacle first.
 */
export function stairsWalkedInto(
  stairs: Placement,
  floor: 1 | 2,
  placements: readonly Placement[],
  from: GridPoint,
  to: GridPoint
): boolean {
  const du = to.u - from.u;
  const dv = to.v - from.v;
  const len = Math.hypot(du, dv);
  if (len < 1e-6) return false;

  const climb = CLIMB[stairs.rotation];
  const into =
    floor === 1 ? climb : { u: -climb.u, v: -climb.v };
  const heading = (du * into.u + dv * into.v) / len;
  if (heading < HEAD_ON) return false;

  const [rawA, rawB, rawC, rawD] = footprintBox(stairs);
  const [a, b, c, d]: GridBox = [
    rawA - PET_RADIUS,
    rawB - PET_RADIUS,
    rawC + PET_RADIUS,
    rawD + PET_RADIUS
  ];

  let tHit: number | null = null;
  if (into.u === 1 && from.u <= a + 1e-6 && du > 0) {
    const t = Math.max(0, (a - from.u) / du);
    const vAt = from.v + dv * t;
    if (t <= 1 && vAt >= b && vAt <= d) tHit = t;
  } else if (into.u === -1 && from.u >= c - 1e-6 && du < 0) {
    const t = Math.max(0, (c - from.u) / du);
    const vAt = from.v + dv * t;
    if (t <= 1 && vAt >= b && vAt <= d) tHit = t;
  } else if (into.v === 1 && from.v <= b + 1e-6 && dv > 0) {
    const t = Math.max(0, (b - from.v) / dv);
    const uAt = from.u + du * t;
    if (t <= 1 && uAt >= a && uAt <= c) tHit = t;
  } else if (into.v === -1 && from.v >= d - 1e-6 && dv < 0) {
    const t = Math.max(0, (d - from.v) / dv);
    const uAt = from.u + du * t;
    if (t <= 1 && uAt >= a && uAt <= c) tHit = t;
  }
  if (tHit === null) return false;

  const threshold = { u: from.u + du * tHit, v: from.v + dv * tHit };
  if (isWallBetween(placements, from, stairs)) return false;

  for (const other of placements) {
    const spec = DECOR_SPECS[other.decorId];
    if (!spec || other.decorId === stairs.decorId || spec.flat || other.decorId === 'w11') {
      continue;
    }
    for (const box of viewOf(other.decorId, other.rotation).solid) {
      const [oa, ob, oc, od] = offsetBox(box, other);
      if (
        threshold.u > oa - PET_RADIUS &&
        threshold.u < oc + PET_RADIUS &&
        threshold.v > ob - PET_RADIUS &&
        threshold.v < od + PET_RADIUS
      ) {
        return false;
      }
    }
  }
  return true;
}
