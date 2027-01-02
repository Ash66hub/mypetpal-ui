import * as Phaser from 'phaser';
import {
  FENCE_E,
  FENCE_N,
  FENCE_S,
  FENCE_W,
  WORLD_TILE_COUNT,
  WORLD_TILE_SIZE,
  WorldTile,
  isFenceTile
} from './world-map';

/**
 * Texture key of the overworld tileset. To switch to real art, load a PNG strip under this key
 * (frames in WorldTile order, WORLD_TILE_SIZE px each) before WorldScene creates its map.
 */
export const WORLD_TILESET_KEY = 'world-tiles';

/** Tiles are drawn on a 16×16 grid of chunky "pixels", each ART_PX screen px wide. */
const ART_GRID = 16;
const ART_PX = WORLD_TILE_SIZE / ART_GRID;

const C = {
  grass: '#6ab04c',
  grassDark: '#5aa141',
  grassLight: '#7fc25d',
  tallBase: '#3b8b2f',
  tallOutline: '#2a6b21',
  tallMid: '#48a337',
  tallLight: '#66bd4c',
  tallTip: '#8fd86f',
  path: '#d9b77a',
  pathDark: '#c0995a',
  pathLight: '#ead19f',
  wood: '#a0673a',
  woodDark: '#6b3f1f',
  woodLight: '#c98b55',
  roof: '#c0392b',
  roofDark: '#8e2a1f',
  roofLight: '#e05a48',
  wall: '#f3e3c3',
  wallDark: '#cdb88f',
  window: '#7fc8f0',
  windowLight: '#d4f0ff',
  door: '#7a4a26',
  doorDark: '#4f2e16',
  knob: '#f1c40f',
  leaves: '#2e7d32',
  leavesDark: '#1b5e20',
  leavesLight: '#4caf50',
  trunk: '#5d4037',
  flowerRed: '#e74c3c',
  flowerYellow: '#f9d71c',
  flowerWhite: '#fdfdfd',
  water: '#3d8fd1',
  waterDark: '#2f78b8',
  waterLight: '#6bb4e8',
  foam: '#d8f1fb',
  bank: '#8a6a3c',
  sand: '#f0d898',
  sandDark: '#dcbf78',
  sandLight: '#fae9bb',
  sandWet: '#cfae6c',
  sandWetDark: '#b8965a',
  coconut: '#6d4526',
  rock: '#8a8f98',
  rockDark: '#5f646d',
  rockLight: '#b3b8c0',
  pool: '#4fa8c9',
  poolDeep: '#3b8db0',
  weed: '#4e8a3a',
  duneGrass: '#9cb54a',
  duneGrassDark: '#6f8a2e',
  tower: '#f4f1ea',
  towerShade: '#d6d0c4',
  stripe: '#c0392b',
  stripeDark: '#8e2a1f',
  lamp: '#5c5c5c',
  glass: '#a9d8ec',
  sea: '#2a9db5',
  seaDark: '#1f84a0',
  seaLight: '#5cc4d6'
} as const;

/** A single blade of grass kicked up while walking through tall grass. */
export const WORLD_LEAF_KEY = 'world-grass-leaf';

/** Creates the generated tileset once per game; later calls are no-ops. */
export function ensureWorldTileset(scene: Phaser.Scene): void {
  if (scene.textures.exists(WORLD_TILESET_KEY)) return;

  const texture = scene.textures.createCanvas(
    WORLD_TILESET_KEY,
    WORLD_TILE_SIZE * WORLD_TILE_COUNT,
    WORLD_TILE_SIZE
  );
  if (!texture) return;
  const ctx = texture.getContext();
  ctx.imageSmoothingEnabled = false;

  for (let index = 0; index < WORLD_TILE_COUNT; index++) {
    ctx.save();
    ctx.translate(index * WORLD_TILE_SIZE, 0);
    drawTile(ctx, index as WorldTile);
    ctx.restore();
    texture.add(
      index,
      0,
      index * WORLD_TILE_SIZE,
      0,
      WORLD_TILE_SIZE,
      WORLD_TILE_SIZE
    );
  }
  texture.refresh();
}

