import { BoatCrossing } from '../../world/features/boat-crossing';
import { WaterGlints } from '../../world/features/water-glints';
import { findTile } from '../../world/world-map';
import type { WorldDefinition } from '../world-definition';
import { MEADOW_ROWS } from './meadow-map';
import { MEADOW_NPCS } from './meadow-npcs';
import { MEADOW_STORY } from './meadow-story';

const FRONT_DOOR = findTile('D', MEADOW_ROWS);

/** Stage 1: the meadow around the pet's house. */
export const MEADOW: WorldDefinition = {
  id: 'meadow',
  rows: MEADOW_ROWS,
  entry: { col: FRONT_DOOR.col, row: FRONT_DOOR.row + 1 },
  backgroundColor: '#1b5e20',
  npcs: MEADOW_NPCS,
  story: MEADOW_STORY,
  createFeatures: () => [
    new WaterGlints(120),
    new BoatCrossing({ availableFrom: 'BoatBuilt' })
  ],
  exit: {
    reaches: 'Crossed',
    // Add leadsTo: 'beach' once Stage 2 exists
    card: {
      icon: '🏖️',
      title: 'Stage 1 complete!',
      message: 'You made it across the river. The Beach is coming soon.',
      action: 'Back to the meadow'
    }
  }
};
