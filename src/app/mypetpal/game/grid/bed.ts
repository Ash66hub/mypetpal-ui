import { BED_SPECS, DECOR_SPECS } from './decor-manifest';
import {
  OPEN_DOORWAY,
  PET_RADIUS,
  isStandable,
  isWallBetween
} from './collision';
import { GridBox, GridPoint, Placement } from './grid-types';
import { offsetBox, viewOf } from './placement';
import { toWorld } from './room-projection';

/*
 * A pet is asleep when it "stands" exactly on a pillow, which is somewhere it can't walk to.
 * That position already syncs to visitors and is already saved, so sleep needs nothing else
 * from the API.
 */
const ON_PILLOW = 0.02;
/** How squarely a step must head into a bed: about 60° either side of straight on. */
const HEAD_ON = 0.5;
/** How far from the bed a pet gets out, in cells. */
const STEP_OUT = 0.4;

export function isBed(decorId: string): boolean {
  return Object.prototype.hasOwnProperty.call(BED_SPECS, decorId);
}

export function pillowSpots(bed: Placement): GridPoint[] {
  return BED_SPECS[bed.decorId].views[bed.rotation].pillows.map(([u, v]) => ({
    u: bed.u + u,
    v: bed.v + v
  }));
}

export function headSpot(
  bed: Placement,
  pillow: number
): { x: number; y: number } {
  const centre = toWorld(bed);
  const [x, y] = BED_SPECS[bed.decorId].views[bed.rotation].heads[pillow];
  return { x: centre.x + x, y: centre.y + y };
}

/** The bed and pillow a pet at `foot` is asleep on, if it is. */
export function findPillow<T extends { placement: Placement }>(
  entries: readonly T[],
  foot: GridPoint
): { bed: T; pillow: number } | null {
  for (const entry of entries) {
    if (!isBed(entry.placement.decorId)) continue;
    const pillow = pillowSpots(entry.placement).findIndex(
      spot => Math.abs(spot.u - foot.u) + Math.abs(spot.v - foot.v) < ON_PILLOW
    );
    if (pillow >= 0) return { bed: entry, pillow };
  }
  return null;
}

function footprint(placement: Placement): GridBox {
  const [cols, rows] = viewOf(placement.decorId, placement.rotation).span;
  return offsetBox([-cols / 2, -rows / 2, cols / 2, rows / 2], placement);
}

function inflate([a, b, c, d]: GridBox): GridBox {
  return [a - PET_RADIUS, b - PET_RADIUS, c + PET_RADIUS, d + PET_RADIUS];
}

/** Where a step enters a box from outside, and how squarely it hits that side. */
function entry(
  [a, b, c, d]: GridBox,
  from: GridPoint,
  to: GridPoint
): { at: number; squarely: number } | null {
  if (from.u > a && from.u < c && from.v > b && from.v < d) return null; // already inside
  const du = to.u - from.u;
  const dv = to.v - from.v;
  let enter = -Infinity;
  let leave = Infinity;
  let facing = 0;
  for (const [start, delta, low, high] of [
    [from.u, du, a, c],
    [from.v, dv, b, d]
  ]) {
    if (delta === 0) {
      if (start <= low || start >= high) return null;
      continue;
    }
    const first = Math.min((low - start) / delta, (high - start) / delta);
    if (first > enter) {
      enter = first;
      facing = Math.abs(delta);
    }
    leave = Math.min(
      leave,
      Math.max((low - start) / delta, (high - start) / delta)
    );
  }
  if (enter >= leave || enter > 1 || enter < -1e-6) return null;
  return { at: enter, squarely: facing / Math.hypot(du, dv) };
}

function centreOf(bed: Placement): GridPoint {
  return { u: bed.u, v: bed.v };
}

/**
 * The bed a step walks into. Brushing along its side doesn't count, nor does walking into
 * something in front of it, or into a wall it stands against (open doorways `w11` are passable).
 */
export function bedWalkedInto<T extends { placement: Placement }>(
  entries: readonly T[],
  from: GridPoint,
  to: GridPoint
): T | null {
  let found: { bed: T; at: number } | null = null;
  for (const candidate of entries) {
    if (!isBed(candidate.placement.decorId)) continue;
    for (const box of viewOf(
      candidate.placement.decorId,
      candidate.placement.rotation
    ).solid) {
      const hit = entry(inflate(offsetBox(box, candidate.placement)), from, to);
      if (hit && hit.squarely >= HEAD_ON && (!found || hit.at < found.at)) {
        found = { bed: candidate, at: hit.at };
      }
    }
  }
  if (!found) return null;

  for (const other of entries) {
    const { decorId, rotation } = other.placement;
    const spec = DECOR_SPECS[decorId];
    if (other === found.bed || spec.flat || decorId === OPEN_DOORWAY) continue;
    for (const box of viewOf(decorId, rotation).solid) {
      const hit = entry(inflate(offsetBox(box, other.placement)), from, to);
      if (hit && hit.at < found.at - 1e-6) return null;
    }
  }
  const walls = entries.map(item => item.placement);
  return isWallBetween(walls, from, centreOf(found.bed.placement))
    ? null
    : found.bed;
}

/** Which free pillow is nearest to where the pet is coming from. */
export function nearestPillow(
  bed: Placement,
  from: GridPoint,
  taken: ReadonlySet<number>
): number | null {
  const free = pillowSpots(bed)
    .map((spot, pillow) => ({
      pillow,
      distance: Math.hypot(spot.u - from.u, spot.v - from.v)
    }))
    .filter(option => !taken.has(option.pillow))
    .sort((a, b) => a.distance - b.distance);
  return free[0]?.pillow ?? null;
}

/** Where to get out of bed: the open side nearest the way the pet wants to go. */
export function wakeSpot(
  bed: Placement,
  pillow: number,
  placements: readonly Placement[],
  solids: readonly GridBox[],
  heading?: GridPoint
): GridPoint | null {
  const [a, b, c, d] = footprint(bed);
  const sides: GridPoint[] = [];
  for (let u = a + 0.5; u < c; u++) {
    sides.push({ u, v: b - STEP_OUT }, { u, v: d + STEP_OUT });
  }
  for (let v = b + 0.5; v < d; v++) {
    sides.push({ u: a - STEP_OUT, v }, { u: c + STEP_OUT, v });
  }

  const lying = pillowSpots(bed)[pillow];
  const length = heading ? Math.hypot(heading.u, heading.v) : 0;
  const score = (spot: GridPoint) => {
    const near = -Math.hypot(spot.u - lying.u, spot.v - lying.v);
    if (!heading || !length) return near;
    const out = { u: spot.u - bed.u, v: spot.v - bed.v };
    const along =
      (out.u * heading.u + out.v * heading.v) /
      length /
      Math.hypot(out.u, out.v);
    return along * 4 + near * 0.2;
  };

  const open = sides
    .filter(
      spot =>
        isStandable(solids, spot) &&
        !isWallBetween(placements, centreOf(bed), spot)
    )
    .sort((p, q) => score(q) - score(p));
  return open[0] ?? null;
}
