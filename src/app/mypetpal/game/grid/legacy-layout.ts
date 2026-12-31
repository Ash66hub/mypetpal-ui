import { DecorInstance } from '../../../core/decor/decor.service';
import { DECOR_SPECS, LEGACY_ART } from './decor-manifest';
import { GridPoint, Placement, ROTATIONS, Rotation } from './grid-types';
import {
  Occupancy,
  OccupancyOptions,
  cellKeysOf,
  isRug,
  isSurfaceItem,
  isTabletopItem,
  nearestFree,
  snap,
  supportedRotation,
  viewOf
} from './placement';
import {
  GRID_COLS,
  GRID_ROWS,
  SPRITE_SCALE,
  toGrid,
  toWorld
} from './room-projection';

/**
 * Saved layouts.
 *
 * v2 rows: `rotation` is "v2:SE|SW|NW|NE" and x,y is the footprint's centre in world px.
 * Older rows: `rotation` is "SE|SW" and x,y is the centre of the old skewed, tilted sprite.
 * Older rows are converted in memory and only rewritten when the owner next edits.
 */
const FORMAT = 'v2:';
const FUTURE_VERSION = /^v\d+:/i;

/** How far a converted item may move to avoid an overlap; beyond that the overlap is kept. */
const NUDGE_CELLS = 2;

export interface RoomLayout {
  placements: Placement[];
  /** Rows this version doesn't understand. They are saved back untouched. */
  unknown: DecorInstance[];
}

export function encodePlacement(
  placement: Placement,
  userId: number,
  floor?: number
): DecorInstance {
  const { x, y } = toWorld(placement);
  return {
    userId,
    decorId: placement.decorId,
    x,
    y,
    rotation: FORMAT + placement.rotation,
    ...(floor !== undefined ? { floor } : {})
  };
}

// Floor corners of the pre-grid room images, which were drawn 600 px wide around (1000, 1000).
const OLD_IMAGE = { width: 1313, height: 800 };
const OLD_BACK = [642.7, 125];
const OLD_RIGHT = [1267.3, 458];
const OLD_FRONT = [671.7, 770];
const OLD_LEFT = [50, 429];

/** A point on the old, slightly crooked floor, in the straightened grid. */
export function fromOldFloor(x: number, y: number): GridPoint {
  const perWorld = OLD_IMAGE.width / 600;
  const px = (x - 1000) * perWorld + OLD_IMAGE.width / 2;
  const py = (y - 1000) * perWorld + OLD_IMAGE.height / 2;
  const [ax, ay] = OLD_BACK;
  const [bx, by] = [OLD_RIGHT[0] - ax, OLD_RIGHT[1] - ay];
  const [cx, cy] = [OLD_LEFT[0] - ax, OLD_LEFT[1] - ay];
  const [dx, dy] = [OLD_FRONT[0] - ax - bx - cx, OLD_FRONT[1] - ay - by - cy];

  // Newton's method on the bilinear map; it is nearly affine, so this converges at once.
  let s = 0.5;
  let t = 0.5;
  for (let i = 0; i < 6; i++) {
    const ex = ax + bx * s + cx * t + dx * s * t - px;
    const ey = ay + by * s + cy * t + dy * s * t - py;
    const [sx, sy] = [bx + dx * t, by + dy * t];
    const [tx, ty] = [cx + dx * s, cy + dy * s];
    const det = sx * ty - sy * tx;
    s -= (ex * ty - ey * tx) / det;
    t -= (sx * ey - sy * ex) / det;
  }
  return { u: s * GRID_COLS, v: t * GRID_ROWS };
}

interface LegacyCandidate extends Placement {
  rawX: number;
  rawY: number;
}

function convertRow(row: DecorInstance): LegacyCandidate {
  const art = LEGACY_ART[row.decorId][row.rotation === 'SW' ? 'SW' : 'SE'];
  // The API stores 32-bit floats; rounding here gives the owner and visitors identical results.
  const x = Math.fround(row.x) + art.offset[0];
  const y = Math.fround(row.y) + art.offset[1];
  return {
    decorId: row.decorId,
    rotation: art.rotation,
    rawX: x,
    rawY: y,
    ...fromOldFloor(x, y)
  };
}