type Paint = (
  x: number,
  y: number,
  color: string,
  w?: number,
  h?: number
) => void;

/** Exterior house paint palettes loosely matched to the interior room art (room1..room3). */
export interface HouseExteriorPalette {
  roof: string;
  roofDark: string;
  roofLight: string;
  wall: string;
  wallDark: string;
  door: string;
  doorDark: string;
}

const DEFAULT_HOUSE_EXTERIOR: HouseExteriorPalette = {
  roof: C.roof,
  roofDark: C.roofDark,
  roofLight: C.roofLight,
  wall: C.wall,
  wallDark: C.wallDark,
  door: C.door,
  doorDark: C.doorDark
};

export const HOUSE_EXTERIORS: Readonly<Record<string, HouseExteriorPalette>> = {
  room1: {
    roof: '#c0392b',
    roofDark: '#8e2a1f',
    roofLight: '#e05a48',
    wall: '#b8d8c6',
    wallDark: '#8fb49f',
    door: '#7a4a26',
    doorDark: '#4f2e16'
  },
  room2: {
    roof: '#7f3b26',
    roofDark: '#582516',
    roofLight: '#a4543a',
    wall: '#d6885c',
    wallDark: '#a65f3a',
    door: '#5c3520',
    doorDark: '#3a1f11'
  },
  room3: {
    roof: '#384252',
    roofDark: '#222933',
    roofLight: '#536175',
    wall: '#315575',
    wallDark: '#1e384f',
    door: '#9b7028',
    doorDark: '#6a4a16'
  }
};

export function houseExteriorFor(roomKey?: string): HouseExteriorPalette {
  return (roomKey && HOUSE_EXTERIORS[roomKey]) || DEFAULT_HOUSE_EXTERIOR;
}

/**
 * Redraws the house's roof, wall and door tiles on the shared tileset so the exterior loosely
 * matches the player's chosen interior room (`room1`, `room2`, or `room3`).
 */
export function applyHouseExterior(
  scene: Phaser.Scene,
  roomKey?: string
): void {
  const texture = scene.textures.get(
    WORLD_TILESET_KEY
  ) as Phaser.Textures.CanvasTexture;
  const ctx = texture?.getContext?.();
  if (!ctx) return;
  const palette = houseExteriorFor(roomKey);
  ctx.imageSmoothingEnabled = false;
  for (const tile of [WorldTile.Roof, WorldTile.Wall, WorldTile.Door]) {
    const left = tile * WORLD_TILE_SIZE;
    ctx.clearRect(left, 0, WORLD_TILE_SIZE, WORLD_TILE_SIZE);
    ctx.save();
    ctx.translate(left, 0);
    drawTile(ctx, tile, palette);
    ctx.restore();
  }
  texture.refresh();
}

