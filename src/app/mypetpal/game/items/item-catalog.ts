import { Tide, msUntilTurn, tideAt } from '../world/tide';
import { WorldTile } from '../world/world-map';

/** Everything that can be in the bag, from any world. The API has the same ids (GameCatalog.cs). */

export interface ItemDefinition {
  name: string;
  icon: string;
  description: string;
  /** How many fit in the bag; 1 if left out. */
  maxQuantity?: number;
  /** Its name when there's more than one, if it isn't the same, like "Map Pieces". */
  plural?: string;
  /** Something about it that changes, shown under the description and kept up to date. */
  liveText?(now: number): string;
  /** It can be taken out of the bag and held, like a shovel (see StoryDirector.use). */
  use?: ItemUse;
  /** Which tab of the bag it's in: tools are things to use; anything else is an item. */
  kind?: 'tool';
}

/** The tabs of the bag. */
export type BagTab = 'items' | 'tools';

export function bagTabOf(item: ItemDefinition): BagTab {
  return item.kind === 'tool' ? 'tools' : 'items';
}

/** How an item is used: where, and when. */
export interface ItemUse {
  /** On the bag's button, e.g. "Use Shovel". */
  label: string;
  /** The only ground it can be used on. Walking off it puts the item away. */
  ground: WorldTile;
  /** Only at this tide, if it matters. */
  tide?: Tide;
  /** What to tell the player who tries to use it anywhere else. */
  where: string;
}

const CATALOG = {
  boat: {
    name: 'Boat',
    icon: '🛶',
    description: 'Waiting for you at the Meadow harbour.',
    kind: 'tool'
  },
  'boat-manual': {
    name: 'Boat Manual',
    icon: '📘',
    description: 'How to build a boat.'
  },
  ring: { name: 'Ring', icon: '💍', description: "Mochi's lost ring." },
  'borrowed-map': {
    name: 'Borrowed Map',
    icon: '🗺️',
    description: 'Biscuit borrowed this from Pepper.'
  },
  'special-treat': {
    name: 'Special Treat',
    icon: '🍪',
    description: "Clover's treat for Bramble."
  },
  wood: {
    name: 'Wood',
    icon: '🪵',
    description: 'Good for building things.',
    maxQuantity: 99
  },
  seashell: {
    name: 'Seashell',
    icon: '🐚',
    description: 'From the tide pools, at low tide.',
    maxQuantity: 99
  },
  'lighthouse-key': {
    name: 'Lighthouse Key',
    icon: '🗝️',
    description: "Skipper's. Dune was minding it. For three summers."
  },
  driftwood: {
    name: 'Driftwood',
    icon: '🪵',
    description: 'Washed up by the high tide. For the lighthouse stairs.',
    maxQuantity: 99
  },
  'message-bottle': {
    name: 'Message in a Bottle',
    icon: '🍾',
    description: 'A note inside. The paw print on it looks very familiar.'
  },
  'map-piece': {
    name: 'Map Piece',
    icon: '📜',
    description: 'A torn piece of an old map. Three make a whole one.',
    plural: 'Map Pieces',
    maxQuantity: 3
  },
  'treasure-map': {
    name: 'Treasure Map',
    icon: '🗺️',
    description:
      'X marks the spot. Three palms in a row. Straight south of the middle one, down where the sea goes out.'
  },
  shovel: {
    name: 'Shovel',
    icon: '⛏️',
    description:
      "Pebble's. For digging in the wet sand by the water, at low tide.",
    kind: 'tool',
    use: {
      label: 'Use Shovel',
      ground: WorldTile.WetSand,
      tide: 'low',
      where: 'Dig in the dark wet sand by the water, when the tide is out.'
    }
  },
  'lighthouse-lens': {
    name: 'Lighthouse Lens',
    icon: '🔍',
    description: 'A big glass lens. Skipper buried it to keep it safe.'
  },
  'tide-chart': {
    name: 'Tide Chart',
    icon: '🌊',
    description: "Coral's spare. It says when the tide turns.",
    kind: 'tool',
    liveText: tideChartText
  }
} satisfies Record<string, ItemDefinition>;

export type ItemId = keyof typeof CATALOG;

export interface ItemAmount {
  itemId: ItemId;
  quantity: number;
}

/** In the order the bag shows them. */
export const ITEMS: Readonly<Record<ItemId, ItemDefinition>> = CATALOG;
export const ITEM_IDS = Object.keys(CATALOG) as ItemId[];

/** e.g. "Low tide. Turns in 1:05." */
function tideChartText(now: number): string {
  const seconds = Math.ceil(msUntilTurn(now) / 1000);
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return `${tideAt(now) === 'low' ? 'Low' : 'High'} tide. Turns in ${clock}.`;
}
