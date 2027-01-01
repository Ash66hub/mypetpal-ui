import { TEST_STORY } from '../story/story-test-data';
import {
  GameProgress,
  NEW_PROGRESS,
  ProgressCommand,
  applyCommand,
  latestStory
} from './game-progress';

const advance = (stepId: string, storyId = 'test'): ProgressCommand => ({
  kind: 'advance',
  storyId,
  stepId
});
const apply = (progress: GameProgress, ...commands: ProgressCommand[]) =>
  commands.reduce((p, c) => applyCommand(p, c, [TEST_STORY]), progress);

describe('game progress', () => {
  it("gives and takes a step's items", () => {
    const collect: ProgressCommand = { kind: 'collect', itemId: 'wood' };
    const found = apply(
      NEW_PROGRESS,
      collect,
      collect,
      collect,
      advance('Asked'),
      advance('Found')
    );
    expect(found).toEqual({
      stories: { test: 'Found' },
      bag: { wood: 3, ring: 1 }
    });
    expect(apply(found, advance('Built'))).toEqual({
      stories: { test: 'Built' },
      bag: { wood: 1, ring: 1, boat: 1 }
    });
  });

  it('knows the latest story the player has started', () => {
    const later = { ...TEST_STORY, id: 'later' };
    const latest = (stories: GameProgress['stories']) =>
      latestStory({ stories, bag: {} }, [TEST_STORY, later])?.id ?? null;
    expect(latest({})).toBeNull();
    expect(latest({ test: 'Left' })).toBe('test');
    expect(latest({ later: 'Asked', test: 'Left' })).toBe('later');
  });

  it('ignores commands that do not apply', () => {
    const found: GameProgress = { stories: { test: 'Found' }, bag: {} };
    expect(apply(found, advance('Asked'))).toBe(found);
    expect(apply(found, advance('Left'))).toBe(found);
    expect(apply(found, advance('Built'))).toBe(found);
    expect(apply(found, advance('Asked', 'other'))).toBe(found);
  });

  it('holds only as many of an item as fit', () => {
    const full: GameProgress = { stories: {}, bag: { wood: 99 } };
    expect(apply(full, { kind: 'collect', itemId: 'wood' }).bag.wood).toBe(99);
  });
});