function drawTile(
  ctx: CanvasRenderingContext2D,
  tile: WorldTile,
  house: HouseExteriorPalette = DEFAULT_HOUSE_EXTERIOR
): void {
  const px: Paint = (x, y, color, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x * ART_PX, y * ART_PX, w * ART_PX, h * ART_PX);
  };
  // Grass is drawn at full resolution (1 px per art px) so it looks finer than the rest.
  const fine: Paint = (x, y, color, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
  };
  if (isFenceTile(tile)) {
    drawFence(px, tile - WorldTile.Fence);
    return;
  }
  // Same pattern every time, so tiles look identical on every load.
  const random = seeded(7 + tile * 131);
  const speckle = (count: number, colors: string[]) => {
    for (let i = 0; i < count; i++) {
      px(random(ART_GRID), random(ART_GRID), colors[i % colors.length]);
    }
  };
  const grass = () => drawGrass(fine, random, 0);

  switch (tile) {
    case WorldTile.Grass:
    case WorldTile.GrassB:
    case WorldTile.GrassC:
    case WorldTile.GrassD:
      drawGrass(
        fine,
        random,
        tile === WorldTile.Grass ? 0 : tile - WorldTile.GrassB + 1
      );
      break;

    case WorldTile.TallGrass:
      drawTallGrass(fine, 0);
      break;

    case WorldTile.Path:
      px(0, 0, C.path, ART_GRID, ART_GRID);
      speckle(12, [C.pathDark, C.pathLight]);
      break;

    case WorldTile.Flowers:
      grass();
      for (const [x, y, color] of [
        [3, 3, C.flowerRed],
        [11, 2, C.flowerYellow],
        [7, 8, C.flowerWhite],
        [2, 12, C.flowerYellow],
        [12, 11, C.flowerRed]
      ] as const) {
        px(x, y - 1, color);
        px(x - 1, y, color);
        px(x + 1, y, color);
        px(x, y + 1, color);
        px(x, y, C.flowerYellow === color ? C.flowerRed : C.flowerYellow);
      }
      break;

    case WorldTile.Roof:
      px(0, 0, house.roof, ART_GRID, ART_GRID);
      for (let y = 3; y < ART_GRID; y += 4) {
        px(0, y, house.roofDark, ART_GRID, 1);
        for (let x = y % 8 === 3 ? 0 : 4; x < ART_GRID; x += 8) {
          px(x, y - 3, house.roofDark, 1, 3);
        }
      }
      px(0, 0, house.roofLight, ART_GRID, 1);
      break;

    case WorldTile.Wall:
      px(0, 0, house.wall, ART_GRID, ART_GRID);
      px(0, 0, house.roofDark, ART_GRID, 2); // shadow under the eaves
      px(0, 14, house.wallDark, ART_GRID, 2);
      // A window.
      px(4, 4, C.woodDark, 8, 8);
      px(5, 5, C.window, 6, 6);
      px(5, 5, C.windowLight, 2, 2);
      px(7, 5, C.woodDark, 1, 6);
      px(5, 7, C.woodDark, 6, 1);
      break;

    case WorldTile.Door:
      px(0, 0, house.wall, ART_GRID, ART_GRID);
      px(0, 0, house.roofDark, ART_GRID, 2);
      px(3, 3, house.doorDark, 10, 13);
      px(4, 4, house.door, 8, 12);
      px(4, 4, C.woodLight, 8, 1);
      px(10, 10, C.knob);
      break;

    case WorldTile.Tree:
      // Transparent around the canopy so the grass below shows through.
      px(7, 11, C.trunk, 2, 4);
      px(3, 14, 'rgba(0,0,0,0.2)', 10, 2);
      px(3, 2, C.leavesDark, 10, 10);
      px(2, 3, C.leavesDark, 12, 8);
      px(4, 1, C.leavesDark, 8, 1);
      px(4, 2, C.leaves, 8, 8);
      px(3, 3, C.leaves, 10, 6);
      px(5, 3, C.leavesLight, 3, 2);
      px(9, 5, C.leavesLight, 2, 2);
      break;

    case WorldTile.Water:
      drawWater(px, C.water, C.waterDark, C.waterLight);
      break;

    case WorldTile.WaterCalm:
      px(0, 0, C.water, ART_GRID, ART_GRID);
      break;

    case WorldTile.WaterBank:
      px(0, 0, C.water, ART_GRID, ART_GRID);
      // The meadow's edge drops into the river.
      px(0, 0, C.grassDark, ART_GRID, 1);
      px(0, 1, C.bank, ART_GRID, 2);
      px(0, 3, C.waterDark, ART_GRID, 1);
      for (const x of [2, 7, 13]) px(x, 1, C.grassDark);
      break;

    case WorldTile.Dock:
      px(0, 0, C.woodDark, ART_GRID, ART_GRID);
      for (let y = 0; y < ART_GRID; y += 4) {
        px(1, y, C.woodLight, 14, 1);
        px(1, y + 1, C.wood, 14, 2);
        px(1, y + 3, C.woodDark, 14, 1);
      }
      for (const x of [1, 13]) px(x, 6, C.woodDark, 2, 3);
      break;

    case WorldTile.Sand:
      px(0, 0, C.sand, ART_GRID, ART_GRID);
      speckle(9, [C.sandDark, C.sandLight]);
      break;

    case WorldTile.SandShore:
      px(0, 0, C.sand, ART_GRID, ART_GRID);
      speckle(7, [C.sandDark, C.sandLight]);
      px(0, 0, C.water, ART_GRID, 1);
      px(0, 1, C.foam, ART_GRID, 1);
      px(2, 2, C.foam, 4, 1);
      px(10, 2, C.foam, 3, 1);
      px(0, 3, C.sandWet, ART_GRID, 1);
      break;

    case WorldTile.Palm:
      // Transparent around the palm so the sand below shows through.
      px(5, 14, 'rgba(0,0,0,0.18)', 7, 1);
      px(7, 6, C.woodDark, 2, 9);
      px(7, 7, C.woodLight, 1, 1);
      px(7, 10, C.woodLight, 1, 1);
      px(7, 13, C.woodLight, 1, 1);
      px(2, 3, C.leavesDark, 12, 2);
      px(1, 5, C.leavesDark, 3, 2);
      px(12, 5, C.leavesDark, 3, 2);
      px(4, 1, C.leavesDark, 3, 2);
      px(9, 1, C.leavesDark, 3, 2);
      px(3, 3, C.leavesLight, 4, 1);
      px(9, 3, C.leavesLight, 4, 1);
      px(6, 2, C.leaves, 4, 3);
      px(6, 5, C.coconut);
      px(9, 5, C.coconut);
      break;

    case WorldTile.WetSand:
      px(0, 0, C.sandWet, ART_GRID, ART_GRID);
      speckle(8, [C.sandWetDark, C.sand]);
      break;

    case WorldTile.TidePool:
      px(0, 0, C.rockDark, ART_GRID, ART_GRID);
      px(1, 1, C.pool, 14, 14);
      px(3, 4, C.poolDeep, 9, 7);
      px(2, 2, C.waterLight, 3, 1);
      px(11, 12, C.waterLight, 2, 1);
      px(12, 3, C.weed, 1, 3);
      px(4, 12, C.weed, 2, 1);
      break;

    case WorldTile.Rock:
      // Transparent at the corners so the sand shows round the boulder.
      px(1, 13, 'rgba(0,0,0,0.2)', 14, 2);
      px(2, 3, C.rockDark, 12, 11);
      px(1, 5, C.rockDark, 14, 7);
      px(3, 2, C.rockDark, 10, 1);
      px(3, 3, C.rock, 10, 9);
      px(2, 5, C.rock, 12, 5);
      px(4, 3, C.rockLight, 4, 2);
      px(3, 5, C.rockLight, 2, 1);
      px(9, 8, C.rockDark, 3, 1);
      break;

    case WorldTile.Boardwalk:
      px(0, 0, C.sand, ART_GRID, ART_GRID);
      for (let x = 0; x < ART_GRID; x += 4) {
        px(x, 1, C.woodLight, 1, 14);
        px(x + 1, 1, C.wood, 2, 14);
        px(x + 3, 1, C.woodDark, 1, 14);
      }
      px(0, 15, 'rgba(0,0,0,0.2)', ART_GRID, 1);
      break;

    case WorldTile.DuneGrass:
      px(0, 0, C.sand, ART_GRID, ART_GRID);
      speckle(6, [C.sandDark, C.sandLight]);
      for (const [x, y] of [
        [2, 4],
        [9, 2],
        [12, 9],
        [4, 12]
      ] as const) {
        px(x, y, C.duneGrassDark, 1, 3);
        px(x - 1, y + 1, C.duneGrass, 1, 2);
        px(x + 1, y, C.duneGrass, 1, 3);
        px(x + 2, y + 1, C.duneGrassDark, 1, 2);
      }
      break;

    case WorldTile.Surf:
      px(0, 0, C.sea, ART_GRID, ART_GRID);
      // Wet sand, then waves breaking on it.
      px(0, 0, C.sandWet, ART_GRID, 2);
      px(0, 2, C.foam, ART_GRID, 1);
      px(1, 3, C.foam, 5, 1);
      px(9, 3, C.foam, 4, 1);
      px(3, 4, C.seaLight, 3, 1);
      px(11, 5, C.seaLight, 3, 1);
      px(6, 9, C.seaDark, 4, 1);
      break;

    case WorldTile.Sea:
      drawWater(px, C.sea, C.seaDark, C.seaLight);
      break;

    case WorldTile.SeaCalm:
      px(0, 0, C.sea, ART_GRID, ART_GRID);
      break;

    case WorldTile.Sandcastle:
      // Transparent round the castle, so the sand shows
      px(1, 14, 'rgba(0,0,0,0.18)', 14, 2);
      px(2, 8, C.sandDark, 12, 7);
      px(3, 9, C.sand, 10, 5);
      // Two towers, with battlements
      for (const x of [1, 11]) {
        px(x, 4, C.sandDark, 4, 11);
        px(x + 1, 5, C.sandLight, 2, 9);
        px(x, 3, C.sandDark, 1, 1);
        px(x + 3, 3, C.sandDark, 1, 1);
      }
      for (const x of [6, 9]) px(x, 7, C.sandDark, 1, 1);
      px(7, 11, C.woodDark, 2, 3);
      // A little flag
      px(12, 0, C.woodDark, 1, 4);
      px(13, 0, C.roof, 2, 2);
      break;

    case WorldTile.GrassShore:
      grass();
      // The river laps at the top, over a muddy edge.
      px(0, 0, C.water, ART_GRID, 2);
      px(0, 2, C.foam, ART_GRID, 1);
      px(0, 3, C.bank, ART_GRID, 1);
      for (const x of [3, 9, 14]) px(x, 4, C.grassDark);
      break;

    case WorldTile.LighthouseLantern:
      // Transparent round the lamp room, so the sky (sand) shows behind it.
      px(7, 0, C.stripeDark, 2, 1);
      px(5, 1, C.stripe, 6, 2);
      px(4, 3, C.stripeDark, 8, 1);
      px(5, 4, C.lamp, 6, 6);
      px(6, 5, C.glass, 4, 4);
      px(6, 5, C.flowerWhite, 1, 2);
      px(3, 10, C.lamp, 10, 2);
      px(4, 12, C.tower, 8, 4);
      px(10, 12, C.towerShade, 2, 4);
      break;

    case WorldTile.LighthouseTower:
      px(4, 0, C.tower, 8, ART_GRID);
      px(10, 0, C.towerShade, 2, ART_GRID);
      px(4, 4, C.stripe, 8, 4);
      px(10, 4, C.stripeDark, 2, 4);
      px(4, 12, C.stripe, 8, 4);
      px(10, 12, C.stripeDark, 2, 4);
      px(7, 9, C.woodDark, 2, 2);
      px(7, 9, C.window, 1, 1);
      break;

    case WorldTile.LighthouseDoor:
      px(2, 14, 'rgba(0,0,0,0.2)', 12, 2);
      px(3, 0, C.tower, 10, 15);
      px(11, 0, C.towerShade, 2, 15);
      px(3, 0, C.stripe, 10, 3);
      px(11, 0, C.stripeDark, 2, 3);
      px(6, 7, C.doorDark, 4, 8);
      px(7, 8, C.door, 2, 7);
      px(8, 11, C.knob);
      break;
  }
}

