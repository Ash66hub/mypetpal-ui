import { DECOR_SPECS } from './decor-manifest';
import {
  DecorView,
  GridBox,
  GridPoint,
  Placement,
  ROTATIONS,
  Rotation
} from './grid-types';
import { GRID_COLS, GRID_ROWS, isOnFloor } from './room-projection';

/** Small items (small plants) that can rest on top of tables, desks and counters. */
const TABLETOP_IDS = new Set(['p3', 'p5', 'p7']);

/** Surface height in sprite px above the floor footprint origin for flat-top furniture. */
const SURFACE_LIFT_PX: Readonly<Record<string, number>> = {
  f49: 34, // tableCoffeeGlassSquare
  f51: 34, // tableCoffeeSquare
  f89: 34, // tableCoffeeGlass
  f107: 34, // tableCoffee
  f109: 50, // tableCrossCloth
  f111: 50, // tableCross
  f1: 55, // bathroomCabinetDrawer
  f25: 55, // sideTableDrawers
  f71: 55, // desk
  f91: 59, // kitchenBar
  f93: 59, // kitchenCabinetCornerInner
  f95: 59, // kitchenCabinetCornerRound
  f97: 59, // kitchenCabinetDrawer
  f101: 59 // kitchenCabinet
};

export function isTabletopItem(decorId: string): boolean {
  return TABLETOP_IDS.has(decorId);
}

export function isSurfaceItem(decorId: string): boolean {
  return Object.prototype.hasOwnProperty.call(SURFACE_LIFT_PX, decorId);
}

export function surfaceLiftPx(decorId: string): number {
  return SURFACE_LIFT_PX[decorId] ?? 0;
}

export function viewOf(decorId: string, rotation: Rotation): DecorView {
  return DECOR_SPECS[decorId].views[rotation]!;
}

export function offsetBox(box: GridBox, at: GridPoint): GridBox {
  return [box[0] + at.u, box[1] + at.v, box[2] + at.u, box[3] + at.v];
}

export function isRug(decorId: string): boolean {
  return DECOR_SPECS[decorId].name.startsWith('rug');
}

export function nextRotation(decorId: string, rotation: Rotation): Rotation {
  const { rotations } = DECOR_SPECS[decorId];
  return rotations[(rotations.indexOf(rotation) + 1) % rotations.length];
}

/** The facing to show: a wall saved facing away is the same wall seen from its painted side. */
export function supportedRotation(decorId: string, rotation: Rotation): Rotation {
  if (DECOR_SPECS[decorId].rotations.includes(rotation)) return rotation;
  return ROTATIONS[(ROTATIONS.indexOf(rotation) + 2) % ROTATIONS.length];
}

/** Nearest position where the footprint's corners land on grid intersections, kept on the floor. */
export function snap(
  decorId: string,
  rotation: Rotation,
  point: GridPoint
): GridPoint {
  const [cols, rows] = viewOf(decorId, rotation).span;
  const along = (value: number, size: number, limit: number) =>
    Math.min(limit - size, Math.max(0, Math.round(value - size / 2))) +
    size / 2;
  return {
    u: along(point.u, cols, GRID_COLS),
    v: along(point.v, rows, GRID_ROWS)
  };
}

/**
 * Odd-by-even footprints can't keep their centre when turned, so it shifts half a cell on odd
 * quarter turns. `home` is the centre they have at SE/NW; deriving every turn from it is what
 * makes four turns land on exactly the same cell.
 */
function turnShift(decorId: string, rotation: Rotation): number {
  const [cols, rows] = viewOf(decorId, 'SE').span;
  if ((cols + rows) % 2 === 0) return 0;
  if (ROTATIONS.indexOf(rotation) % 2 === 0) return 0;
  return cols % 2 === 1 ? -0.5 : 0.5;
}

export function homeOf(placement: Placement): GridPoint {
  const shift = turnShift(placement.decorId, placement.rotation);
  return { u: placement.u - shift, v: placement.v + shift };
}

export function fromHome(
  decorId: string,
  rotation: Rotation,
  home: GridPoint
): Placement {
  const shift = turnShift(decorId, rotation);
  return { decorId, rotation, u: home.u + shift, v: home.v - shift };
}

export function cellKeysOf(placement: Placement): string[] {
  if (isRug(placement.decorId) || DECOR_SPECS[placement.decorId].wall) {
    return [];
  }
  return viewOf(placement.decorId, placement.rotation).cells.map(box => {
    const [a, b, c, d] = offsetBox(box, placement);
    return `${a + c},${b + d}`;
  });
}

/**
 * What an item claims, as doubled midpoints: cells are (odd, odd) and edges have one even
 * coordinate. Furniture also claims the edges inside it, so walls can't cut through it.
 */
export function claims(placement: Placement): string[] {
  if (isRug(placement.decorId)) return []; // rugs lie under everything
  const boxes = viewOf(placement.decorId, placement.rotation).cells;
  const mids = boxes.map(box => {
    const [a, b, c, d] = offsetBox(box, placement);
    return [a + c, b + d];
  });
  const keys = new Set(mids.map(([u, v]) => `${u},${v}`));
  if (DECOR_SPECS[placement.decorId].wall) return [...keys];

  const cells = new Set(keys);
  for (const [u, v] of mids) {
    if (cells.has(`${u + 2},${v}`)) keys.add(`${u + 1},${v}`);
    if (cells.has(`${u},${v + 2}`)) keys.add(`${u},${v + 1}`);
  }
  return [...keys];
}

