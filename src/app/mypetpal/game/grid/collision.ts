import { DECOR_SPECS } from './decor-manifest';
import { GridBox, GridPoint, Placement } from './grid-types';
import { isRug, isTabletopItem, offsetBox, viewOf } from './placement';
import {
  GRID_COLS,
  GRID_ROWS,
  isOnFloor,
  toGrid,
  toWorld
} from './room-projection';

/** Half the width of a pet's feet, in cells. */
export const PET_RADIUS = 0.14;
export const OPEN_DOORWAY = 'w11';

export function solidBoxes(
  placements: Iterable<Placement>,
  elevatedTabletops?: ReadonlySet<Placement>
): GridBox[] {
  const boxes: GridBox[] = [];
  for (const placement of placements) {
    const { decorId, rotation } = placement;
    if (decorId === OPEN_DOORWAY) continue;
    if (isRug(decorId)) continue;
    if (isTabletopItem(decorId) && elevatedTabletops?.has(placement)) continue;
    const view = viewOf(decorId, rotation);
    for (const box of view.solid) {
      const [a, b, c, d] = offsetBox(box, placement);
      boxes.push([
        a - PET_RADIUS,
        b - PET_RADIUS,
        c + PET_RADIUS,
        d + PET_RADIUS
      ]);
    }
  }
  return boxes;
}

/** Whether a blocking wall (or closed door, excluding open doorway `w11`) lies between two points. */
export function isWallBetween(
  placements: readonly Placement[],
  from: GridPoint,
  to: GridPoint
): boolean {
  const cross = (a: GridPoint, b: GridPoint, c: GridPoint) =>
    (b.u - a.u) * (c.v - a.v) - (b.v - a.v) * (c.u - a.u);
  const side = (a: GridPoint, b: GridPoint, c: GridPoint) => {
    const val = cross(a, b, c);
    return Math.abs(val) < 1e-9 ? 0 : Math.sign(val);
  };
  const boxesOverlap = (
    p1: GridPoint,
    p2: GridPoint,
    q1: GridPoint,
    q2: GridPoint
  ) =>
    Math.max(Math.min(p1.u, p2.u), Math.min(q1.u, q2.u)) <=
      Math.min(Math.max(p1.u, p2.u), Math.max(q1.u, q2.u)) + 1e-9 &&
    Math.max(Math.min(p1.v, p2.v), Math.min(q1.v, q2.v)) <=
      Math.min(Math.max(p1.v, p2.v), Math.max(q1.v, q2.v)) + 1e-9;

  return placements.some(placement => {
    if (
      !DECOR_SPECS[placement.decorId]?.wall ||
      placement.decorId === OPEN_DOORWAY
    ) {
      return false;
    }
    return viewOf(placement.decorId, placement.rotation).cells.some(cell => {
      const [a, b, c, d] = offsetBox(cell, placement);
      const start = { u: a, v: b };
      const end = { u: c, v: d };
      if (!boxesOverlap(from, to, start, end)) return false;
      return (
        side(from, to, start) * side(from, to, end) <= 0 &&
        side(start, end, from) * side(start, end, to) <= 0
      );
    });
  });
}

function contains([a, b, c, d]: GridBox, { u, v }: GridPoint): boolean {
  return u > a && u < c && v > b && v < d;
}

function crosses(box: GridBox, from: GridPoint, to: GridPoint): boolean {
  let enter = 0;
  let leave = 1;
  for (const [start, delta, low, high] of [
    [from.u, to.u - from.u, box[0], box[2]],
    [from.v, to.v - from.v, box[1], box[3]]
  ]) {
    if (delta === 0) {
      if (start <= low || start >= high) return false;
      continue;
    }
    const first = (low - start) / delta;
    const second = (high - start) / delta;
    enter = Math.max(enter, Math.min(first, second));
    leave = Math.min(leave, Math.max(first, second));
  }
  return enter < leave;
}

/**
 * Whether a step is blocked. The whole step is tested so thin walls can't be jumped, and
 * boxes the pet already stands in are ignored so it can always walk out.
 */
export function isStepBlocked(
  boxes: readonly GridBox[],
  from: GridPoint,
  to: GridPoint
): boolean {
  return boxes.some(box => !contains(box, from) && crosses(box, from, to));
}

/** How far aside, in cells, a pet will shift to get round a corner or into a doorway. */
const CORNER_ASSIST = [0.15, 0.3, 0.45];

/**
 * Where a step ends up: the full step, else its part along one grid axis (sliding along
 * walls), else a small sidestep if that clears the way ahead (doorways and corners).
 */
export function slideStep(
  from: GridPoint,
  to: GridPoint,
  canStep: (from: GridPoint, to: GridPoint) => boolean
): GridPoint | null {
  if (canStep(from, to)) return to;

  const du = to.u - from.u;
  const dv = to.v - from.v;
  const mostlyU = Math.abs(du) > Math.abs(dv);
  const alongU = { u: to.u, v: from.v };
  const alongV = { u: from.u, v: to.v };
  for (const point of mostlyU ? [alongU, alongV] : [alongV, alongU]) {
    const moved = Math.abs(point.u - from.u) + Math.abs(point.v - from.v);
    if (moved > 1e-6 && canStep(from, point)) return point;
  }

  for (const distance of CORNER_ASSIST) {
    for (const offset of [distance, -distance]) {
      const aside = mostlyU
        ? { u: from.u, v: from.v + offset }
        : { u: from.u + offset, v: from.v };
      const ahead = { u: aside.u + du, v: aside.v + dv };
      if (canStep(from, aside) && canStep(aside, ahead)) return aside;
    }
  }
  return null;
}

