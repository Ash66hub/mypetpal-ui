/**
 * The overworld map: a top-down tile grid authored as ASCII rows so it's easy to read and edit.
 * One character is one tile; see WORLD_LEGEND for what each character means.
 *
 * To change the world, edit WORLD_ROWS (keep every row the same width). Later this can be swapped
 * for a Tiled JSON import that produces the same WorldLayers.
 */

export const WORLD_TILE_SIZE = 32;

/** Frame indexes in the 'world-tiles' tileset texture (see world-tiles.ts). */
export enum WorldTile {
  Grass = 0,
  TallGrass = 1,
  Path = 2,
  Flowers = 3,
  Roof = 4,
  Wall = 5,
  Door = 6,
  Tree = 7,
  /** First of 16 fence frames: Fence + a mask of which neighbours are fence too. */
  Fence = 8,
  /** Alternative plain-grass tiles, mixed in so the field doesn't look stamped. */
  GrassB = 24,
  GrassC = 25,
  GrassD = 26
}

/** Plain grass looks; buildWorldLayers picks one per tile. */
export const GRASS_VARIANTS: readonly WorldTile[] = [
  WorldTile.Grass,
  WorldTile.GrassB,
  WorldTile.GrassC,
  WorldTile.GrassD
];

/** Fence neighbour bits, combined into the offset from WorldTile.Fence. */
export const FENCE_N = 1;
export const FENCE_E = 2;
export const FENCE_S = 4;
export const FENCE_W = 8;

export function fenceTile(mask: number): number {
  return WorldTile.Fence + mask;
}

export function isFenceTile(index: number): boolean {
  return index >= WorldTile.Fence && index < WorldTile.Fence + 16;
}

export const WORLD_TILE_COUNT = WorldTile.GrassD + 1;

/** Tiles the pet can't walk through. */
export const BLOCKING_TILES: readonly number[] = [
  WorldTile.Roof,
  WorldTile.Wall,
  WorldTile.Door,
  WorldTile.Tree,
  ...Array.from({ length: 16 }, (_, mask) => fenceTile(mask))
];

/**
 * Tiles that block the pet across their whole square. Fences aren't here: they only block where
 * the wood is (see fenceColliders), so the pet can walk right up to them.
 */
export const SOLID_TILES: readonly number[] = [
  WorldTile.Roof,
  WorldTile.Wall,
  WorldTile.Door
];

/**
 * The blocking box of a tree tile, in px within the tile: just the trunk and the lower canopy, so
 * the pet can walk right up to a tree from the sides and from behind it (the canopy is drawn over
 * the pet there; see WorldScene's per-tree depth sorting).
 */
export const TREE_COLLIDER: TileRect = { x: 10, y: 17, width: 12, height: 13 };

export interface TileRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where the rails and posts are drawn in a fence tile, in px from the tile's top-left. */
const FENCE_RAIL_LEFT = 12;
const FENCE_RAIL_RIGHT = 20;
/**
 * The top of the blocking part of a horizontal fence, just inside its upper rail: a pet coming
 * from above can walk right up behind the rails (the fence is then drawn over its feet).
 */
const FENCE_WOOD_TOP = 12;
/** The bottom of the horizontal rails and posts. */
export const FENCE_WOOD_BOTTOM = 24;

/**
 * The blocking boxes for a fence tile with neighbour `mask`, in px within the tile, shaped like
 * the wood: a horizontal run blocks only the band of its rails, so a pet can walk right up to it
 * from below or from behind; a vertical run blocks only its rail, so a pet can walk right up to it
 * from either side.
 */
