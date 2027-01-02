import type { StoryDefinition } from '../story/story-types';
import type { WorldFeature } from '../world/world-feature';
import type { TilePoint } from '../world/world-map';
import type { WorldNpc } from '../world/npcs';

/** What the player sees on leaving a world. */
export interface ExitCard {
  icon: string;
  title: string;
  message: string;
  /** The button that closes the card. */
  action: string;
}

/** A way out of a world, which one of its features takes the pet to. */
export interface WorldExit {
  /** The story step that leaving reaches. */
  reaches?: string;
  /** The id of the world on the other side; without one, the pet comes back. */
  leadsTo?: string;
  card: ExitCard;
}

/** Shown briefly in the center of the screen whenever the pet enters this stage. */
export interface StageBanner {
  stage: string;
  title: string;
}

/**
 * A place outside the pet's house: its map, who lives there, its story and what's special about it.
 * Everything here is data except `features`; WorldScene draws any world from its definition. To add
 * one, see docs/adding-a-world.md.
 */
export interface WorldDefinition {
  id: string;
  /** Title shown in the center each time the pet enters this stage. */
  banner?: StageBanner;
  /** Optional background music track URL played while in this stage. */
  musicUrl?: string;
  /** The map; one character per tile, see WORLD_LEGEND. */
  rows: readonly string[];
  /** Where the pet arrives. */
  entry: TilePoint;
  /** Where the pet arrives from particular worlds instead, by their ids. */
  arrivals?: Readonly<Record<string, TilePoint>>;
  /** What shows past the edges of the map, e.g. '#1b5e20'. */
  backgroundColor: string;
  npcs: readonly WorldNpc[];
  story?: StoryDefinition;
  /** Makes this world's special features, each time it's entered. */
  createFeatures?(): WorldFeature[];
  /** The story steps its features reach (WorldContext.advance), like lighting a lighthouse. */
  featureSteps?: readonly string[];
  exit?: WorldExit;
}
