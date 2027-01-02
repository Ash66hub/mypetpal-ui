import type * as Phaser from 'phaser';
import type { TilePoint, WorldLayers } from './world-map';

/** Where a world's story is, as far as the scene needs to show it. */
export interface StoryView {
  /** Who to talk to next. */
  beatNpcId: string | null;
  /** Whether they get a "!" over their head. */
  isBeatMarked: boolean;
  hasReached(stepId: string): boolean;
  /**
   * Whether the player's saved progress has arrived. Until it has, nothing has been reached, so a
   * feature shouldn't act as if the story were at its start.
   */
  isReady: boolean;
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
  /** The pet has left this world for another, by some way other than its `exit`. */
  travelTo(worldId: string): void;
  /** One of the world's characters, to hide or bring out. Null if there's no such character. */
  npc(id: string): WorldNpcHandle | null;
  /** Starts a conversation with a character, as if the player had asked to talk to them. */
  talkTo(npcId: string): void;
  /** Tells the player something, the way the story does. */
  toast(message: string, icon: string): void;
  /**
   * Moves the world's story on to a step, if it's the next one. The world lists the steps its
   * features reach, in `featureSteps`.
   */
  advance(stepId: string): void;
  /**
   * Changes what stands on a tile, as far as getting about goes: a blocking tile like
   * WorldTile.WaterCalm stops the pet, and -1 clears it. Nothing is drawn; that's up to the feature.
   */
  setObstacle(tile: TilePoint, obstacle: number): void;
  /** Plays the short transition jingle (e.g. the moment the pet boards a boat or ferry). */
  playTransition(): void;
  /** Whether something like a boat trip is on. */
  isInCutscene(): boolean;
  /**
   * Stops the pet in place and hides story prompts while a short world moment plays (such as a
   * character jumping out in surprise). Doesn't move the pet or start a cutscene.
   */
  holdForEvent(holding: boolean): void;
}

/** What a feature can do with one of the world's characters. */
export interface WorldNpcHandle {
  readonly sprite: Phaser.GameObjects.Sprite;
  /** Where their feet are when they're standing on their tile, in world px. */
  readonly feet: { x: number; y: number };
  /**
   * A hidden character isn't drawn, doesn't block the pet, and can't be talked to or greet it. Put
   * back on their tile when shown.
   */
  setHidden(hidden: boolean): void;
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
  /**
   * The pet has come back from the world's exit. Every feature hears this; only the one that took
   * the pet there should do anything.
   */
  returnFromExit?(): void;
}