// Old walls were about 1.25x as long on the floor, so runs and corners would break up if snapped one by one.
const OLD_WALL_STRETCH = 1.25;
const RUN_GAP = 0.85;
const RUN_DRIFT = 1.05;
const CORNER_TOL = 1.45;

interface WallSeg {
  item: Placement;
  length: number;
}

interface WallRun {
  axis: 'u' | 'v';
  walls: WallSeg[];
  totalLen: number;
  oldPlane: number;
  oldStart: number;
  oldEnd: number;
  oldMid: number;
  newPlane?: number;
  newStart?: number;
}

interface OffsetEdge {
  from: number;
  to: number;
  /** Constraint: value[to] - value[from] = delta. */
  delta: number;
  dist: number;
}

function buildRunsForAxis(items: Placement[], axis: 'u' | 'v'): WallRun[] {
  const across = axis === 'u' ? 'v' : 'u';
  const side = axis === 'u' ? 1 : 0; // span[side] === 0 for walls running along `axis`
  const segs: WallSeg[] = items
    .filter(
      p =>
        DECOR_SPECS[p.decorId].wall &&
        viewOf(p.decorId, p.rotation).span[side] === 0
    )
    .map(item => ({
      item,
      length: viewOf(item.decorId, item.rotation).span[1 - side]
    }))
    .sort(
      (a, b) => a.item[axis] - b.item[axis] || a.item[across] - b.item[across]
    );

  const grouped: WallSeg[][] = [];
  for (const wall of segs) {
    let bestRun: WallSeg[] | null = null;
    let bestScore = Infinity;
    for (const candidate of grouped) {
      const last = candidate[candidate.length - 1];
      const touching = ((last.length + wall.length) / 2) * OLD_WALL_STRETCH;
      const gap = wall.item[axis] - last.item[axis] - touching;
      const drift = Math.abs(wall.item[across] - last.item[across]);
      if (drift <= RUN_DRIFT && gap <= RUN_GAP && gap >= -touching * 0.6) {
        const score = Math.hypot(drift, Math.max(0, gap));
        if (score < bestScore) {
          bestScore = score;
          bestRun = candidate;
        }
      }
    }
    if (bestRun) bestRun.push(wall);
    else grouped.push([wall]);
  }

  return grouped.map(walls => {
    const totalLen = walls.reduce((sum, w) => sum + w.length, 0);
    const oldPlane =
      walls.reduce((sum, w) => sum + w.item[across], 0) / walls.length;
    const first = walls[0];
    const last = walls[walls.length - 1];
    const oldStart =
      first.item[axis] - (first.length * OLD_WALL_STRETCH) / 2;
    const oldEnd = last.item[axis] + (last.length * OLD_WALL_STRETCH) / 2;
    const oldMid = (first.item[axis] + last.item[axis]) / 2;
    return { axis, walls, totalLen, oldPlane, oldStart, oldEnd, oldMid };
  });
}

function solve1D(
  ideals: number[],
  mins: number[],
  maxs: number[],
  active: boolean[],
  edges: OffsetEdge[]
): Array<number | undefined> {
  const n = ideals.length;
  const adj: Array<Array<{ to: number; delta: number }>> = Array.from(
    { length: n },
    () => []
  );
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number =>
    parent[x] === x ? x : (parent[x] = find(parent[x]));

  // Closest joints take priority so spanning trees always lock true corners first.
  const sorted = [...edges].sort((a, b) => a.dist - b.dist);
  for (const e of sorted) {
    const ra = find(e.from);
    const rb = find(e.to);
    if (ra === rb) continue;
    parent[rb] = ra;
    adj[e.from].push({ to: e.to, delta: e.delta });
    adj[e.to].push({ to: e.from, delta: -e.delta });
  }

  const result: Array<number | undefined> = new Array(n).fill(undefined);
  const seen = new Uint8Array(n);

  for (let root = 0; root < n; root++) {
    if (seen[root] || !active[root]) continue;
    const comp: number[] = [];
    const rel = new Map<number, number>([[root, 0]]);
    seen[root] = 1;
    const queue = [root];
    while (queue.length) {
      const cur = queue.shift()!;
      comp.push(cur);
      const curRel = rel.get(cur)!;
      for (const { to, delta } of adj[cur]) {
        if (seen[to]) continue;
        seen[to] = 1;
        rel.set(to, curRel + delta);
        queue.push(to);
      }
    }

    const avgBase =
      comp.reduce((sum, idx) => sum + (ideals[idx] - rel.get(idx)!), 0) /
      comp.length;
    const lowBase = Math.max(...comp.map(idx => mins[idx] - rel.get(idx)!));
    const highBase = Math.min(...comp.map(idx => maxs[idx] - rel.get(idx)!));
    const base =
      lowBase <= highBase
        ? Math.min(highBase, Math.max(lowBase, Math.round(avgBase)))
        : Math.round(avgBase);

    for (const idx of comp) {
      const val = base + rel.get(idx)!;
      result[idx] = Math.min(maxs[idx], Math.max(mins[idx], val));
    }
  }
  return result;
}

