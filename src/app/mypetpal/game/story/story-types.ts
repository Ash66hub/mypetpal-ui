import type { ItemAmount, ItemId } from '../items/item-catalog';
import type { MinigameId } from '../minigames/minigame';
import type { Tide } from '../world/tide';
import type { TilePoint, WorldTile } from '../world/world-map';

/** A mini-game a character asks the player to play, straight after talking. */
export interface Challenge<S extends string = string> {
  minigame: MinigameId;
  /** The mini-game closes as soon as the player has this many points. */
  targetScore: number;
  /** The step that winning reaches. */
  reaches: S;
  /** What they say when the player wins. */
  won: { cues: readonly Cue[] };
  /** What they say when the player gives up. Talking to them again starts over. */
  lost: { cues: readonly Cue[] };
}

/** One thing that happens in a conversation. `**bold**` and `*actions*` are marked up in lines. */
export type Cue = { say: string } | { toast: string };

export interface Conversation<S extends string = string> {
  cues: readonly Cue[];
  /** The step the story reaches once the conversation is over, if it moves on. */
  next?: S;
  /** A mini-game that has to be won for the story to move on, instead of `next`. */
  challenge?: Challenge<S>;
  /** No "!" for this one, so the player has to find the character without help. */
  isUnmarked?: boolean;
  /**
   * What they say instead while the bag doesn't have everything the step this leads to takes, like
   * "come back with 5 shells". Without one, the conversation plays anyway and the step waits.
   */
  waiting?: { cues: readonly Cue[] };
}

/** A character's part in a story. */
export interface NpcScript<S extends string = string> {
  /** What they say until the story gets to them; `after` if left out. */
  before?: Conversation<S>;
  /** What they say at particular steps. */
  at: Partial<Record<S, Conversation<S>>>;
  /** What they say once their part is over. */
  after: Conversation<S>;
}

/** A point in a story, and what reaching it takes and gives. The API enforces the same rules. */
export interface StoryStep<S extends string = string> {
  id: S;
  takes?: readonly ItemAmount[];
  gives?: readonly ItemAmount[];
  minLevel?: number;
}

/** Tiles from one corner to the other, inclusive. */
export interface TileArea {
  from: TilePoint;
  to: TilePoint;
}

interface FindRuleBase<S extends string> {
  /** The kind of ground it's found in. */
  tile: WorldTile;
  /** Only in this part of the world; anywhere with the right ground if left out. */
  area?: TileArea;
  /** Only from this step on. */
  from?: S;
  /** Only before this step. */
  until?: S;
  /** The odds of finding it on each tile. */
  chance: number;
  /** It always turns up by this many tiles. */
  guaranteedBy: number;
  /** How long a searched tile has nothing more to find (ms); no wait if left out. */
  restMs?: number;
  /** Only at this tide (see world/tide.ts); at any tide if left out. */
  tide?: Tide;
  /** Only while the pet is holding this, like a shovel (see StoryDirector.use). */
  using?: ItemId;
}

/** Something the pet can find by walking around. */
export type FindRule<S extends string = string> = FindRuleBase<S> &
  (
    | {
        /** Goes in the bag, with a "+1" over the pet. */
        itemId: ItemId;
        /** Stops turning up once the bag has this many; if left out, once it's full. */
        enough?: number;
      }
    | {
        /** Moves the story on, with a toast. */
        reaches: S;
        toast: string;
        icon: string;
      }
  );

/** Something made from the bag. What it needs is whatever reaching its step takes. */
export interface Recipe<S extends string = string> {
  reaches: S;
  /** The item in the bag it's shown with, like a manual. */
  shownWith: ItemId;
  label: string;
  busyLabel: string;
  toast: string;
  icon: string;
}

/**
 * A story: an ordered list of steps, and the conversations, finds and recipes that move it along
 * them. A story is plain data; StoryDirector plays it. Each step is reached from the one before.
 */
export interface StoryDefinition<S extends string = string> {
  id: string;
  /** What to call it when talking to the player. */
  title: string;
  steps: readonly StoryStep<S>[];
  /** By character id, as in the world's list of characters. */
  npcs: Readonly<Record<string, NpcScript<NoInfer<S>>>>;
  finds?: readonly FindRule<NoInfer<S>>[];
  recipes?: readonly Recipe<NoInfer<S>>[];
}

/** Defines a story, checking at compile time that every step it mentions is one of its own. */
export function defineStory<const S extends string>(
  story: StoryDefinition<S>
): StoryDefinition {
  return story as unknown as StoryDefinition;
}

/** A conversation that's only talk. */
export function say(...lines: string[]): { cues: readonly Cue[] } {
  return { cues: lines.map(line => ({ say: line })) };
}
