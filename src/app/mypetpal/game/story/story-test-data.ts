import { WorldTile } from '../world/world-map';
import type { WorldDefinition } from '../worlds/world-definition';
import { defineStory, say } from './story-types';

/** A made-up world for specs, so that they test the engine rather than the real stories. */
export const TEST_STORY = defineStory({
  id: 'test',
  title: 'Test Stage',
  steps: [
    { id: 'Start' },
    { id: 'Asked' },
    { id: 'Found', gives: [{ itemId: 'ring', quantity: 1 }] },
    {
      id: 'Built',
      takes: [{ itemId: 'wood', quantity: 2 }],
      gives: [{ itemId: 'boat', quantity: 1 }],
      minLevel: 3
    },
    { id: 'Left' }
  ],
  npcs: {
    ann: {
      before: say('not yet'),
      at: {
        Asked: say('waiting'),
        Start: {
          cues: [{ say: 'one' }, { toast: 'between' }, { say: 'two' }],
          next: 'Asked'
        }
      },
      after: say('after')
    },
    cat: {
      at: {
        Start: {
          cues: [{ say: 'play' }],
          challenge: {
            minigame: 'avoid-the-junk',
            targetScore: 50,
            reaches: 'Asked',
            won: say('well done'),
            lost: say('too bad')
          }
        }
      },
      after: say('after')
    },
    bob: {
      before: say('before'),
      at: { Found: say('now') },
      after: say('after')
    }
  },
  finds: [
    {
      reaches: 'Found',
      toast: 'Found it!',
      icon: '💍',
      tile: WorldTile.Sand,
      area: { from: { col: 0, row: 0 }, to: { col: 4, row: 4 } },
      from: 'Asked',
      until: 'Found',
      chance: 0.5,
      guaranteedBy: 3
    },
    {
      itemId: 'wood',
      enough: 2,
      tile: WorldTile.Sand,
      until: 'Built',
      chance: 0.5,
      guaranteedBy: 3,
      restMs: 100
    }
  ],
  recipes: [
    {
      reaches: 'Built',
      shownWith: 'ring',
      label: 'Build',
      busyLabel: 'Building',
      toast: 'Built!',
      icon: '🛶'
    }
  ]
});

export const TEST_WORLD: WorldDefinition = {
  id: 'test-world',
  rows: ['...', '...', '...'],
  entry: { col: 1, row: 1 },
  backgroundColor: '#000000',
  npcs: [
    {
      id: 'ann',
      name: 'Ann',
      look: { sheet: 'Cat_spritesheet', hue: 0, saturation: 1, lightness: 1 },
      tile: { col: 0, row: 0 },
      facing: 'down',
      greetings: ['Hi']
    }
  ],
  story: TEST_STORY,
  exit: {
    reaches: 'Left',
    leadsTo: 'elsewhere',
    card: { icon: '🏁', title: 'Done', message: 'Well done.', action: 'Go on' }
  }
};
