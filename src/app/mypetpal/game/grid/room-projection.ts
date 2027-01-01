import {
  CELL_HALF_H,
  CELL_HALF_W,
  FLOOR_ORIGIN,
  GRID_COLS,
  GRID_ROWS,
  SPRITE_SCALE
} from './decor-manifest';
import { GridPoint } from './grid-types';

export { GRID_COLS, GRID_ROWS, SPRITE_SCALE };

/** Keeps the pet's feet this far (in cells) off the very edge of the floor. */
export const FLOOR_MARGIN = 0.14;

/** A pet sprite's feet, in world px below its centre. */
export const PET_FOOT_Y = 10;

/** Where the straightened room images (assets/rooms/v2) sit in the world. */
export const ROOM_IMAGE = {
  x: 700,
  y: 812,
  scale: 7 / 16
} as const;

export function toWorld({ u, v }: GridPoint): { x: number; y: number } {
  return {
    x: FLOOR_ORIGIN.x + (u - v) * CELL_HALF_W,
    y: FLOOR_ORIGIN.y + (u + v) * CELL_HALF_H
  };
}

export function toGrid(x: number, y: number): GridPoint {
  const across = (x - FLOOR_ORIGIN.x) / CELL_HALF_W;
  const down = (y - FLOOR_ORIGIN.y) / CELL_HALF_H;
  return { u: (across + down) / 2, v: (down - across) / 2 };
}

export function isOnFloor({ u, v }: GridPoint, margin = 0): boolean {
  return (
    u >= margin &&
    v >= margin &&
    u <= GRID_COLS - margin &&
    v <= GRID_ROWS - margin
  );
}

export function petFoot(x: number, y: number): GridPoint {
  return toGrid(x, y + PET_FOOT_Y);
}

export function petAtFoot(point: GridPoint): { x: number; y: number } {
  const { x, y } = toWorld(point);
  return { x, y: y - PET_FOOT_Y };
}