/** Still water with a few ripples, in river or sea colours (WorldScene adds the moving glints). */
function drawWater(px: Paint, base: string, dark: string, light: string): void {
  px(0, 0, base, ART_GRID, ART_GRID);
  px(2, 4, dark, 5, 1);
  px(10, 7, dark, 4, 1);
  px(4, 11, dark, 4, 1);
  px(12, 14, dark, 3, 1);
  px(3, 3, light, 3, 1);
  px(11, 6, light, 2, 1);
}

/** A fence piece whose rails run only towards the neighbouring fence tiles in `mask`. */
function drawFence(px: Paint, mask: number): void {
  const n = (mask & FENCE_N) !== 0;
  const e = (mask & FENCE_E) !== 0;
  const s = (mask & FENCE_S) !== 0;
  const w = (mask & FENCE_W) !== 0;

  if (e || w) {
    // Two rails running left-right.
    const x0 = w ? 0 : 7;
    const span = (e ? ART_GRID : 9) - x0;
    px(x0, 5, C.wood, span, 1);
    px(x0, 6, C.woodDark, span, 1);
    px(x0, 9, C.wood, span, 1);
    px(x0, 10, C.woodDark, span, 1);
    px(x0, 13, 'rgba(0,0,0,0.18)', span, 1);
  }
  if (n || s) {
    // A rail running top-bottom down the middle.
    const y0 = n ? 0 : 7;
    const span = (s ? ART_GRID : 9) - y0;
    px(6, y0, C.wood, 1, span);
    px(7, y0, C.woodLight, 2, span);
    px(9, y0, C.woodDark, 1, span);
  }

  if (e && w && !n && !s) {
    // Straight left-right run: two posts.
    for (const x of [2, 12]) {
      px(x, 2, C.woodLight, 2, 1);
      px(x, 3, C.wood, 2, 10);
      px(x + 1, 3, C.woodDark, 1, 10);
    }
  } else if (n && s && !e && !w) {
    // Straight top-bottom run: post caps along the rail.
    for (const y of [2, 11]) {
      px(5, y, C.woodLight, 6, 1);
      px(5, y + 1, C.wood, 6, 2);
      px(5, y + 3, C.woodDark, 6, 1);
    }
  } else {
    // Corner, junction, end or lone post.
    px(6, 2, C.woodLight, 4, 1);
    px(6, 3, C.wood, 4, 9);
    px(9, 3, C.woodDark, 1, 9);
    px(6, 12, 'rgba(0,0,0,0.18)', 4, 1);
  }
}

