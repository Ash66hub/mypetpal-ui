/**
 * Overworld maps: top-down tile grids authored as ASCII rows so they're easy to read and edit. One
 * character is one tile; see WORLD_LEGEND for what each character means. Every world's rows (in
 * worlds/) are built from this one set of tiles, so add new kinds of ground or obstacle here, and
 * draw them in world-tiles.ts.
 *
 * Keep every row the same width. The camera stops at the map's edges, so leave a few rows of scenery
 * past anywhere it should be able to centre on. Later this can be swapped for a Tiled JSON import
 * that produces the same WorldLayers.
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
  GrassD = 26,
  /** River water, and its top row where it meets the meadow's bank. */
  Water = 27,
  WaterBank = 28,
  /** Planks over water, which the pet can walk on. */
  Dock = 29,
  /** The beach on the far side, and its top row where the river laps at it. */
  Sand = 30,
  SandShore = 31,
  Palm = 32,
  /** Water without ripples, mixed in so the river doesn't look stamped. */
  WaterCalm = 33,
  /** Sand the sea has just left: the tide line, and the sand bar out to the lighthouse. */
  WetSand = 34,
  /** A shallow pool among the rocks. */
  TidePool = 35,
  Rock = 36,
  /** Planks laid over the sand. */
  Boardwalk = 37,
  /** Sand with tufts of beach grass, in the dunes. */
  DuneGrass = 38,
  /** The sea's edge, where waves break on the sand above it. */
  Surf = 39,
  /** The lighthouse, top to bottom: the lantern, the tower and the base with its door. */
  LighthouseLantern = 40,
  LighthouseTower = 41,
  LighthouseDoor = 42,
  /** Grass on the far side of a river, with the river lapping at its top edge. */
  GrassShore = 43,
  /** The sea, which is greener than the river, and its version without ripples. */
  Sea = 44,
  SeaCalm = 45,
  /** Marina's pride and joy. */
  Sandcastle = 46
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

export const WORLD_TILE_COUNT = WorldTile.Sandcastle + 1;

export const WATER_TILES: readonly number[] = [
  WorldTile.Water,
  WorldTile.WaterCalm,
  WorldTile.WaterBank,
  WorldTile.Surf,
  WorldTile.Sea,
  WorldTile.SeaCalm
];

/**
 * The upper parts of tall things, like the lighthouse's tower. They don't block the pet, which can
 * walk behind them, and they're drawn over it there; only the tile at the bottom blocks.
 */
export const OVERHEAD_TILES: readonly number[] = [
  WorldTile.LighthouseLantern,
  WorldTile.LighthouseTower
];

/** Tiles the pet can't walk through. */
export const BLOCKING_TILES: readonly number[] = [
  WorldTile.Roof,
  WorldTile.Wall,
  WorldTile.Door,
  WorldTile.Tree,
  ...WATER_TILES,
  WorldTile.Palm,
  WorldTile.Rock,
  WorldTile.LighthouseDoor,
  WorldTile.Sandcastle,
  ...Array.from({ length: 16 }, (_, mask) => fenceTile(mask))
];

/**
 * Tiles that block the pet across their whole square. Fences aren't here: they only block where
 * the wood is (see fenceColliders), so the pet can walk right up to them.
 */
export const SOLID_TILES: readonly number[] = [
  WorldTile.Roof,
  WorldTile.Wall,
  WorldTile.Door,
  ...WATER_TILES,
  WorldTile.Rock,
  WorldTile.LighthouseDoor,
  WorldTile.Sandcastle
];

/**
 * The blocking box of a tree tile, in px within the tile: just the trunk and the lower canopy, so
 * the pet can walk right up to a tree from the sides and from behind it (the canopy is drawn over
 * the pet there; see WorldScene's per-tree depth sorting).
 */