export function fenceColliders(mask: number): TileRect[] {
  const size = WORLD_TILE_SIZE;
  const rects: TileRect[] = [];
  const horizontal = (mask & (FENCE_E | FENCE_W)) !== 0;
  const vertical = (mask & (FENCE_N | FENCE_S)) !== 0;
  if (horizontal) {
    const left = mask & FENCE_W ? 0 : FENCE_RAIL_LEFT;
    const right = mask & FENCE_E ? size : FENCE_RAIL_RIGHT;
    rects.push({
      x: left,
      y: FENCE_WOOD_TOP,
      width: right - left,
      height: FENCE_WOOD_BOTTOM - FENCE_WOOD_TOP
    });
  }
  if (vertical) {
    // The top end of a vertical run is a post, which a pet can get behind too.
    const top = mask & FENCE_N ? 0 : FENCE_WOOD_TOP;
    rects.push({
      x: FENCE_RAIL_LEFT,
      y: top,
      width: FENCE_RAIL_RIGHT - FENCE_RAIL_LEFT,
      height: size - top
    });
  }
  if (!horizontal && !vertical) {
    rects.push({
      x: FENCE_RAIL_LEFT,
      y: FENCE_WOOD_TOP,
      width: FENCE_RAIL_RIGHT - FENCE_RAIL_LEFT,
      height: FENCE_WOOD_BOTTOM - FENCE_WOOD_TOP
    });
  }
  return rects;
}

interface LegendEntry {
  /** What's drawn on the ground layer. */
  ground: WorldTile;
  /** What stands on top of it (blocking). 'fence' picks a fence piece from its neighbours. */
  obstacle?: WorldTile | 'fence';
}

export const WORLD_LEGEND: Readonly<Record<string, LegendEntry>> = {
  '.': { ground: WorldTile.Grass },
  ',': { ground: WorldTile.TallGrass },
  '=': { ground: WorldTile.Path },
  f: { ground: WorldTile.Flowers },
  '#': { ground: WorldTile.Grass, obstacle: 'fence' },
  T: { ground: WorldTile.Grass, obstacle: WorldTile.Tree },
  R: { ground: WorldTile.Grass, obstacle: WorldTile.Roof },
  H: { ground: WorldTile.Grass, obstacle: WorldTile.Wall },
  D: { ground: WorldTile.Path, obstacle: WorldTile.Door }
};

export const WORLD_ROWS: readonly string[] = [
  'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
  'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
  'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
  'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
  'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
  'TTTTT##################################TTTTT',
  'TTTTT#................................#TTTTT',
  'TTTTT#.......T...#.RRRRR.#............#TTTTT',
  'TTTTT#..T........#.RRRRR.#....,,,,,,,.#TTTTT',
  'TTTTT#...........#.HHDHH.#....,,,,,,,.#TTTTT',
  'TTTTT#...........#f.===.f#....,,,,,,,.#TTTTT',
  'TTTTT#....T......#f.===.f#....,,,,,,,.#TTTTT',
  'TTTTT#...........#...=...#....,,,,,,,.#TTTTT',
  'TTTTT#...........####=####............#TTTTT',
  'TTTTT#...............=................#TTTTT',
  'TTTTT#...............=......########..#TTTTT',
  'TTTTT#...T...........=......#......#..#TTTTT',
  'TTTTT#........T......=......#.T....#..#TTTTT',
  'TTTTT#...............=......#......#..#TTTTT',
  'TTTTT#...............=................#TTTTT',
  'TTTTT#.==============================.#TTTTT',
  'TTTTT#.........................=......#TTTTT',
  'TTTTT#.........................=......#TTTTT',
  'TTTTT#..,,,,,,,,...............=......#TTTTT',
  'TTTTT#..,,,,,,,,..........T....=.T....#TTTTT',
  'TTTTT#..,,,,,,,,...............=......#TTTTT',
  'TTTTT#..,,,,,,,,........T......=...T..#TTTTT',
  'TTTTT#.........................=......#TTTTT',
  'TTTTT##################################TTTTT',
  'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
  'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
  'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
  'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT',
  'TTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTTT'
];

export interface TilePoint {
  col: number;
  row: number;
}

