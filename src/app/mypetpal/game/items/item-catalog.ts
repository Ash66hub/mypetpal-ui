/** Everything that can be in the bag, from any world. The API has the same ids (GameCatalog.cs). */

export interface ItemDefinition {
  name: string;
  icon: string;
  description: string;
  /** How many fit in the bag; 1 if left out. */
  maxQuantity?: number;
}

const CATALOG = {
  boat: {
    name: 'Boat',
    icon: '🛶',
    description: 'Waiting for you at the river.'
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