function buildPlaneWarp(
  pairs: Array<{ oldPos: number; newPos: number }>,
  limit: number
): (pos: number) => number {
  if (pairs.length < 2) return pos => pos;
  const sorted = [...pairs].sort((a, b) => a.oldPos - b.oldPos);
  const merged: Array<{ oldPos: number; newPos: number }> = [];
  for (const p of sorted) {
    const last = merged[merged.length - 1];
    if (last && Math.abs(p.oldPos - last.oldPos) < 0.6) {
      last.oldPos = (last.oldPos + p.oldPos) / 2;
      last.newPos = (last.newPos + p.newPos) / 2;
    } else if (!last || p.newPos > last.newPos) {
      merged.push({ ...p });
    }
  }
  if (merged.length < 2) return pos => pos;

  return (pos: number) => {
    if (pos <= merged[0].oldPos) {
      return pos + (merged[0].newPos - merged[0].oldPos);
    }
    const last = merged[merged.length - 1];
    if (pos >= last.oldPos) {
      return Math.min(limit, pos + (last.newPos - last.oldPos));
    }
    for (let i = 0; i < merged.length - 1; i++) {
      const a = merged[i];
      const b = merged[i + 1];
      if (pos >= a.oldPos && pos <= b.oldPos) {
        const t = (pos - a.oldPos) / Math.max(1e-6, b.oldPos - a.oldPos);
        return a.newPos + t * (b.newPos - a.newPos);
      }
    }
    return pos;
  };
}

/**
 * Compacts old straight wall runs AND perpendicular corners as a connected joint graph so closed
 * rectangular, L, U and T rooms remain sealed at every corner, and warps interior items along
 * with compacted rooms so furniture inside walls stays inside.
 */