/** A rectangle of tiles where something happens. Empty for now; NPCs and activities come later. */
export interface WorldZone {
  id: string;
  kind: 'npc' | 'encounter' | 'activity';
  rect: TilePoint & { cols: number; rows: number };
}

export const WORLD_ZONES: readonly WorldZone[] = [];

export interface WorldLayers {
  width: number;
  height: number;
  /** Tile indexes for the ground, [row][col]. */
  ground: number[][];
  /** Tile indexes for things standing on the ground, [row][col]; -1 where there's nothing. */
  obstacles: number[][];
}

export function buildWorldLayers(
  rows: readonly string[] = WORLD_ROWS
): WorldLayers {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const charAt = (col: number, row: number) => rows[row]?.[col];
  const isFence = (col: number, row: number) => charAt(col, row) === '#';

  const ground: number[][] = [];
  const obstacles: number[][] = [];
  rows.forEach((line, row) => {
    if (line.length !== width) {
      throw new Error(
        `World row ${row} is ${line.length} wide, expected ${width}`
      );
    }
    ground.push([]);
    obstacles.push([]);
    [...line].forEach((char, col) => {
      const entry = WORLD_LEGEND[char];
      if (!entry) {
        throw new Error(`Unknown world tile '${char}' at ${col},${row}`);
      }
      ground[row].push(
        entry.ground === WorldTile.Grass ? grassVariant(col, row) : entry.ground
      );
      let obstacle: number | 'fence' = entry.obstacle ?? -1;
      if (obstacle === 'fence') {
        obstacle = fenceTile(
          (isFence(col, row - 1) ? FENCE_N : 0) |
            (isFence(col + 1, row) ? FENCE_E : 0) |
            (isFence(col, row + 1) ? FENCE_S : 0) |
            (isFence(col - 1, row) ? FENCE_W : 0)
        );
      }
      obstacles[row].push(obstacle);
    });
  });
  return { width, height, ground, obstacles };
}

/** A stable pseudo-random grass look per tile: mostly the plain one, some of the others. */
export function grassVariant(col: number, row: number): WorldTile {
  const hash = (Math.imul(col, 73856093) ^ Math.imul(row, 19349663)) >>> 0;
  const roll = hash % 10;
  if (roll < 5) return WorldTile.Grass;
  if (roll < 7) return WorldTile.GrassB;
  if (roll < 9) return WorldTile.GrassC;
  return WorldTile.GrassD;
}

export function isGrassTile(index: number): boolean {
  return GRASS_VARIANTS.includes(index);
}

export function findTile(
  char: string,
  rows: readonly string[] = WORLD_ROWS
): TilePoint {
  for (let row = 0; row < rows.length; row++) {
    const col = rows[row].indexOf(char);
    if (col >= 0) return { col, row };
  }
  throw new Error(`No '${char}' tile in the world map`);
}

export function isBlockedTile(
  layers: WorldLayers,
  { col, row }: TilePoint
): boolean {
  if (col < 0 || row < 0 || col >= layers.width || row >= layers.height) {
    return true;
  }
  return BLOCKING_TILES.includes(layers.obstacles[row][col]);
}

/** The house's front door; walking up into it goes back inside. */
export const HOUSE_DOOR_TILE: TilePoint = findTile('D');

/** Where the pet appears when it walks out of the house: just below the door. */
export const WORLD_SPAWN_FROM_HOUSE: TilePoint = {
  col: HOUSE_DOOR_TILE.col,
  row: HOUSE_DOOR_TILE.row + 1
};

export function tileCenter({ col, row }: TilePoint): { x: number; y: number } {
  return {
    x: (col + 0.5) * WORLD_TILE_SIZE,
    y: (row + 0.5) * WORLD_TILE_SIZE
  };
}

export function tileAt(x: number, y: number): TilePoint {
  return {
    col: Math.floor(x / WORLD_TILE_SIZE),
    row: Math.floor(y / WORLD_TILE_SIZE)
  };
}
