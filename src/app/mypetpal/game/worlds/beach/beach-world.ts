import { BoatCrossing } from '../../world/features/boat-crossing';
import { DistantIsland } from '../../world/features/distant-island';
import { Ferry } from '../../world/features/ferry';
import { LIGHTING_MS, Lighthouse } from '../../world/features/lighthouse';
import { Stowaway } from '../../world/features/stowaway';
import { Tides } from '../../world/features/tides';
import { WaterGlints } from '../../world/features/water-glints';
import { findTile } from '../../world/world-map';
import type { WorldDefinition } from '../world-definition';
import { BEACH_ROWS } from './beach-map';
import { BEACH_NPCS } from './beach-npcs';
import { BEACH_STORY } from './beach-story';

/** Misty Isle, out to sea to the south-west: well away from the lighthouse point. */
const MISTY_ISLE = { col: 5, row: 47 };

/** The far end of the dock, where the boat from the meadow ties up. */
const DOCK = findTile('d', BEACH_ROWS);

/** Stage 2: the beach across the river. */
export const BEACH: WorldDefinition = {
  id: 'beach',
  banner: { stage: 'Stage 2', title: 'The Beach' },
  musicUrl:
    'https://awntqvnovwpwyxiqexfr.supabase.co/storage/v1/object/public/mypetpal-music/stage-2-beach.mp3',
  rows: BEACH_ROWS,
  entry: DOCK,
  backgroundColor: '#1f84a0',
  npcs: BEACH_NPCS,
  story: BEACH_STORY,
  createFeatures: () => [
    new Tides(),
    new DistantIsland({ at: MISTY_ISLE }),
    new WaterGlints(200),
    // The boat the pet came in, to sail back to the meadow in
    new BoatCrossing({ sailsTo: 'meadow' }),
    // Pepper came too, hiding in it
    new Stowaway({ npcId: 'pepper', hidesUntil: 'MetPepper' }),
    new Lighthouse({ opensAt: 'LighthouseRepaired', reaches: 'LighthouseLit' }),
    // Once the light's on, the ferry comes in to the pier from Misty Isle
    new Ferry({
      comesAt: 'LighthouseLit',
      setsOffAfterMs: LIGHTING_MS,
      home: MISTY_ISLE
    })
  ],
  featureSteps: ['LighthouseLit'],
  exit: {
    reaches: 'Departed',
    // Add leadsTo: 'misty-isle' once Stage 3 exists
    card: {
      icon: '🏝️',
      title: 'Stage 2 complete!',
      message:
        'The lighthouse is shining, and the ferry is taking you to Misty Isle. Coming soon!',
      action: 'Back to the beach'
    }
  }
};