export const TREE_COLLIDER: TileRect = { x: 10, y: 17, width: 12, height: 13 };
/** A palm's is just the bottom of its trunk. */
export const PALM_COLLIDER: TileRect = { x: 12, y: 20, width: 8, height: 10 };

/**
 * Trees and palms only block at their trunks: the pet can walk right up to them, and behind them,
 * where they're drawn over it (see WorldScene's per-tree depth sorting).
 */
export function trunkCollider(index: number): TileRect | null {
  if (index === WorldTile.Tree) return TREE_COLLIDER;
  if (index === WorldTile.Palm) return PALM_COLLIDER;
  return null;
}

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
  D: { ground: WorldTile.Path, obstacle: WorldTile.Door },
  W: { ground: WorldTile.Water, obstacle: WorldTile.Water },
  d: { ground: WorldTile.Dock },
  s: { ground: WorldTile.Sand },
  P: { ground: WorldTile.Sand, obstacle: WorldTile.Palm },
  O: { ground: WorldTile.Water, obstacle: WorldTile.Water },
  w: { ground: WorldTile.WetSand },
  p: { ground: WorldTile.TidePool },
  r: { ground: WorldTile.Sand, obstacle: WorldTile.Rock },
  b: { ground: WorldTile.Boardwalk },
  g: { ground: WorldTile.DuneGrass },
  l: { ground: WorldTile.Sand, obstacle: WorldTile.LighthouseLantern },
  I: { ground: WorldTile.Sand, obstacle: WorldTile.LighthouseTower },
  L: { ground: WorldTile.Sand, obstacle: WorldTile.LighthouseDoor },
  c: { ground: WorldTile.Sand, obstacle: WorldTile.Sandcastle }
};

export interface TilePoint {
  col: number;
  row: number;
}

export interface WorldLayers {
  width: number;
  height: number;
  /** Tile indexes for the ground, [row][col]. */
  ground: number[][];
  /** Tile indexes for things standing on the ground, [row][col]; -1 where there's nothing. */
  obstacles: number[][];
}

export function buildWorldLayers(rows: readonly string[]): WorldLayers {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const charAt = (col: number, row: number) => rows[row]?.[col];
  const isRiver = (char: string) => char === 'W' || char === 'd';
  // Piers stand in the sea, so waves don't break against their ends
  const isSea = (char: string) => char === 'O' || char === 'W' || char === 'd';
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
      // The river's banks: its top row, and the sand along its bottom.
      const above = charAt(col, row - 1);
      let obstacle: number | 'fence' = entry.obstacle ?? -1;
      if (char === 'W') {
        const isBank = above !== undefined && !isRiver(above);
        obstacle = isBank ? WorldTile.WaterBank : waterVariant(col, row);
        ground[row][col] = obstacle;
      } else if (char === 'O') {
        // The sea: waves break where it meets the land above it.
        const isSurf = above !== undefined && !isSea(above);
        obstacle = isSurf ? WorldTile.Surf : seaVariant(col, row);
        ground[row][col] = obstacle;
      } else if (entry.ground === WorldTile.Grass && above === 'W') {
        ground[row][col] = WorldTile.GrassShore;
      } else if (entry.ground === WorldTile.Sand && above === 'W') {
        ground[row][col] = WorldTile.SandShore;
      }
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

/** Mostly calm water, with ripples here and there (also stable per tile). */
function waterVariant(col: number, row: number): WorldTile {
  return grassVariant(col, row) === WorldTile.GrassB
    ? WorldTile.Water
    : WorldTile.WaterCalm;
}

/** The same for the sea. */
function seaVariant(col: number, row: number): WorldTile {
  return waterVariant(col, row) === WorldTile.Water
    ? WorldTile.Sea
    : WorldTile.SeaCalm;
}

export function isGrassTile(index: number): boolean {
  return GRASS_VARIANTS.includes(index);
}

/** The first tile of a kind in a map, reading from the top left. */
export function findTile(char: string, rows: readonly string[]): TilePoint {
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
