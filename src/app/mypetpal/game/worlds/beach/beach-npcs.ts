import type { WorldNpc } from '../../world/npcs';
import { PEPPER_LOOK } from '../meadow/meadow-npcs';

export const BEACH_NPCS: readonly WorldNpc[] = [
  {
    id: 'pepper',
    name: 'Pepper',
    spritePath: '/assets/npcs/pepper.png',
    look: PEPPER_LOOK,
    // At the foot of the dock, where he lands when he jumps out of the boat
    tile: { col: 23, row: 7 },
    facing: 'left',
    greetings: ['We made it!', 'Sand between my paws!', 'Hiya!']
  },
  {
    id: 'coral',
    name: 'Coral',
    spritePath: '/assets/npcs/coral.png',
    look: {
      sheet: 'GoldenRetriever_spritesheet',
      hue: -25,
      saturation: 1.2,
      lightness: 1
    },
    // Watching the water from the tide line
    tile: { col: 26, row: 33 },
    facing: 'down',
    greetings: ['*Tweet!* Hi!', 'Watch the tide!', 'Stay safe out there!']
  },
  {
    id: 'skipper',
    name: 'Skipper',
    spritePath: '/assets/npcs/skipper.png',
    look: {
      sheet: 'GoldenRetriever_spritesheet',
      hue: 0,
      saturation: 0.1,
      lightness: 1.1
    },
    // On the boardwalk, outside his shack
    tile: { col: 11, row: 19 },
    facing: 'down',
    greetings: ['Ahoy there.', 'Eh? Who goes there?', 'Lovely sea breeze.']
  },
  {
    id: 'dune',
    name: 'Dune',
    spritePath: '/assets/npcs/dune.png',
    look: {
      sheet: 'GoldenRetriever_spritesheet',
      hue: 10,
      saturation: 1,
      lightness: 1.25
    },
    // By the waves
    tile: { col: 12, row: 34 },
    facing: 'down',
    greetings: ['Duuude!', 'Sup!', 'Gnarly waves today!']
  },
  {
    id: 'kelp',
    name: 'Kelp',
    look: {
      sheet: 'Cat_spritesheet',
      hue: 90,
      saturation: 0.5,
      lightness: 0.7
    },
    // Lurking behind the snack shack, with his back to everyone
    tile: { col: 24, row: 14 },
    facing: 'up',
    greetings: ['*Psst.*', "I'm not here.", 'Did anyone follow you?']
  },
  {
    id: 'marina',
    name: 'Marina',
    look: {
      sheet: 'Cat_spritesheet',
      hue: 250,
      saturation: 0.7,
      lightness: 0.9
    },
    tile: { col: 33, row: 27 },
    facing: 'left',
    greetings: ["Don't touch!", 'Admire from a distance.', 'Magnificent, no?']
  },
  {
    id: 'pebble',
    name: 'Pebble',
    look: {
      sheet: 'Cat_spritesheet',
      hue: 20,
      saturation: 0.3,
      lightness: 1.25
    },
    // Beside the way into the first tide pool
    tile: { col: 35, row: 13 },
    facing: 'right',
    greetings: ['Oh... hi...', '...', 'Um... hello...']
  }
];