function joinWallGraph(items: Placement[]): void {
  const uRuns = buildRunsForAxis(items, 'u');
  const vRuns = buildRunsForAxis(items, 'v');
  if (!uRuns.length && !vRuns.length) return;

  // In the u-solver: nodes 0..uRuns-1 are start(uRun), nodes uRuns..uRuns+vRuns-1 are plane(vRun).
  // In the v-solver: nodes 0..vRuns-1 are start(vRun), nodes vRuns..vRuns+uRuns-1 are plane(uRun).
  const uEdges: OffsetEdge[] = [];
  const vEdges: OffsetEdge[] = [];
  const uJointed = new Array(uRuns.length).fill(false);
  const vJointed = new Array(vRuns.length).fill(false);

  uRuns.forEach((ru, iu) => {
    vRuns.forEach((rv, iv) => {
      const outU = Math.max(
        0,
        ru.oldStart - rv.oldPlane,
        rv.oldPlane - ru.oldEnd
      );
      const outV = Math.max(
        0,
        rv.oldStart - ru.oldPlane,
        ru.oldPlane - rv.oldEnd
      );
      if (outU > CORNER_TOL || outV > CORNER_TOL) return;

      const tu =
        (rv.oldPlane - ru.oldStart) /
        Math.max(1e-6, ru.oldEnd - ru.oldStart);
      const du = Math.min(
        ru.totalLen,
        Math.max(0, Math.round(tu * ru.totalLen))
      );

      const tv =
        (ru.oldPlane - rv.oldStart) /
        Math.max(1e-6, rv.oldEnd - rv.oldStart);
      const dv = Math.min(
        rv.totalLen,
        Math.max(0, Math.round(tv * rv.totalLen))
      );

      const dist = Math.hypot(outU, outV);
      uJointed[iu] = true;
      vJointed[iv] = true;
      uEdges.push({ from: iu, to: uRuns.length + iv, delta: du, dist });
      vEdges.push({ from: iv, to: vRuns.length + iu, delta: dv, dist });
    });
  });

  const uActive = [
    ...uRuns.map((r, i) => r.walls.length >= 2 || uJointed[i]),
    ...vRuns.map((r, i) => r.walls.length >= 2 || vJointed[i])
  ];
  const uIdeals = [
    ...uRuns.map(r => r.oldMid - r.totalLen / 2),
    ...vRuns.map(r => r.oldPlane)
  ];
  const uMins = [...uRuns.map(() => 0), ...vRuns.map(() => 0)];
  const uMaxs = [
    ...uRuns.map(r => GRID_COLS - r.totalLen),
    ...vRuns.map(() => GRID_COLS)
  ];
  const uSolved = solve1D(uIdeals, uMins, uMaxs, uActive, uEdges);

  const vActive = [
    ...vRuns.map((r, i) => r.walls.length >= 2 || vJointed[i]),
    ...uRuns.map((r, i) => r.walls.length >= 2 || uJointed[i])
  ];
  const vIdeals = [
    ...vRuns.map(r => r.oldMid - r.totalLen / 2),
    ...uRuns.map(r => r.oldPlane)
  ];
  const vMins = [...vRuns.map(() => 0), ...uRuns.map(() => 0)];
  const vMaxs = [
    ...vRuns.map(r => GRID_ROWS - r.totalLen),
    ...uRuns.map(() => GRID_ROWS)
  ];
  const vSolved = solve1D(vIdeals, vMins, vMaxs, vActive, vEdges);

  const uPlanes: Array<{ oldPos: number; newPos: number }> = [];
  const vPlanes: Array<{ oldPos: number; newPos: number }> = [];

  uRuns.forEach((ru, iu) => {
    const start = uSolved[iu];
    const plane = vSolved[vRuns.length + iu];
    if (start === undefined || plane === undefined) return;
    ru.newStart = start;
    ru.newPlane = plane;
    vPlanes.push({ oldPos: ru.oldPlane, newPos: plane });
    let cursor = start;
    for (const w of ru.walls) {
      w.item.v = plane;
      w.item.u = cursor + w.length / 2;
      cursor += w.length;
    }
  });

  vRuns.forEach((rv, iv) => {
    const start = vSolved[iv];
    const plane = uSolved[uRuns.length + iv];
    if (start === undefined || plane === undefined) return;
    rv.newStart = start;
    rv.newPlane = plane;
    uPlanes.push({ oldPos: rv.oldPlane, newPos: plane });
    let cursor = start;
    for (const w of rv.walls) {
      w.item.u = plane;
      w.item.v = cursor + w.length / 2;
      cursor += w.length;
    }
  });

  // Remap non-wall furniture between compacted parallel wall planes so enclosed items stay inside.
  if (uPlanes.length >= 2 || vPlanes.length >= 2) {
    const warpU = buildPlaneWarp(uPlanes, GRID_COLS);
    const warpV = buildPlaneWarp(vPlanes, GRID_ROWS);
    for (const item of items) {
      if (DECOR_SPECS[item.decorId].wall) continue;
      item.u = warpU(item.u);
      item.v = warpV(item.v);
    }
  }
}

