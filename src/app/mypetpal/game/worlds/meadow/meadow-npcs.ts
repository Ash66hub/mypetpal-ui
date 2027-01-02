import type { NpcLook, WorldNpc } from '../../world/npcs';

/** Pepper sails to the beach too, so he looks the same there. */
export const PEPPER_LOOK: NpcLook = {
  sheet: 'GoldenRetriever_spritesheet',
  hue: -10,
  saturation: 0.8,
  lightness: 0.6
};

export const MEADOW_NPCS: readonly WorldNpc[] = [
  {
    id: 'biscuit',
    name: 'Biscuit',
    spritePath: '/assets/npcs/biscuit.png',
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
    spritePath: '/assets/npcs/mochi.png',
    look: { sheet: 'Cat_spritesheet', hue: 0, saturation: 0, lightness: 0.9 },
    tile: { col: 12, row: 24 },
    facing: 'down',
    greetings: ['Oh, hello!', 'Mind the tall grass!', 'Hi, friend!']
  },
  {
    id: 'pepper',
    name: 'Pepper',
    spritePath: '/assets/npcs/pepper.png',
    look: PEPPER_LOOK,
    tile: { col: 26, row: 19 },
    facing: 'down',
    greetings: ['Hey! Nice to meet you!', 'Going somewhere fun?', 'Hiya!']
  },
  {
    id: 'clover',
    name: 'Clover',
    spritePath: '/assets/npcs/clover.png',
    look: { sheet: 'Cat_spritesheet', hue: 5, saturation: 1, lightness: 0.68 },
    tile: { col: 32, row: 22 },
    facing: 'left',
    greetings: ['Hi! Welcome to the meadow!', 'Hello there!', 'Back again?']
  },
  {
    id: 'bramble',
    name: 'Bramble',
    spritePath: '/assets/npcs/bramble.png',
    look: {
      sheet: 'Cat_spritesheet',
      hue: 205,
      saturation: 0.16,
      lightness: 0.6
    },
    tile: { col: 32, row: 16 },
    facing: 'down',
    greetings: ['Hmph.', 'Oh. You again.', 'Zzz... what?'],
    naps: true
  }
];