/** A small deterministic random generator: random(n) gives an integer in [0, n). */
function seeded(seed: number): (n: number) => number {
  let state = seed;
  return n => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return (state >>> 8) % n;
  };
}

/**
 * Plain grass, drawn at full resolution (`px` paints single screen px): a flat field with a few
 * thin three-bladed sprigs. `variant` moves the sprigs around; variant 3 adds a tiny daisy.
 */
function drawGrass(
  px: Paint,
  random: (n: number) => number,
  variant: number
): void {
  const size = WORLD_TILE_SIZE;
  const put = (x: number, y: number, color: string) =>
    px(((x % size) + size) % size, y, color);
  px(0, 0, C.grass, size, size);
  const sprigs = variant === 0 ? 5 : 4;
  for (let i = 0; i < sprigs; i++) {
    const x = random(size);
    const y = 3 + random(size - 3);
    put(x, y, C.grassDark);
    put(x, y - 1, C.grassDark);
    put(x - 1, y - 2, C.grassDark);
    put(x + 1, y, C.grassDark);
    put(x + 1, y - 1, C.grassDark);
    put(x + 1, y - 2, C.grassDark);
    put(x + 1, y - 3, C.grassLight);
    put(x + 2, y, C.grassDark);
    put(x + 2, y - 1, C.grassDark);
    put(x + 3, y - 2, C.grassLight);
  }
  if (variant === 3) {
    // A tiny daisy (in 2-px dots, like the other small details).
    const x = 4 + random(size - 10);
    const y = 4 + random(size - 10);
    px(x, y - 2, C.flowerWhite, 2, 2);
    px(x - 2, y, C.flowerWhite, 2, 2);
    px(x + 2, y, C.flowerWhite, 2, 2);
    px(x, y + 2, C.flowerWhite, 2, 2);
    px(x, y, C.flowerYellow, 2, 2);
  }
}

