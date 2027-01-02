import type { MinigameId } from '../minigames/minigame';
import {
  GameProgress,
  currentStepIndex,
  hasReached,
  quantityOf,
  stepIndex
} from '../progress/game-progress';
import { ITEMS } from '../items/item-catalog';
import type { Conversation, Recipe, StoryDefinition } from './story-types';

/** What a character says at this point in a story; null for anyone who isn't in it. */
export function talkTo(
  story: StoryDefinition,
  npcId: string,
  progress: GameProgress
): Conversation | null {
  const script = story.npcs[npcId];
  if (!script) return null;
  const current = currentStepIndex(progress, story);
  const now = script.at[story.steps[current].id];
  if (now) {
    return now.waiting && !canReach(story, stepReachedBy(now), progress)
      ? now.waiting
      : now;
  }
  const firstPart = Math.min(
    ...Object.keys(script.at).map(stepId => stepIndex(story, stepId))
  );
  return script.before && current < firstPart ? script.before : script.after;
}

/** Whether the bag has everything a step takes. */
function canReach(
  story: StoryDefinition,
  stepId: string | null,
  progress: GameProgress
): boolean {
  const step = story.steps.find(({ id }) => id === stepId);
  return (step?.takes ?? []).every(
    ({ itemId, quantity }) => quantityOf(progress, itemId) >= quantity
  );
}

/** The step a conversation leads to, whether by talking or by winning its challenge. */
export function stepReachedBy(
  conversation: Conversation | undefined
): string | null {
  return conversation?.next ?? conversation?.challenge?.reaches ?? null;
}

/**
 * The character who moves the story on if the player talks to them now. Nobody, while the one who
 * will is waiting for something in the bag.
 */
export function nextBeatNpc(
  story: StoryDefinition,
  progress: GameProgress
): string | null {
  const { id } = story.steps[currentStepIndex(progress, story)];
  const npcId = Object.keys(story.npcs).find(npcId =>
    stepReachedBy(story.npcs[npcId].at[id])
  );
  if (!npcId) return null;
  return stepReachedBy(talkTo(story, npcId, progress) ?? undefined)
    ? npcId
    : null;
}

export interface Requirement {
  text: string;
  isMet: boolean;
}

/** A recipe the player could use now, and what it needs. */
export interface AvailableRecipe {
  /** Unique across stories. */
  key: string;
  storyId: string;
  recipe: Recipe;
  requirements: readonly Requirement[];
  canMake: boolean;
}

/** The recipes of any story that's at the point where they can be made. */
export function availableRecipes(
  stories: readonly StoryDefinition[],
  progress: GameProgress,
  level: number
): AvailableRecipe[] {
  return stories.flatMap(story => {
    const nextStep = story.steps[currentStepIndex(progress, story) + 1];
    return (story.recipes ?? [])
      .filter(recipe => recipe.reaches === nextStep?.id)
      .map(recipe => {
        const requirements: Requirement[] = (nextStep.takes ?? []).map(
          ({ itemId, quantity }) => {
            const held = quantityOf(progress, itemId);
            return {
              text: `${quantity} ${nameFor(itemId, quantity)} (you have ${held})`,
              isMet: held >= quantity
            };
          }
        );
        if (nextStep.minLevel) {
          requirements.push({
            text: `Level ${nextStep.minLevel} (you're level ${level})`,
            isMet: level >= nextStep.minLevel
          });
        }
        return {
          key: `${story.id}/${recipe.reaches}`,
          storyId: story.id,
          recipe,
          requirements,
          canMake: requirements.every(({ isMet }) => isMet)
        };
      });
  });
}

/** e.g. "wood", "1 map piece", "3 map pieces". */
function nameFor(itemId: keyof typeof ITEMS, quantity: number): string {
  const { name, plural } = ITEMS[itemId];
  return (quantity === 1 ? name : (plural ?? name)).toLowerCase();
}

/** Mini-games anyone can play, without having met them in a story. */
export const STARTER_MINIGAMES: readonly MinigameId[] = ['avoid-the-junk'];

/**
 * The mini-games the player can play from the panel: the starters, and any that a character has
 * challenged them to and they've beaten (the story has reached what winning reaches).
 */
export function unlockedMinigames(
  progress: GameProgress,
  stories: readonly StoryDefinition[]
): MinigameId[] {
  const unlocked = new Set<MinigameId>(STARTER_MINIGAMES);
  for (const story of stories) {
    for (const script of Object.values(story.npcs)) {
      const conversations = [
        script.before,
        script.after,
        ...Object.values(script.at)
      ];
      for (const conversation of conversations) {
        const challenge = conversation?.challenge;
        if (challenge && hasReached(progress, story, challenge.reaches)) {
          unlocked.add(challenge.minigame);
        }
      }
    }
  }
  return [...unlocked];
}
