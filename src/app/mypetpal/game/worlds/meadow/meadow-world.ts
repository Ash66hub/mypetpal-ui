import { BoatCrossing } from '../../world/features/boat-crossing';
import { WaterGlints } from '../../world/features/water-glints';
import { findTile } from '../../world/world-map';
import type { WorldDefinition } from '../world-definition';
import { MEADOW_ROWS } from './meadow-map';
import { MEADOW_NPCS } from './meadow-npcs';
import { MEADOW_STORY } from './meadow-story';

const FRONT_DOOR = findTile('D', MEADOW_ROWS);
/** The shore end of the dock. */
const DOCK = findTile('d', MEADOW_ROWS);

/** Stage 1: the meadow around the pet's house. */
export const MEADOW: WorldDefinition = {
  id: 'meadow',
  banner: { stage: 'Stage 1', title: 'The Meadow' },
  musicUrl:
    'https://awntqvnovwpwyxiqexfr.supabase.co/storage/v1/object/public/mypetpal-music/stage-1-meadow.mp3',
  rows: MEADOW_ROWS,
  entry: { col: FRONT_DOOR.col, row: FRONT_DOOR.row + 1 },
  // Sailing back from the beach, the pet gets out onto the dock
  arrivals: { beach: DOCK },
  backgroundColor: '#1b5e20',
  npcs: MEADOW_NPCS,
  story: MEADOW_STORY,
  createFeatures: () => [
    new WaterGlints(120),
    new BoatCrossing({ availableFrom: 'BoatBuilt' })
  ],
  exit: {
    reaches: 'Crossed',
    leadsTo: 'beach',
    card: {
      icon: '🏖️',
      title: 'Stage 1 complete!',
      message: 'You made it across the river to the Beach!',
      action: 'Step onto the sand'
    }
  }
};