/** Column heights of one tall-grass bunch (full-res px): a jagged top with two blade peaks. */
const BUNCH_HEIGHTS = [3, 7, 10, 6, 4, 8, 5];
/** The tallest blade of each group; their tips lean with the breeze. */
const BUNCH_PEAKS = [2, 5];
/** Columns with a lighter face, which gives each bunch some shading. */
const BUNCH_LIT = new Set([1, 2, 5]);
/** Four bunches per row, rows 8 px apart, every other row shifted half a bunch. */
const BUNCH_SPACING = 8;

/**
 * Tall grass, drawn at full resolution: outlined bunches of blades in staggered rows over a
 * shadowy base. The tile is a window onto an endless field, so bunches from neighbouring tiles
 * that reach into it are drawn too, and tiles join without seams. `lean` (-1, 0 or 1) moves the
 * peak blade tips one px sideways, for the breeze.
 */
function drawTallGrass(px: Paint, lean: number): void {
  const size = WORLD_TILE_SIZE;
  const put = (x: number, y: number, color: string) => {
    if (x >= 0 && x < size && y >= 0 && y < size) px(x, y, color);
  };
  px(0, 0, C.tallBase, size, size);

  for (let row = -1; row <= size / BUNCH_SPACING; row++) {
    const bottom = row * BUNCH_SPACING + BUNCH_SPACING - 1;
    const shift = row % 2 === 0 ? 0 : BUNCH_SPACING / 2;
    for (let col = -1; col <= size / BUNCH_SPACING; col++) {
      const left = col * BUNCH_SPACING + shift;
      const bunch = new Map<string, string>();
      const set = (x: number, y: number, color: string) =>
        bunch.set(`${x},${y}`, color);
      BUNCH_HEIGHTS.forEach((height, i) => {
        for (let k = 0; k < height; k++) {
          const color =
            k === height - 1
              ? BUNCH_PEAKS.includes(i)
                ? C.tallTip
                : C.tallLight
              : k === 0
                ? C.tallBase
                : BUNCH_LIT.has(i) && k > 1
                  ? C.tallLight
                  : C.tallMid;
          set(left + i, bottom - k, color);
        }
      });
      if (lean !== 0) {
        for (const i of BUNCH_PEAKS) {
          const y = bottom - BUNCH_HEIGHTS[i] + 1;
          bunch.delete(`${left + i},${y}`);
          set(left + i + lean, y, C.tallTip);
        }
      }

      // Outline the bunch on its sides and top, then paint it over the rows behind it.
      for (const key of bunch.keys()) {
        const [x, y] = key.split(',').map(Number);
        for (const [nx, ny] of [
          [x - 1, y],
          [x + 1, y],
          [x, y - 1]
        ]) {
          if (!bunch.has(`${nx},${ny}`)) put(nx, ny, C.tallOutline);
        }
      }
      bunch.forEach((color, key) => {
        const [x, y] = key.split(',').map(Number);
        put(x, y, color);
      });
    }
  }
}

