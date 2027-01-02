import { NEW_PROGRESS, GameProgress } from '../../progress/game-progress';
import { GroundSearch } from '../../story/ground-search';
import { nextBeatNpc, talkTo } from '../../story/story-engine';
import { findBoatRoute } from '../../world/features/boat-crossing';
import { WorldTile, buildWorldLayers } from '../../world/world-map';
import { MEADOW } from './meadow-world';
import { MEADOW_STORY } from './meadow-story';

const at = (stepId: string): GameProgress => ({
  ...NEW_PROGRESS,
  stories: { meadow: stepId }
});
const firstLine = (npcId: string, stepId: string) => {
  const cue = talkTo(MEADOW_STORY, npcId, at(stepId))!.cues[0];
  return 'say' in cue ? cue.say : '';
};

describe('the meadow', () => {
  const tileOf = (id: string) => MEADOW.npcs.find(npc => npc.id === id)!.tile;
  const groundAt = (col: number, row: number) => MEADOW.rows[row][col];

  it('has Biscuit, Pepper and Clover beside the road, facing it', () => {
    const step = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
    for (const id of ['biscuit', 'pepper', 'clover']) {
      const { tile, facing } = MEADOW.npcs.find(npc => npc.id === id)!;
      const [dc, dr] = step[facing];
      expect(groundAt(tile.col, tile.row)).withContext(id).not.toBe('=');
      expect(groundAt(tile.col + dc, tile.row + dr))
        .withContext(id)
        .toBe('=');
    }
  });

  it('has Mochi in the bushes where her ring is', () => {
    const { col, row } = tileOf('mochi');
    expect(groundAt(col, row)).toBe(',');
    const ring = MEADOW_STORY.finds!.find(rule => 'reaches' in rule)!;
    expect(col).toBeGreaterThanOrEqual(ring.area!.from.col);
    expect(col).toBeLessThanOrEqual(ring.area!.to.col);
    expect(row).toBeGreaterThanOrEqual(ring.area!.from.row);
    expect(row).toBeLessThanOrEqual(ring.area!.to.row);
  });

  it('leaves the player to find Mochi the first time, but not after that', () => {
    const isUnmarked = (stepId: string) =>
      !!talkTo(MEADOW_STORY, 'mochi', at(stepId))!.isUnmarked;
    expect(isUnmarked('NotStarted')).toBeTrue();
    expect(isUnmarked('HasRing')).toBeFalse();
  });

  it('has Biscuit hint at Mochi only until she has been found', () => {
    const hints = (stepId: string) =>
      JSON.stringify(talkTo(MEADOW_STORY, 'biscuit', at(stepId))).includes(
        'someone crying'
      );
    expect(hints('NotStarted')).toBeTrue();
    expect(hints('SearchingForRing')).toBeFalse();
    expect(hints('HasRing')).toBeFalse();
  });

  it('has Bramble away from the road', () => {
    const { col, row } = tileOf('bramble');
    for (let dc = -1; dc <= 1; dc++) {
      for (let dr = -1; dr <= 1; dr++) {
        expect(groundAt(col + dc, row + dr)).not.toBe('=');
      }
    }
  });

  it('has its dock at the end of the path, facing the beach', () => {
    const { shore, landing } = findBoatRoute(buildWorldLayers(MEADOW.rows));
    expect(MEADOW.rows[shore.row][shore.col]).toBe('=');
    // The beach's dock, which the boat pulls up at, and the grassy bank beyond it
    const ahead = [1, 2, 3].map(i => MEADOW.rows[landing.row + i][landing.col]);
    expect(ahead.join('')).toBe('dd.');
  });

  it('tells its story in the order of the script', () => {
    const told = MEADOW_STORY.steps.map(({ id }) =>
      nextBeatNpc(MEADOW_STORY, at(id))
    );
    expect(told.filter(Boolean)).toEqual([
      'mochi',
      'mochi',
      'biscuit',
      'pepper',
      'bramble',
      'clover',
      'bramble'
    ]);
  });

  it('has wood in its bushes for good, until the bag is full', () => {
    const search = (stepId: string, wood: number) =>
      new GroundSearch(MEADOW_STORY, () => 0).search(
        { col: 31, row: 9 },
        WorldTile.TallGrass,
        { ...at(stepId), bag: { wood } },
        0
      );
    expect(search('NotStarted', 0)).not.toBeNull();
    expect(search('HasManual', 10)).not.toBeNull();
    expect(search('BoatBuilt', 0)).not.toBeNull();
    expect(search('Crossed', 98)).not.toBeNull();
    expect(search('Crossed', 99)).toBeNull();
  });

  it('uses the default, waiting and idle lines around each beat', () => {
    expect(firstLine('biscuit', 'HasRing')).toContain('Totally not hiding');
    expect(firstLine('biscuit', 'HasMap')).toContain('Did you give');
    expect(firstLine('biscuit', 'MapDelivered')).toContain('Phew');
    expect(firstLine('mochi', 'SearchingForRing')).toContain('find anything');
    expect(firstLine('mochi', 'Crossed')).toContain('safe and shiny');
    expect(firstLine('bramble', 'HasMap')).toContain('busy napping');
    expect(firstLine('bramble', 'NeedsTreat')).toContain(
      'No **Special Treat**'
    );
    expect(firstLine('clover', 'MapDelivered')).toContain('lovely day');
    expect(firstLine('pepper', 'NotStarted')).toContain("what's across");
  });
});
