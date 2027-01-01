import { TilePoint, WORLD_TILE_SIZE, tileCenter } from './world-map';

/**
 * Characters who live along the road. For now they just say hi when the pet comes close or
 * walks through their line of sight; later they can offer activities.
 */

export type Facing = 'up' | 'down' | 'left' | 'right';

/** A recolour of one of the pet sprite sheets, so characters look like other pets. */
export interface NpcLook {
  /** The pet sprite sheet to recolour (in /assets). */
  sheet: 'GoldenRetriever_spritesheet' | 'Cat_spritesheet';
  /** Hue rotation in degrees. */
  hue: number;
  /** Saturation and lightness multipliers. */
  saturation: number;
  lightness: number;
}

export interface WorldNpc {
  id: string;
  name: string;
  look: NpcLook;
  /** The tile the character stands on. */
  tile: TilePoint;
  /** Which way they face, and so which way they can see. */
  facing: Facing;
  /** What they say, in turn, each time they greet the pet. */
  greetings: readonly string[];
}

export const WORLD_NPCS: readonly WorldNpc[] = [
  {
    id: 'biscuit',
    name: 'Biscuit',
    look: {
      sheet: 'GoldenRetriever_spritesheet',
      hue: 0,
      saturation: 0.45,
      lightness: 1.3
    },
    tile: { col: 10, row: 19 },
    facing: 'down',
    greetings: ['Hi there!', 'Lovely day for a walk!', 'Hello again!']
  },
  {
    id: 'mochi',
    name: 'Mochi',
    look: { sheet: 'Cat_spritesheet', hue: 0, saturation: 0, lightness: 0.9 },
    tile: { col: 16, row: 21 },
    facing: 'up',
    greetings: ['Oh, hello!', 'Mind the tall grass!', 'Hi, friend!']
  },
  {
    id: 'pepper',
    name: 'Pepper',
    look: {
      sheet: 'GoldenRetriever_spritesheet',
      hue: -10,
      saturation: 0.8,
      lightness: 0.6
    },
    tile: { col: 26, row: 19 },
    facing: 'down',
    greetings: ['Hey! Nice to meet you!', 'Going somewhere fun?', 'Hiya!']
  },
  {
    id: 'clover',
    name: 'Clover',
    look: { sheet: 'Cat_spritesheet', hue: 5, saturation: 1, lightness: 0.68 },
    tile: { col: 32, row: 22 },
    facing: 'left',
    greetings: ['Hi! Welcome to the meadow!', 'Hello there!', 'Back again?']
  }
];

const FACING_VECTORS: Readonly<Record<Facing, { x: number; y: number }>> = {
  up: { x: 0, y: -1 },
  down: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 }
};

/** A character notices a pet this close to them, whichever way they face (px). */
export const NPC_NOTICE_RADIUS = 40;
/** How far a character can see straight ahead (px). */
export const NPC_SIGHT_RANGE = 4 * WORLD_TILE_SIZE;
/** How wide their line of sight is, either side of its centre line (px). */
export const NPC_SIGHT_HALF_WIDTH = 14;
/** A character won't greet again until this long after their last greeting (ms). */
export const NPC_REGREET_MS = 8000;

/** Where a character's feet are: the middle of their tile. */
export function npcFeet(npc: WorldNpc): { x: number; y: number } {
  return tileCenter(npc.tile);
}

/**
 * Whether a character facing `facing` with feet at `npc` notices a pet with feet at `pet`: it's
 * close by, or it's in front of them within their line of sight.
 */
export function noticesPet(
  npc: { x: number; y: number },
  facing: Facing,
  pet: { x: number; y: number }
): boolean {
  const dx = pet.x - npc.x;
  const dy = pet.y - npc.y;
  if (Math.hypot(dx, dy) <= NPC_NOTICE_RADIUS) return true;
  const ahead = FACING_VECTORS[facing];
  const along = dx * ahead.x + dy * ahead.y;
  const across = Math.abs(dx * ahead.y - dy * ahead.x);
  return (
    along > 0 && along <= NPC_SIGHT_RANGE && across <= NPC_SIGHT_HALF_WIDTH
  );
}

/** The way to face to look at something `dx`, `dy` away. */
export function facingToward(dx: number, dy: number): Facing {
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}