/**
 * Redraws the one shared tall-grass tile with its blade tips leaning `lean` (-1, 0 or 1). Every
 * tall-grass tile on the map uses that image, so the whole field sways together.
 */
export function setTallGrassLean(scene: Phaser.Scene, lean: number): void {
  const texture = scene.textures.get(
    WORLD_TILESET_KEY
  ) as Phaser.Textures.CanvasTexture;
  const ctx = texture?.getContext?.();
  if (!ctx) return;
  const left = WorldTile.TallGrass * WORLD_TILE_SIZE;
  ctx.clearRect(left, 0, WORLD_TILE_SIZE, WORLD_TILE_SIZE);
  drawTallGrass((x, y, color, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(left + x, y, w, h);
  }, lean);
  texture.refresh();
}

/** The little blade of grass that flies up as the pet walks through tall grass. */
export function ensureGrassEffects(scene: Phaser.Scene): void {
  if (!scene.textures.exists(WORLD_LEAF_KEY)) {
    const texture = scene.textures.createCanvas(
      WORLD_LEAF_KEY,
      3 * ART_PX,
      2 * ART_PX
    );
    if (texture) {
      const ctx = texture.getContext();
      ctx.fillStyle = C.tallLight;
      ctx.fillRect(0, 0, 2 * ART_PX, ART_PX);
      ctx.fillStyle = C.tallMid;
      ctx.fillRect(ART_PX, ART_PX, 2 * ART_PX, ART_PX);
      texture.refresh();
    }
  }
}

