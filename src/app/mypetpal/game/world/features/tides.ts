import * as Phaser from 'phaser';
import { Tide, tideAt, waterLevel } from '../tide';
import {
  TilePoint,
  WATER_TILES,
  WORLD_TILE_SIZE,
  WorldLayers,
  WorldTile,
  isBlockedTile,
  tileCenter
} from '../world-map';
import { WorldContext, WorldFeature } from '../world-feature';

/** The sea's colour (C.sea in world-tiles.ts). */
const WATER_COLOR = 0x2a9db5;
const FOAM_COLOR = 0xd8f1fb;
/** Over the ground, under rocks and palms (1), so they stick up out of the water. */
const WATER_DEPTH = 0.6;
/** Over the obstacles layer (1) so it hides the static sand/foam strip on WorldTile.Surf at high tide. */
const SURF_COVER_DEPTH = 1.2;
const WATER_ALPHA = 1;
/** Covers the static wet-sand and foam strip baked into the top 4 art px of WorldTile.Surf (4 * 2px). */
const SURF_COVER_PX = 8;
/** A tile is under water, and the pet can't walk on it, once the water covers this much of it. */
const FLOODED_AT = 0.5;
/** How long the waves take to carry the pet back to dry land (ms). */
const WASH_BACK_MS = 700;
/** The ground the sea covers at high tide. */
const TIDAL_GROUND: readonly number[] = [WorldTile.WetSand, WorldTile.TidePool];

const TOASTS: Readonly<Record<Tide, [string, string]>> = {
  low: ['The tide is going out!', '🌊'],
  high: ['The tide is coming in!', '🌊']
};
const WASHED_BACK: [string, string] = [
  'Splash! The waves carried you back to dry sand.',
  '💦'
];

/** A tile the tide reaches, and how far it is from the sea (1 is right beside it). */
export interface TidalTile extends TilePoint {
  distance: number;
}

/**
 * The tiles of tidal ground (wet sand and tide pools), each with how many steps it is from the
 * sea. The water reaches the nearest ones first. Steps can go over anything but the sea, so
 * pools among the rocks count too.
 */
export function findTidalTiles(layers: WorldLayers): TidalTile[] {
  const { width, height, ground, obstacles } = layers;
  const distances = new Map<string, number>();
  let edge: TilePoint[] = [];
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      if (WATER_TILES.includes(obstacles[row][col])) edge.push({ col, row });
    }
  }
  for (let distance = 1; edge.length > 0; distance++) {
    const next: TilePoint[] = [];
    for (const { col, row } of edge) {
      for (const [dc, dr] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1]
      ]) {
        const c = col + dc;
        const r = row + dr;
        const key = `${c},${r}`;
        if (c < 0 || r < 0 || c >= width || r >= height) continue;
        if (distances.has(key) || WATER_TILES.includes(obstacles[r][c])) {
          continue;
        }
        distances.set(key, distance);
        next.push({ col: c, row: r });
      }
    }
    edge = next;
  }
  const tiles: TidalTile[] = [];
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const distance = distances.get(`${col},${row}`);
      if (distance !== undefined && TIDAL_GROUND.includes(ground[row][col])) {
        tiles.push({ col, row, distance });
      }
    }
  }
  return tiles;
}

/** How much of a tile `distance` steps from the sea is under water, with the sea `level` in. */
export function coverAt(
  distance: number,
  level: number,
  farthest: number
): number {
  return Phaser.Math.Clamp(level * (farthest + 1) - (distance - 1), 0, 1);
}

/**
 * The tide coming in over the wet sand, the tide pools and the sand bar, and going out again, with
 * a toast each time it turns. Tiles under water can't be walked on, and a pet caught on one is
 * carried back to dry land. The tide itself is in world/tide.ts; this is what it does.
 */
export class Tides implements WorldFeature {
  private context!: WorldContext;
  private water!: Phaser.GameObjects.Graphics;
  private surfCover!: Phaser.GameObjects.Graphics;
  private tiles: TidalTile[] = [];
  private farthest = 1;
  private level = -1;
  private tide: Tide | null = null;
  private readonly flooded = new Set<string>();
  private isWashingBack = false;

  constructor(private readonly clock: () => number = Date.now) {}

  create(context: WorldContext): void {
    this.context = context;
    this.tiles = findTidalTiles(context.layers);
    this.farthest = Math.max(1, ...this.tiles.map(({ distance }) => distance));
    this.water = context.scene.add.graphics().setDepth(WATER_DEPTH);
    this.surfCover = context.scene.add.graphics().setDepth(SURF_COVER_DEPTH);
    this.tide = tideAt(this.clock());
    this.draw(waterLevel(this.clock()));
  }