export function fitsInRoom(placement: Placement): boolean {
  const [cols, rows] = viewOf(placement.decorId, placement.rotation).span;
  return (
    placement.u - cols / 2 >= 0 &&
    placement.v - rows / 2 >= 0 &&
    placement.u + cols / 2 <= GRID_COLS &&
    placement.v + rows / 2 <= GRID_ROWS
  );
}

export interface OccupancyOptions {
  /** Extra floor/edge keys that must remain clear (e.g. stairs walkways or other-floor items). */
  reservedKeys?: Iterable<string>;
  /** Additional placement rule (e.g. stairs entrances fitting on both floors). */
  extraRule?: (placement: Placement) => boolean;
}

export class Occupancy {
  private readonly floorTaken = new Set<string>();
  private readonly surfaceCells = new Set<string>();
  private readonly topTaken = new Set<string>();
  private readonly reserved = new Set<string>();
  private readonly extraRule?: (placement: Placement) => boolean;

  constructor(
    placements: Iterable<Placement> = [],
    options?: OccupancyOptions
  ) {
    if (options?.reservedKeys) {
      for (const key of options.reservedKeys) {
        this.reserved.add(key);
        this.floorTaken.add(key);
      }
    }
    this.extraRule = options?.extraRule;
    for (const placement of placements) this.add(placement);
  }

  add(placement: Placement): void {
    const { decorId } = placement;
    if (isRug(decorId)) return;

    if (isTabletopItem(decorId)) {
      for (const key of claims(placement)) this.topTaken.add(key);
      return;
    }

    for (const key of claims(placement)) this.floorTaken.add(key);
    if (isSurfaceItem(decorId)) {
      for (const cell of cellKeysOf(placement)) this.surfaceCells.add(cell);
    }
  }

  hasSurfaceAt(cellKey: string): boolean {
    return this.surfaceCells.has(cellKey);
  }

  areKeysClear(keys: Iterable<string>): boolean {
    for (const key of keys) {
      if (this.floorTaken.has(key) || this.topTaken.has(key)) return false;
    }
    return true;
  }

  isFree(placement: Placement): boolean {
    const { decorId } = placement;
    if (isRug(decorId)) return true;

    const itemClaims = claims(placement);
    if (isTabletopItem(decorId)) {
      return itemClaims.every(
        key =>
          !this.reserved.has(key) &&
          !this.topTaken.has(key) &&
          (!this.floorTaken.has(key) || this.surfaceCells.has(key))
      );
    }

    if (itemClaims.some(key => this.floorTaken.has(key))) return false;

    if (isSurfaceItem(decorId)) {
      // A table can be placed under an existing floor plant so the plant sits on top of it.
      return itemClaims.every(key => !this.reserved.has(key));
    }

    return !itemClaims.some(key => this.topTaken.has(key));
  }

  canPlace(placement: Placement): boolean {
    return (
      fitsInRoom(placement) &&
      this.isFree(placement) &&
      (this.extraRule ? this.extraRule(placement) : true)
    );
  }
}

export interface Resolved {
  placement: Placement;
  valid: boolean;
}

/** The single snap-and-validate used by drops, moves and previews. */
export function resolvePlacement(
  decorId: string,
  rotation: Rotation,
  pointer: GridPoint,
  others: Occupancy
): Resolved {
  const placement = {
    decorId,
    rotation,
    ...snap(decorId, rotation, pointer)
  };
  // A little slack, so things can be pushed right up against the walls.
  const valid = isOnFloor(pointer, -1) && others.canPlace(placement);
  return { placement, valid };
}

/** Nearest free snapped position within `radius` cells, if there is one. */
export function nearestFree(
  wanted: Placement,
  others: Occupancy,
  radius: number
): Placement | null {
  const { decorId, rotation } = wanted;
  const base = { decorId, rotation, ...snap(decorId, rotation, wanted) };
  const options: Array<{ placement: Placement; distance: number }> = [];
  for (let du = -radius; du <= radius; du++) {
    for (let dv = -radius; dv <= radius; dv++) {
      const placement = { ...base, u: base.u + du, v: base.v + dv };
      const distance = Math.hypot(
        placement.u - wanted.u,
        placement.v - wanted.v
      );
      options.push({ placement, distance });
    }
  }
  options.sort((a, b) => a.distance - b.distance);
  return options.find(o => others.canPlace(o.placement))?.placement ?? null;
}

/**
 * Turns clockwise around `home`. If the next quarter turn is blocked (even with a 1-cell nudge),
 * keeps trying subsequent facings (e.g. 180° in a narrow slot) before refusing.
 */
export function rotatePlacement(
  placement: Placement,
  others: Occupancy,
  home: GridPoint = homeOf(placement)
): Placement | null {
  const { rotations } = DECOR_SPECS[placement.decorId];
  let current = placement.rotation;
  for (let step = 1; step < rotations.length; step++) {
    current = nextRotation(placement.decorId, current);
    const wanted = fromHome(placement.decorId, current, home);
    const fitted = others.canPlace(wanted)
      ? wanted
      : nearestFree(wanted, others, 1);
    if (fitted) return fitted;
  }
  return null;
}