/** A little wooden rowing boat seen from above, its bow towards the far bank. */
export const WORLD_BOAT_KEY = 'world-boat';

/** Half the boat's width at each row, stern to bow, in art px. */
const BOAT_HALF_WIDTHS = [4, 5, 6, 6, 6, 6, 6, 6, 6, 6, 5, 5, 4, 3, 2, 1];

export function ensureBoatTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(WORLD_BOAT_KEY)) return;
  const width = 14;
  const texture = scene.textures.createCanvas(
    WORLD_BOAT_KEY,
    width * ART_PX,
    BOAT_HALF_WIDTHS.length * ART_PX
  );
  if (!texture) return;
  const ctx = texture.getContext();
  const px: Paint = (x, y, color, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x * ART_PX, y * ART_PX, w * ART_PX, h * ART_PX);
  };
  const middle = width / 2;
  const last = BOAT_HALF_WIDTHS.length - 1;
  // Darker mahogany wood so the boat stands out clearly from the dock planks.
  const boatDark = '#3a2010';
  const boatMid = '#5c331a';
  const boatLight = '#7c4726';
  BOAT_HALF_WIDTHS.forEach((half, y) => {
    px(middle - half, y, boatDark, half * 2);
    if (half > 1) px(middle - half + 1, y, boatLight, half * 2 - 2);
    if (half > 2 && y > 0 && y < last) {
      px(middle - half + 2, y, boatMid, half * 2 - 4);
    }
  });
  // Seats, and the seams between the planks.
  px(middle - 4, 2, boatLight, 8, 1);
  px(middle - 4, 3, boatDark, 8, 1);
  px(middle - 4, 10, boatLight, 8, 1);
  px(middle - 4, 11, boatDark, 8, 1);
  px(middle - 2, 5, boatDark, 1, 4);
  px(middle + 1, 5, boatDark, 1, 4);
  texture.refresh();
}

/** A little spade for digging: a wooden handle with a grip, and a metal blade. */
export const WORLD_SHOVEL_KEY = 'world-shovel';

export function ensureShovelTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(WORLD_SHOVEL_KEY)) return;
  const texture = scene.textures.createCanvas(
    WORLD_SHOVEL_KEY,
    6 * ART_PX,
    14 * ART_PX
  );
  if (!texture) return;
  const ctx = texture.getContext();
  const px: Paint = (x, y, color, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x * ART_PX, y * ART_PX, w * ART_PX, h * ART_PX);
  };
  // The grip, the handle, then the blade
  px(1, 0, C.woodDark, 4, 1);
  px(1, 1, C.woodDark, 1, 1);
  px(4, 1, C.woodDark, 1, 1);
  px(2, 1, C.woodLight, 2, 7);
  px(3, 2, C.wood, 1, 6);
  px(1, 8, '#5f646d', 4, 1);
  px(0, 9, '#8a8f98', 6, 3);
  px(1, 12, '#8a8f98', 4, 1);
  px(2, 13, '#8a8f98', 2, 1);
  px(1, 9, '#b3b8c0', 1, 3);
  texture.refresh();
}

/** The "!" over a character who has something to tell the pet. */
export const WORLD_BEAT_MARKER_KEY = 'world-beat-marker';

export function ensureBeatMarkerTexture(scene: Phaser.Scene): void {
  if (scene.textures.exists(WORLD_BEAT_MARKER_KEY)) return;
  const texture = scene.textures.createCanvas(
    WORLD_BEAT_MARKER_KEY,
    4 * ART_PX,
    10 * ART_PX
  );
  if (!texture) return;
  const ctx = texture.getContext();
  const px: Paint = (x, y, color, w = 1, h = 1) => {
    ctx.fillStyle = color;
    ctx.fillRect(x * ART_PX, y * ART_PX, w * ART_PX, h * ART_PX);
  };
  px(0, 0, C.doorDark, 4, 10);
  px(1, 1, C.flowerYellow, 2, 5);
  px(1, 1, C.flowerWhite, 1, 2);
  px(1, 7, C.flowerYellow, 2, 2);
  texture.refresh();
}
