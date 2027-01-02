import { BEACH } from './beach/beach-world';
import { MEADOW } from './meadow/meadow-world';
import type { WorldDefinition } from './world-definition';

/** Every world in the game. Add new ones here. */
export const WORLDS: readonly WorldDefinition[] = [MEADOW, BEACH];

/** The world outside the house's front door. */
export const HOME_WORLD: WorldDefinition = MEADOW;

export function findWorld(id: string): WorldDefinition | null {
  return WORLDS.find(world => world.id === id) ?? null;
}
