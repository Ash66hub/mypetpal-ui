import { GameProgress } from '../progress/game-progress';
import { parseLine } from './dialogue-text';
import { GroundSearch } from './ground-search';
import { availableRecipes, nextBeatNpc, talkTo } from './story-engine';
import { TEST_STORY } from './story-test-data';
import { WorldTile } from '../world/world-map';

const at = (stepId: string, bag: GameProgress['bag'] = {}): GameProgress => ({
  stories: { test: stepId },
  bag
});
const line = (npcId: string, stepId: string) => {
  const cue = talkTo(TEST_STORY, npcId, at(stepId))!.cues[0];
  return 'say' in cue ? cue.say : '';
};

describe('story engine', () => {
  it('picks what a character says before, during and after their part', () => {
    expect(line('bob', 'Start')).toBe('before');
    expect(line('bob', 'Found')).toBe('now');
    expect(line('bob', 'Built')).toBe('after');
    expect(line('ann', 'Start')).toBe('one');
    expect(line('ann', 'Found')).toBe('after');
    expect(talkTo(TEST_STORY, 'nobody', at('Start'))).toBeNull();
  });

  it('starts a story nobody has started at its first step', () => {
    expect(nextBeatNpc(TEST_STORY, { stories: {}, bag: {} })).toBe('ann');
    expect(nextBeatNpc(TEST_STORY, at('Asked'))).toBeNull();
  });

  it('offers a recipe only when its step is next, and says what it needs', () => {
    const recipesAt = (progress: GameProgress, level: number) =>
      availableRecipes([TEST_STORY], progress, level);
    expect(recipesAt(at('Asked', { wood: 2 }), 3)).toEqual([]);
    expect(recipesAt(at('Built', { wood: 2 }), 3)).toEqual([]);

    const [short] = recipesAt(at('Found', { wood: 1 }), 3);
    expect(short.canMake).toBeFalse();
    expect(short.requirements).toEqual([
      { text: '2 wood (you have 1)', isMet: false },
      { text: "Level 3 (you're level 3)", isMet: true }
    ]);
    expect(recipesAt(at('Found', { wood: 2 }), 2)[0].canMake).toBeFalse();
    expect(recipesAt(at('Found', { wood: 2 }), 3)[0].canMake).toBeTrue();
  });

  it('resolves bold and action marks', () => {
    expect(parseLine('*Sniff*... a **Treat**?!')).toEqual([
      { text: 'Sniff', style: 'action' },
      { text: '... a ', style: 'plain' },
      { text: 'Treat', style: 'strong' },
      { text: '?!', style: 'plain' }
    ]);
  });
});

describe('GroundSearch', () => {
  const near = { col: 1, row: 1 };
  const far = { col: 9, row: 9 };
  const always = () => new GroundSearch(TEST_STORY, () => 0);
  const never = () => new GroundSearch(TEST_STORY, () => 0.99);
  const what = (rule: ReturnType<GroundSearch['search']>) =>
    rule && ('itemId' in rule ? rule.itemId : rule.reaches);

  it('finds story things only in their area, ground and part of the story', () => {
    const { Sand, Grass } = WorldTile;
    expect(what(always().search(near, Sand, at('Asked'), 0))).toBe('Found');
    expect(what(always().search(far, Sand, at('Asked'), 0))).toBe('wood');
    expect(what(always().search(near, Sand, at('Start'), 0))).toBe('wood');
    expect(what(always().search(near, Grass, at('Asked'), 0))).toBeNull();
  });

  it('stops once there is enough, or the story has moved past it', () => {
    const { Sand } = WorldTile;
    expect(always().search(far, Sand, at('Found', { wood: 2 }), 0)).toBeNull();
    expect(always().search(far, Sand, at('Built'), 0)).toBeNull();
  });

  it('always turns something up in the end', () => {
    const ground = never();
    const finds = [0, 1, 2].map(col =>
      what(ground.search({ col, row: 9 }, WorldTile.Sand, at('Start'), 0))
    );
    expect(finds).toEqual([null, null, 'wood']);
  });

  it('finds nothing more in a tile until it has rested', () => {
    const ground = always();
    const search = (now: number) =>
      what(ground.search(far, WorldTile.Sand, at('Start'), now));
    expect([search(0), search(99), search(100)]).toEqual([
      'wood',
      null,
      'wood'
    ]);
  });
});
