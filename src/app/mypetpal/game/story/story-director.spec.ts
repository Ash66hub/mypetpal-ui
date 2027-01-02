import { signal } from '@angular/core';
import { ProgressService } from '../../../core/progress/progress.service';
import { GameProgress, applyCommand } from '../progress/game-progress';
import { WorldTile } from '../world/world-map';
import { StoryDirector } from './story-director';
import { availableRecipes } from './story-engine';
import { TEST_STORY, TEST_WORLD } from './story-test-data';
import { BEACH } from '../worlds/beach/beach-world';
import { LOW_TIDE_MS } from '../world/tide';

describe('StoryDirector', () => {
  let log: string[];
  let progress: ReturnType<typeof signal<GameProgress>>;
  let ready: ReturnType<typeof signal<boolean>>;
  let advanceConfirmed: jasmine.Spy;
  let director: StoryDirector;
  /** What the pet is standing on. */
  let ground: number | null;

  const step = () => progress().stories['test'];
  const startAt = (stepId: string, bag: GameProgress['bag'] = {}) =>
    progress.set({ stories: { test: stepId }, bag });

  beforeEach(() => {
    log = [];
    ground = WorldTile.Sand;
    progress = signal<GameProgress>({ stories: {}, bag: {} });
    ready = signal(true);
    const run = (command: Parameters<typeof applyCommand>[1]) =>
      progress.update(now => applyCommand(now, command, [TEST_STORY]));
    advanceConfirmed = jasmine.createSpy().and.resolveTo();
    director = new StoryDirector(
      {
        progress,
        isReady: ready,
        reload: async () => {},
        advance: (storyId: string, stepId: string) =>
          run({ kind: 'advance', storyId, stepId }),
        collect: (itemId: 'wood') => run({ kind: 'collect', itemId }),
        advanceConfirmed
      } as unknown as ProgressService,
      {
        showToast: message => log.push(message),
        showPickup: icon => log.push(`+${icon}`),
        setTalking: talking => log.push(talking ? 'hold' : 'release'),
        openMinigame: minigame => {
          director.cancel();
          log.push(`open ${minigame}`);
        },
        setHeld: itemId => log.push(`held ${itemId}`),
        petGround: () => ground
      }
    );
    director.enter(TEST_WORLD);
  });

  it('plays a conversation line by line, with its toasts, then moves on', () => {
    director.talk('ann');
    expect(director.dialogue()).toEqual({
      speaker: 'Ann',
      line: 'one',
      isLast: false
    });
    director.continue();
    expect(director.dialogue()?.isLast).toBeTrue();
    expect(step()).toBeUndefined();
    director.continue();
    expect(director.dialogue()).toBeNull();
    expect(step()).toBe('Asked');
    expect(log).toEqual(['hold', 'between', 'release']);
  });

  it('changes nothing if a conversation is dropped part-way', () => {
    director.talk('ann');
    director.cancel();
    director.continue();
    expect(step()).toBeUndefined();
    expect(log).toEqual(['hold', 'release']);
  });

  describe('with a challenge', () => {
    beforeEach(() => {
      director.talk('cat');
      director.continue();
    });

    it('opens the mini-game once the talking is done', () => {
      expect(director.dialogue()).toBeNull();
      expect(director.challenge()?.targetScore).toBe(50);
      expect(step()).toBeUndefined();
      expect(log).toEqual(['hold', 'release', 'open avoid-the-junk']);
    });

    it('moves on as soon as it is won, even if the player then leaves', () => {
      director.finishChallenge(true);
      expect(director.dialogue()?.line).toBe('well done');
      expect(director.challenge()).toBeNull();
      director.cancel();
      expect(step()).toBe('Asked');
    });

    it('can be tried again if it is lost', () => {
      director.finishChallenge(false);
      expect(director.dialogue()?.line).toBe('too bad');
      director.continue();
      expect(step()).toBeUndefined();
      director.talk('cat');
      expect(director.dialogue()?.line).toBe('play');
    });

    it('is forgotten if the player leaves it', () => {
      director.cancel();
      director.finishChallenge(true);
      expect(step()).toBeUndefined();
    });
  });

  it('ignores mini-games that were not a challenge', () => {
    director.finishChallenge(true);
    expect(director.dialogue()).toBeNull();
    expect(step()).toBeUndefined();
  });

  it('does not start before the saved progress has loaded', () => {
    ready.set(false);
    expect(director.view().beatNpcId).toBeNull();
    director.talk('ann');
    expect(director.dialogue()).toBeNull();
  });

  it('marks who to talk to next, unless the player has to find them', () => {
    expect(director.view().isBeatMarked).toBeTrue();
    const start = { ...TEST_STORY.npcs['ann'].at['Start']!, isUnmarked: true };
    const ann = { ...TEST_STORY.npcs['ann'], at: { Start: start } };
    director.enter({
      ...TEST_WORLD,
      story: { ...TEST_STORY, npcs: { ann } }
    });
    expect(director.view().beatNpcId).toBe('ann');
    expect(director.view().isBeatMarked).toBeFalse();
  });

  it('shows the world where its story is', () => {
    expect(director.view().beatNpcId).toBe('ann');
    startAt('Found');
    expect(director.view().beatNpcId).toBeNull();
    expect(director.view().hasReached('Asked')).toBeTrue();
    expect(director.view().hasReached('Built')).toBeFalse();
  });

  it('floats things for the bag over the pet, and uses toasts for the story', () => {
    for (let i = 0; i < 3; i++) {
      director.search({ col: i, row: 9 }, WorldTile.Sand, 0);
    }
    expect(progress().bag.wood).toBeGreaterThan(0);
    expect(new Set(log)).toEqual(new Set(['+🪵']));

    log = [];
    startAt('Asked', { wood: 2 });
    for (let i = 0; i < 3; i++) {
      director.search({ col: i, row: 1 }, WorldTile.Sand, 0);
    }
    expect(step()).toBe('Found');
    expect(log).toEqual(['Found it!']);
  });

  it('makes recipes once the API agrees, and says why if it does not', async () => {
    startAt('Found', { wood: 2 });
    const [recipe] = availableRecipes([TEST_STORY], progress(), 3);
    const made = director.make(recipe);
    expect(director.making()).toBe('test/Built');
    await made;
    expect(advanceConfirmed).toHaveBeenCalledOnceWith('test', 'Built');
    advanceConfirmed.and.rejectWith(new Error('Not yet.'));
    await director.make(recipe);
    expect(director.making()).toBeNull();
    expect(log).toEqual(['Built!', 'Not yet.']);
  });

  it("finishes at the world's exit, which leads to the next", () => {
    startAt('Built');
    director.reachExit();
    expect(step()).toBe('Left');
    expect(director.exitCard()?.title).toBe('Done');
    expect(director.nextWorldId()).toBe('elsewhere');
  });

  it('shows the exit card only the first time, then just goes on through', () => {
    startAt('Built');
    expect(director.reachExit()).toBeFalse();
    director.closeExitCard();
    expect(director.reachExit()).toBeTrue();
    expect(director.exitCard()).toBeNull();
    expect(step()).toBe('Left');
  });

  it('leaves nothing behind when the pet goes to another world', () => {
    director.talk('ann');
    director.enter({ ...TEST_WORLD, id: 'quiet', story: undefined });
    expect(director.dialogue()).toBeNull();
    expect(director.view().beatNpcId).toBeNull();
    director.talk('ann');
    expect(director.dialogue()).toBeNull();
  });

  describe('using the shovel', () => {
    const useShovel = (now = 0) => director.use('shovel', now);

    beforeEach(() => {
      progress.set({ stories: { test: 'Start' }, bag: { shovel: 1 } });
      ground = WorldTile.WetSand;
    });

    it('only takes it out on the wet sand, at low tide', () => {
      ground = WorldTile.Sand;
      useShovel();
      expect(director.held()).toBeNull();
      expect(log).toEqual([
        'Dig in the dark wet sand by the water, when the tide is out.'
      ]);
      ground = WorldTile.WetSand;
      useShovel(LOW_TIDE_MS);
      expect(director.held()).toBeNull();
      useShovel(0);
      expect(director.held()).toBe('shovel');
      expect(log).toContain('held shovel');
    });

    it('needs one in the bag', () => {
      progress.set({ stories: { test: 'Start' }, bag: {} });
      useShovel();
      expect(director.held()).toBeNull();
    });

    it('puts it away on walking off the wet sand', () => {
      useShovel();
      director.search({ col: 9, row: 9 }, WorldTile.WetSand, 0);
      expect(director.held()).toBe('shovel');
      director.search({ col: 9, row: 10 }, WorldTile.Sand, 0);
      expect(director.held()).toBeNull();
      expect(log).toContain('held null');
    });

    it('puts it away to talk', () => {
      useShovel();
      director.talk('ann');
      expect(director.held()).toBeNull();
    });

    it('puts it away once it has dug something up', () => {
      // Before the director makes its ground search, which keeps Math.random
      spyOn(Math, 'random').and.returnValue(0);
      director.enter(BEACH);
      progress.set({
        stories: { meadow: 'Crossed', beach: 'HasShovel' },
        bag: { shovel: 1 }
      });
      useShovel();
      director.search({ col: 18, row: 35 }, WorldTile.WetSand, 0);
      expect(log).toContain('Dug up the Lighthouse Lens! Added to Bag.');
      expect(director.held()).toBeNull();
    });
  });

  it("moves the story on for the world's features, but only to their own steps", () => {
    director.enter({ ...TEST_WORLD, featureSteps: ['Asked'] });
    startAt('Start');
    director.reachStep('Found');
    expect(step()).toBe('Start');
    director.reachStep('Asked');
    expect(step()).toBe('Asked');
  });
});
