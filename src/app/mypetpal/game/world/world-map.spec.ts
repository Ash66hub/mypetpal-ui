import {
  FENCE_E,
  FENCE_N,
  FENCE_S,
  FENCE_W,
  SOLID_TILES,
  TREE_COLLIDER,
  WORLD_TILE_COUNT,
  WorldTile,
  WORLD_TILE_SIZE,
  buildWorldLayers,
  fenceColliders,
  fenceTile,
  isBlockedTile,
  isFenceTile,
  tileAt,
  tileCenter
} from './world-map';
import { canSpawnAt, directionOf, entryPosition } from './world-scene';
import { npcFeet } from './npcs';
import { MEADOW } from '../worlds/meadow/meadow-world';

describe('world map', () => {
  const layers = buildWorldLayers(MEADOW.rows);

  it('only uses frames that exist in the tileset', () => {
    for (const grid of [layers.ground, layers.obstacles]) {
      for (const row of grid) {
        for (const index of row) {
          expect(index).toBeGreaterThanOrEqual(-1);
          expect(index).toBeLessThan(WORLD_TILE_COUNT);
        }
      }
    }
  });

  it('treats anywhere off the map as blocked', () => {
    expect(isBlockedTile(layers, { col: -1, row: 5 })).toBeTrue();
    expect(isBlockedTile(layers, { col: 5, row: layers.height })).toBeTrue();
  });

  it('blocks fences, but not grass, tall grass or path', () => {
    const fence = layers.obstacles.flat().filter(isFenceTile);
    expect(fence.length).toBeGreaterThan(0);

    const find = (char: string) => {
      const row = MEADOW.rows.findIndex(line => line.includes(char));
      return { col: MEADOW.rows[row].indexOf(char), row };
    };
    expect(isBlockedTile(layers, find('#'))).toBeTrue();
    expect(isBlockedTile(layers, find('.'))).toBeFalse();
    expect(isBlockedTile(layers, find(','))).toBeFalse();
    expect(isBlockedTile(layers, find('='))).toBeFalse();
  });

  it('picks fence pieces from their neighbours', () => {
    const rows = ['.....', '.###.', '.#...', '.#...', '.....'];
    const { obstacles } = buildWorldLayers(rows);
    expect(obstacles[1][1]).toBe(fenceTile(FENCE_E | FENCE_S)); // corner
    expect(obstacles[1][2]).toBe(fenceTile(FENCE_E | FENCE_W));
    expect(obstacles[1][3]).toBe(fenceTile(FENCE_W)); // end
    expect(obstacles[2][1]).toBe(fenceTile(FENCE_N | FENCE_S));
    expect(obstacles[0][0]).toBe(-1);
  });

  it('rejects malformed maps', () => {
    expect(() => buildWorldLayers(['...', '..'])).toThrowError(/wide/);
    expect(() => buildWorldLayers(['.?.'])).toThrowError(/Unknown/);
  });

  describe('fence collision boxes', () => {
    const bottomOf = (rects: { y: number; height: number }[]) =>
      Math.max(...rects.map(r => r.y + r.height));

    it('let the pet walk up to a horizontal fence from below and from behind', () => {
      const rects = fenceColliders(FENCE_E | FENCE_W);
      expect(rects.length).toBe(1);
      expect(rects[0].x).toBe(0);
      expect(rects[0].width).toBe(WORLD_TILE_SIZE);
      expect(rects[0].y).toBeGreaterThan(0);
      expect(bottomOf(rects)).toBeLessThan(WORLD_TILE_SIZE);
    });

    it('block only the rail of a vertical fence, so the pet can walk up beside it', () => {
      const [rail] = fenceColliders(FENCE_N | FENCE_S);
      expect(rail.x).toBeGreaterThan(0);
      expect(rail.x + rail.width).toBeLessThan(WORLD_TILE_SIZE);
      expect(rail.y).toBe(0);
      expect(rail.height).toBe(WORLD_TILE_SIZE);
    });

    it('cover both arms of a corner, and stay inside the tile', () => {
      for (let mask = 0; mask < 16; mask++) {
        const rects = fenceColliders(mask);
        expect(rects.length).toBeGreaterThan(0);
        for (const r of rects) {
          expect(r.x).toBeGreaterThanOrEqual(0);
          expect(r.y).toBeGreaterThanOrEqual(0);
          expect(r.x + r.width).toBeLessThanOrEqual(WORLD_TILE_SIZE);
          expect(r.y + r.height).toBeLessThanOrEqual(WORLD_TILE_SIZE);
        }
      }
      const corner = fenceColliders(FENCE_E | FENCE_S);
      expect(corner.some(r => r.x + r.width === WORLD_TILE_SIZE)).toBeTrue();
      expect(corner.some(r => r.y + r.height === WORLD_TILE_SIZE)).toBeTrue();
    });
  });

  it('converts between tiles and world px', () => {
    const centre = tileCenter({ col: 3, row: 7 });
    expect(tileAt(centre.x, centre.y)).toEqual({ col: 3, row: 7 });
  });

  describe('tree collision boxes', () => {
    it('only block the trunk area, leaving the tile sides and top free', () => {
      expect(TREE_COLLIDER.x).toBeGreaterThan(0);
      expect(TREE_COLLIDER.x + TREE_COLLIDER.width).toBeLessThan(
        WORLD_TILE_SIZE
      );
      expect(TREE_COLLIDER.y).toBeGreaterThan(WORLD_TILE_SIZE / 4);
      expect(SOLID_TILES).not.toContain(WorldTile.Tree);
    });

    it('lets the pet stand beside a tree but not on its trunk', () => {
      // An open-field tree inside the fenced yard.
      const row = 8;
      const col = MEADOW.rows[row].indexOf('T', 6);
      expect(MEADOW.rows[row][col - 1]).toBe('.');
      expect(layers.obstacles[row][col - 1]).not.toBe(WorldTile.Tree);
      const tileX = col * WORLD_TILE_SIZE;
      const tileY = row * WORLD_TILE_SIZE;
      expect(canSpawnAt(layers, MEADOW.npcs, { x: tileX + 16, y: tileY + 16 })).toBeFalse();
      expect(canSpawnAt(layers, MEADOW.npcs, { x: tileX - 10, y: tileY + 16 })).toBeTrue();
    });
  });

  describe('validating saved overworld spawn positions', () => {
    it('accepts the door spawn and positions flush against a horizontal fence rail', () => {
      expect(canSpawnAt(layers, MEADOW.npcs, entryPosition(MEADOW))).toBeTrue();

      // Row 13 has a horizontal fence run ('####=####'); find a straight E-W fence piece.
      const fenceCol = layers.obstacles[13].indexOf(
        fenceTile(FENCE_E | FENCE_W)
      );
      expect(fenceCol).toBeGreaterThan(0);
      const x = (fenceCol + 0.5) * WORLD_TILE_SIZE;
      const tileTop = 13 * WORLD_TILE_SIZE;

      // Standing flush just below the horizontal fence rail (feet still inside row 13).
      const justBelowRail = { x, y: tileTop + 24 - 5.4 + 0.2 };
      expect(tileAt(justBelowRail.x, justBelowRail.y + 9).row).toBe(13);
      expect(canSpawnAt(layers, MEADOW.npcs, justBelowRail)).toBeTrue();

      // Standing flush behind the horizontal fence rail (feet above the upper rail, inside row 13).
      const justBehindRail = { x, y: tileTop + 12 - 12.6 - 0.2 };
      expect(tileAt(justBehindRail.x, justBehindRail.y + 9).row).toBe(13);
      expect(canSpawnAt(layers, MEADOW.npcs, justBehindRail)).toBeTrue();

      // Directly inside the fence wood rail is rejected.
      expect(canSpawnAt(layers, MEADOW.npcs, { x, y: tileTop + 9 })).toBeFalse();
    });

    it('rejects solid tiles, character blockers, non-finite values, and off-map coordinates', () => {
      expect(canSpawnAt(layers, MEADOW.npcs, { x: 0, y: 0 })).toBeFalse();
      expect(canSpawnAt(layers, MEADOW.npcs, { x: -20, y: 300 })).toBeFalse();
      expect(canSpawnAt(layers, MEADOW.npcs, { x: Number.NaN, y: 300 })).toBeFalse();

      const npcPos = npcFeet(MEADOW.npcs[0]);
      expect(canSpawnAt(layers, MEADOW.npcs, { x: npcPos.x, y: npcPos.y - 9 })).toBeFalse();
    });
  });
});

describe('world movement directions', () => {
  it('maps movement vectors to the pet walk animation directions', () => {
    expect(directionOf(0, 0)).toBeNull();
    expect(directionOf(1, 0)).toBe('right');
    expect(directionOf(-1, 0)).toBe('left');
    expect(directionOf(0, -1)).toBe('up');
    expect(directionOf(0, 1)).toBe('down');
    expect(directionOf(1, -1)).toBe('up-right');
    expect(directionOf(-1, -1)).toBe('up-left');
    expect(directionOf(1, 1)).toBe('down-right');
    expect(directionOf(-1, 1)).toBe('down-left');
  });
});
