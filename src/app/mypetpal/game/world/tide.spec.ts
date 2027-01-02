import { ITEMS } from '../items/item-catalog';
import { NEW_PROGRESS } from '../progress/game-progress';
import { GroundSearch } from '../story/ground-search';
import { defineStory } from '../story/story-types';
import { coverAt, findTidalTiles, nearestDryTile } from './features/tides';
import {
  HIGH_TIDE_MS,
  LOW_TIDE_MS,
  TIDE_TURN_MS,
  msUntilTurn,
  tideAt,
  waterLevel
} from './tide';
import { WorldTile, buildWorldLayers } from './world-map';

const CYCLE = LOW_TIDE_MS + HIGH_TIDE_MS;

describe('the tide', () => {
  it('is low, then high, over and over', () => {
    expect(tideAt(0)).toBe('low');
    expect(tideAt(LOW_TIDE_MS - 1)).toBe('low');
    expect(tideAt(LOW_TIDE_MS)).toBe('high');
    expect(tideAt(CYCLE - 1)).toBe('high');
    expect(tideAt(CYCLE)).toBe('low');
    expect(tideAt(5 * CYCLE + LOW_TIDE_MS)).toBe('high');
  });

  it('says how long until it turns', () => {
    expect(msUntilTurn(0)).toBe(LOW_TIDE_MS);
    expect(msUntilTurn(LOW_TIDE_MS - 1000)).toBe(1000);
    expect(msUntilTurn(LOW_TIDE_MS)).toBe(HIGH_TIDE_MS);
    expect(msUntilTurn(CYCLE - 1)).toBe(1);
  });

  it('is on the Tide Chart, with how long until it turns', () => {
    const chart = ITEMS['tide-chart'].liveText!;
    expect(chart(0)).toBe('Low tide. Turns in 1:30.');
    expect(chart(LOW_TIDE_MS - 5_500)).toBe('Low tide. Turns in 0:06.');
    expect(chart(LOW_TIDE_MS)).toBe('High tide. Turns in 1:30.');
  });

  it('moves the water in and out over a few seconds as it turns', () => {
    expect(waterLevel(0)).toBe(1);
    expect(waterLevel(TIDE_TURN_MS / 2)).toBeCloseTo(0.5);
    expect(waterLevel(TIDE_TURN_MS)).toBe(0);
    expect(waterLevel(LOW_TIDE_MS - 1)).toBe(0);
    expect(waterLevel(LOW_TIDE_MS + TIDE_TURN_MS / 2)).toBeCloseTo(0.5);
    expect(waterLevel(LOW_TIDE_MS + TIDE_TURN_MS)).toBe(1);
    expect(waterLevel(CYCLE - 1)).toBe(1);
  });
});

describe('findTidalTiles', () => {
  it('finds the wet sand and pools, nearest the sea first, even behind rocks', () => {
    const layers = buildWorldLayers(['ssssp', 'wwwsr', 'wwwsr', 'OOOOO']);
    const tiles = findTidalTiles(layers);
    const at = (col: number, row: number) =>
      tiles.find(tile => tile.col === col && tile.row === row)?.distance;
    expect(at(0, 2)).toBe(1);
    expect(at(0, 1)).toBe(2);
    // The pool is three steps from the sea, over the rocks
    expect(at(4, 0)).toBe(3);
    // Dry sand isn't tidal
    expect(at(3, 2)).toBeUndefined();
    expect(tiles.length).toBe(7);
  });
});

describe('the water coming in', () => {
  it('covers the tiles nearest the sea first', () => {
    // Three steps deep at most
    expect(coverAt(1, 0, 3)).toBe(0);
    expect(coverAt(1, 0.25, 3)).toBe(1);
    expect(coverAt(2, 0.25, 3)).toBe(0);
    expect(coverAt(2, 0.375, 3)).toBeCloseTo(0.5);
    expect(coverAt(3, 1, 3)).toBe(1);
  });

  it('carries the pet to the nearest dry land, wading only through flooded tiles', () => {
    const layers = buildWorldLayers([
      'sssss',
      'rrrws',
      'ssOwO',
      'OOOwO',
      'OOOwO'
    ]);
    const flooded = new Set(['3,1', '3,2', '3,3', '3,4']);
    const canWade = ({ col, row }: { col: number; row: number }) =>
      flooded.has(`${col},${row}`);
    for (const key of flooded) {
      const [col, row] = key.split(',').map(Number);
      layers.obstacles[row][col] = WorldTile.WaterCalm;
    }
    // Up the flooded sand bar and onto the beach, not across the sea to the sand on the left
    expect(nearestDryTile(layers, { col: 3, row: 4 }, canWade)).toEqual({
      col: 3,
      row: 0
    });
    expect(nearestDryTile(layers, { col: 3, row: 1 }, canWade)).toEqual({
      col: 3,
      row: 0
    });
  });
});

describe('finds at one tide', () => {
  const story = defineStory({
    id: 'shore',
    title: 'Shore',
    steps: [{ id: 'Start' }],
    npcs: {},
    finds: [
      {
        itemId: 'wood',
        tile: WorldTile.WetSand,
        chance: 1,
        guaranteedBy: 1,
        tide: 'high'
      }
    ]
  });
  const search = (now: number) =>
    new GroundSearch(story).search(
      { col: 0, row: 0 },
      WorldTile.WetSand,
      NEW_PROGRESS,
      now
    );

  it('only turn up then', () => {
    expect(search(0)).toBeNull();
    expect(search(LOW_TIDE_MS)).not.toBeNull();
  });
});
