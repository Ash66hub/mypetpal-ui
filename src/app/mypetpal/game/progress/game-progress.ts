import { ITEMS, ItemAmount, ItemId } from '../items/item-catalog';
import type { StoryDefinition } from '../story/story-types';

/** A player's progress in every story, and what's in their bag. Same shape as the API's. */
export interface GameProgress {
  /** The current step of each story that's been started, by story id. */
  stories: Readonly<Record<string, string>>;
  /** How many of each item, by item id. */
  bag: Readonly<Partial<Record<ItemId, number>>>;
}

export const NEW_PROGRESS: GameProgress = { stories: {}, bag: {} };

/** A change to a player's progress. */
export type ProgressCommand =
  | { kind: 'advance'; storyId: string; stepId: string }
  | { kind: 'collect'; itemId: ItemId; requestId?: string }
  | { kind: 'reset-latest'; storyId: string }
  /** Developer mode: straight to any step. Only the API knows what that does to the bag. */
  | { kind: 'jump'; storyId: string; stepId: string };

export function quantityOf(progress: GameProgress, itemId: ItemId): number {
  return progress.bag[itemId] ?? 0;
}

export function stepIndex(story: StoryDefinition, stepId: string): number {
  return story.steps.findIndex(step => step.id === stepId);
}

/** Where the player is in a story; its first step if they haven't started it. */
export function currentStepIndex(
  progress: GameProgress,
  story: StoryDefinition
): number {
  return Math.max(0, stepIndex(story, progress.stories[story.id]));
}

export function hasReached(
  progress: GameProgress,
  story: StoryDefinition,
  stepId: string
): boolean {
  const index = stepIndex(story, stepId);
  return index >= 0 && currentStepIndex(progress, story) >= index;
}

/** The last story the player has started, going by the order they're played in. */
export function latestStory(
  progress: GameProgress,
  stories: readonly StoryDefinition[]
): StoryDefinition | null {
  return (
    [...stories].reverse().find(({ id }) => id in progress.stories) ?? null
  );
}

/**
 * What the API will make of a command, to show before it answers. A command that doesn't apply,
 * like a step that's already been reached, changes nothing. (Levels are left to the API.)
 */
export function applyCommand(
  progress: GameProgress,
  command: ProgressCommand,
  stories: readonly StoryDefinition[]
): GameProgress {
  if (command.kind === 'collect') {
    return {
      ...progress,
      bag: changeBag(progress.bag, [{ itemId: command.itemId, quantity: 1 }], 1)
    };
  }

  // Only the API knows what's left in the bag after a reset.
  if (command.kind === 'reset-latest' || command.kind === 'jump') {
    return progress;
  }

  const story = stories.find(({ id }) => id === command.storyId);
  if (!story) return progress;
  const target = stepIndex(story, command.stepId);
  if (target !== currentStepIndex(progress, story) + 1) return progress;
  const { takes = [], gives = [] } = story.steps[target];
  if (takes.some(a => quantityOf(progress, a.itemId) < a.quantity)) {
    return progress;
  }
  return {
    stories: { ...progress.stories, [story.id]: command.stepId },
    bag: changeBag(changeBag(progress.bag, takes, -1), gives, 1)
  };
}

function changeBag(
  bag: GameProgress['bag'],
  amounts: readonly ItemAmount[],
  sign: 1 | -1
): GameProgress['bag'] {
  const changed = { ...bag };
  for (const { itemId, quantity } of amounts) {
    changed[itemId] = Math.min(
      ITEMS[itemId].maxQuantity ?? 1,
      (changed[itemId] ?? 0) + sign * quantity
    );
  }
  return changed;
}