export function isStandable(boxes: readonly GridBox[], at: GridPoint): boolean {
  return isOnFloor(at, PET_RADIUS) && !boxes.some(box => contains(box, at));
}

/** The closest place a pet can stand (unconstrained by walls). */
export function nearestStandable(
  boxes: readonly GridBox[],
  at: GridPoint
): GridPoint {
  if (isStandable(boxes, at)) return at;
  const { x, y } = toWorld(at);
  for (let reach = 3; reach < 420; reach += 3) {
    for (let step = 0; step < 24; step++) {
      const angle = (step / 24) * Math.PI * 2;
      const spot = toGrid(
        x + Math.cos(angle) * reach,
        y + (Math.sin(angle) * reach) / 2
      );
      if (isStandable(boxes, spot)) return spot;
    }
  }
  return at;
}

const FLOOD_STEP = 0.25;

/**
 * Flood-fill from `at` that never crosses wall segments (`isWallBetween`).
 * When `respectFurniture` is true, it may exit solid boxes containing `at` (such as a bed)
 * but will not traverse through other solid furniture boxes.
 * Returns the nearest reachable standable spot, or `null` if boxed in completely.
 */
export function nearestReachableStandable(
  placements: readonly Placement[],
  boxes: readonly GridBox[],
  at: GridPoint,
  respectFurniture = true
): GridPoint | null {
  if (isStandable(boxes, at)) return at;

  const cols = Math.round(GRID_COLS / FLOOD_STEP);
  const rows = Math.round(GRID_ROWS / FLOOD_STEP);
  const visited = new Uint8Array(cols * rows);
  // Half-step offset keeps every sample strictly off integer wall lines.
  const pointOf = (iu: number, iv: number): GridPoint => ({
    u: (iu + 0.5) * FLOOD_STEP,
    v: (iv + 0.5) * FLOOD_STEP
  });
  const indexOf = (iu: number, iv: number) => iv * cols + iu;

  const nonInitialSolids = respectFurniture
    ? boxes.filter(box => !contains(box, at))
    : [];

  const queue: Array<[number, number]> = [];
  const startIu = Math.min(
    cols - 1,
    Math.max(0, Math.floor(at.u / FLOOD_STEP))
  );
  const startIv = Math.min(
    rows - 1,
    Math.max(0, Math.floor(at.v / FLOOD_STEP))
  );

  for (let du = -1; du <= 1; du++) {
    for (let dv = -1; dv <= 1; dv++) {
      const iu = startIu + du;
      const iv = startIv + dv;
      if (iu < 0 || iv < 0 || iu >= cols || iv >= rows) continue;
      const p = pointOf(iu, iv);
      if (!isOnFloor(p, PET_RADIUS)) continue;
      if (isWallBetween(placements, at, p)) continue;
      if (
        respectFurniture &&
        isStepBlocked(nonInitialSolids, at, p)
      ) {
        continue;
      }
      visited[indexOf(iu, iv)] = 1;
      queue.push([iu, iv]);
    }
  }

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1]
  ] as const;

  let best: GridPoint | null = null;
  let bestDist = Infinity;
  let head = 0;

  while (head < queue.length) {
    const [iu, iv] = queue[head++];
    const cur = pointOf(iu, iv);
    const dist = Math.hypot(cur.u - at.u, cur.v - at.v);
    if (dist >= bestDist) continue;

    if (isStandable(boxes, cur)) {
      best = cur;
      bestDist = dist;
      continue;
    }

    for (const [du, dv] of dirs) {
      const nu = iu + du;
      const nv = iv + dv;
      if (nu < 0 || nv < 0 || nu >= cols || nv >= rows) continue;
      const idx = indexOf(nu, nv);
      if (visited[idx]) continue;
      const nxt = pointOf(nu, nv);
      if (!isOnFloor(nxt, PET_RADIUS)) continue;
      if (isWallBetween(placements, cur, nxt)) continue;
      if (
        respectFurniture &&
        isStepBlocked(nonInitialSolids, cur, nxt)
      ) {
        continue;
      }
      visited[idx] = 1;
      queue.push([nu, nv]);
    }
  }

  return best;
}

/**
 * Rescues a pet stuck inside furniture without crossing walls when any standable spot exists
 * inside the same walled enclosure.
 */
export function rescueStandable(
  placements: readonly Placement[],
  boxes: readonly GridBox[],
  at: GridPoint
): GridPoint {
  if (isStandable(boxes, at)) return at;
  return (
    nearestReachableStandable(placements, boxes, at, true) ??
    nearestReachableStandable(placements, boxes, at, false) ??
    nearestStandable(boxes, at)
  );
}