function conversionOrder(a: Placement, b: Placement): number {
  const rank = ({ decorId, rotation }: Placement) => {
    const view = viewOf(decorId, rotation);
    if (DECOR_SPECS[decorId].wall) return 1;
    if (isRug(decorId)) return 1.5;
    if (isSurfaceItem(decorId)) return 2 + 1 / (2 + view.cells.length);
    if (isTabletopItem(decorId)) return 4;
    return 2 + 1 / (1 + view.cells.length);
  };
  return (
    rank(a) - rank(b) ||
    a.decorId.localeCompare(b.decorId) ||
    a.u - b.u ||
    a.v - b.v ||
    a.rotation.localeCompare(b.rotation)
  );
}

/**
 * If a legacy small plant was drawn visually on top of a table (shifted up in screen y by the
 * table's height), check if shifting its screen y back down to the table's floor footprint lands
 * directly on an already-placed surface cell.
 */
function snapLegacyTabletopToSurface(
  wanted: LegacyCandidate,
  taken: Occupancy
): Placement | null {
  if (!isTabletopItem(wanted.decorId)) return null;
  for (const liftSpritePx of [50, 34, 55, 59]) {
    const floorPoint = fromOldFloor(
      wanted.rawX,
      wanted.rawY + liftSpritePx * SPRITE_SCALE
    );
    const candidate: Placement = {
      decorId: wanted.decorId,
      rotation: wanted.rotation,
      ...snap(wanted.decorId, wanted.rotation, floorPoint)
    };
    const [cellKey] = cellKeysOf(candidate);
    if (cellKey && taken.hasSurfaceAt(cellKey) && taken.canPlace(candidate)) {
      return candidate;
    }
  }
  return null;
}

/**
 * Turns saved rows into placements without ever dropping one. Rows come back from the API in
 * no particular order, so the result depends only on their contents (and rug DB id order).
 */
export function readLayout(
  rows: readonly DecorInstance[],
  options?: OccupancyOptions
): RoomLayout {
  const v2Entries: Array<{ placement: Placement; sortOrder: number }> = [];
  const unknown: DecorInstance[] = [];
  const older: LegacyCandidate[] = [];

  rows.forEach((row, index) => {
    const known =
      Object.prototype.hasOwnProperty.call(LEGACY_ART, row.decorId) &&
      Number.isFinite(row.x) &&
      Number.isFinite(row.y);
    const saved = row.rotation ?? '';
    if (!known) {
      unknown.push(row);
    } else if (saved.startsWith(FORMAT)) {
      const savedRotation = saved.slice(FORMAT.length) as Rotation;
      if (!ROTATIONS.includes(savedRotation)) {
        unknown.push(row);
        return;
      }
      const rotation = supportedRotation(row.decorId, savedRotation);
      const at = snap(row.decorId, rotation, toGrid(row.x, row.y));
      const sortOrder =
        typeof row.id === 'number' && Number.isFinite(row.id) ? row.id : index;
      v2Entries.push({
        placement: { decorId: row.decorId, rotation, ...at },
        sortOrder
      });
    } else if (FUTURE_VERSION.test(saved)) {
      // Preserve unknown future format versions (e.g. "v3:SE") untouched instead of misreading as legacy.
      unknown.push(row);
    } else {
      older.push(convertRow(row));
    }
  });

  // Deterministic rug stacking order across reloads regardless of arbitrary API row ordering.
  v2Entries.sort((a, b) => {
    const aRug = isRug(a.placement.decorId);
    const bRug = isRug(b.placement.decorId);
    if (aRug && bRug) {
      return (
        a.sortOrder - b.sortOrder ||
        a.placement.decorId.localeCompare(b.placement.decorId) ||
        a.placement.u - b.placement.u ||
        a.placement.v - b.placement.v
      );
    }
    return 0;
  });

  const placements: Placement[] = v2Entries.map(e => e.placement);

  older.sort(conversionOrder);
  joinWallGraph(older);

  const taken = new Occupancy(placements, options);
  for (const wanted of older) {
    const { decorId, rotation } = wanted;
    const onSurface = snapLegacyTabletopToSurface(wanted, taken);
    const placed =
      onSurface ??
      nearestFree(wanted, taken, NUDGE_CELLS) ?? {
        decorId,
        rotation,
        ...snap(decorId, rotation, wanted)
      };
    placements.push(placed);
    taken.add(placed);
  }
  return { placements, unknown };
}
