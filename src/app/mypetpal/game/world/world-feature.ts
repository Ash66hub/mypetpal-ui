import type * as Phaser from 'phaser';
import type { TilePoint, WorldLayers } from './world-map';

/** Where a world's story is, as far as the scene needs to show it. */
export interface StoryView {
  /** Who to talk to next. */
  beatNpcId: string | null;
  /** Whether they get a "!" over their head. */
  isBeatMarked: boolean;
  hasReached(stepId: string): boolean;
}

/** What a feature can see and do in the world it's part of. WorldScene provides this. */
export interface WorldContext {
  readonly scene: Phaser.Scene;
  readonly layers: WorldLayers;
  readonly pet: Phaser.Physics.Arcade.Sprite;
  readonly story: StoryView;
  /** Where the pet's feet are, in world px. */
  petFeet(): { x: number; y: number };
  /** The tile the pet's feet are on. */
  petTile(): TilePoint;
  /** Plays one of the pet's animations, e.g. 'idle' or 'walk_down'. */
  animatePet(animation: string): void;
  /**
   * Takes over from the player: the pet stops, nothing blocks it, and the camera follows it, looking
   * `lookAheadY` px further down. Nothing interrupts it until endCutscene.
   */
  beginCutscene(lookAheadY?: number): void;
  /** Puts the pet down on a tile and gives the controls back to the player. */
  endCutscene(petTile: TilePoint): void;
  /** The pet has left this world; what happens next is up to the world's `exit`. */
  reachExit(): void;
}

/**
 * Something special about a world, like the meadow's boat trip. Worlds list the features they have
 * (see WorldDefinition), so a new quirk is a new class here rather than a change to WorldScene.
 * A feature is made afresh each time its world is entered.
 */
export interface WorldFeature {
  create(context: WorldContext): void;
  /** Every frame while the player is in control. */
  update?(): void;
  /** The story moved on. Also called once after everything is created. */
  storyChanged?(): void;
  /** The pet has come back from the exit, if this feature is what took it there. */
  returnFromExit?(): void;
}