  update(): void {
    const now = this.clock();
    const tide = tideAt(now);
    if (tide !== this.tide) {
      this.tide = tide;
      this.context.toast(...TOASTS[tide]);
    }
    const level = waterLevel(now);
    if (Math.abs(level - this.level) > 0.002) this.draw(level);
    this.rescuePet();
  }

  /** The sea `level` of the way in (0 to 1): tiles nearest it first, with foam where it's got to. */
  private draw(level: number): void {
    this.level = level;
    const { water, surfCover, farthest, context } = this;
    const { obstacles } = context.layers;
    water.clear();
    surfCover.clear();
    for (const tile of this.tiles) {
      const { col, row, distance } = tile;
      const cover = coverAt(distance, level, farthest);
      this.setFlooded(tile, cover >= FLOODED_AT);
      if (cover === 0) continue;
      const x = col * WORLD_TILE_SIZE;
      const y = row * WORLD_TILE_SIZE;
      // Avoid 1px hairlines between adjacent flooded tiles at fractional zoom levels.
      const pad = 0.5;
      water.fillStyle(WATER_COLOR, WATER_ALPHA * cover);
      water.fillRect(
        x - pad,
        y - pad,
        WORLD_TILE_SIZE + pad * 2,
        WORLD_TILE_SIZE + pad * 2
      );
      if (obstacles[row + 1]?.[col] === WorldTile.Surf) {
        surfCover.fillStyle(WATER_COLOR, WATER_ALPHA * cover);
        surfCover.fillRect(
          x - pad,
          y + WORLD_TILE_SIZE - pad,
          WORLD_TILE_SIZE + pad * 2,
          SURF_COVER_PX + pad * 2
        );
      }
      if (cover < 1) {
        // The edge of the water, just reaching this tile
        water.fillStyle(FOAM_COLOR, 0.6 * cover);
        water.fillRect(
          x + 2,
          y + WORLD_TILE_SIZE / 2 - 1,
          WORLD_TILE_SIZE - 4,
          2
        );
      }
    }
  }

  private setFlooded(tile: TilePoint, flooded: boolean): void {
    const key = `${tile.col},${tile.row}`;
    if (flooded === this.flooded.has(key)) return;
    if (flooded) this.flooded.add(key);
    else this.flooded.delete(key);
    this.context.setObstacle(tile, flooded ? WorldTile.WaterCalm : -1);
  }

  /** The water has come in over the pet: the waves carry it to the nearest dry land. */
  private rescuePet(): void {
    const { context } = this;
    if (this.isWashingBack || context.isInCutscene()) return;
    const from = context.petTile();
    if (!this.flooded.has(`${from.col},${from.row}`)) return;
    const to = nearestDryTile(context.layers, from, ({ col, row }) =>
      this.flooded.has(`${col},${row}`)
    );
    if (!to) return;

    this.isWashingBack = true;
    context.beginCutscene();
    const { pet } = context;
    const feet = context.petFeet();
    const target = tileCenter(to);
    context.scene.tweens.add({
      targets: pet,
      x: target.x,
      y: pet.y + (target.y - feet.y),
      duration: WASH_BACK_MS,
      ease: 'Sine.easeOut',
      onComplete: () => {
        context.endCutscene(to);
        context.toast(...WASHED_BACK);
        this.isWashingBack = false;
      }
    });
  }
}

/**
 * The closest tile to `from` the pet can stand on, wading only through tiles where `canWade`, so
 * not out across the open sea or through rocks.
 */
export function nearestDryTile(
  layers: WorldLayers,
  from: TilePoint,
  canWade: (tile: TilePoint) => boolean
): TilePoint | null {
  const seen = new Set<string>([`${from.col},${from.row}`]);
  let edge: TilePoint[] = [from];
  while (edge.length > 0) {
    const next: TilePoint[] = [];
    for (const { col, row } of edge) {
      for (const [dc, dr] of [
        [0, -1],
        [-1, 0],
        [1, 0],
        [0, 1]
      ]) {
        const tile = { col: col + dc, row: row + dr };
        const key = `${tile.col},${tile.row}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (
          tile.col < 0 ||
          tile.row < 0 ||
          tile.col >= layers.width ||
          tile.row >= layers.height
        ) {
          continue;
        }
        if (!isBlockedTile(layers, tile)) return tile;
        if (canWade(tile)) next.push(tile);
      }
    }
    edge = next;
  }
  return null;
}
