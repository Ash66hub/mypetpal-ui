import {
  GameProgress,
  currentStepIndex,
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
  if (now) return now;
  const firstPart = Math.min(
    ...Object.keys(script.at).map(stepId => stepIndex(story, stepId))
  );
  return script.before && current < firstPart ? script.before : script.after;
}

/** The step a conversation leads to, whether by talking or by winning its challenge. */
export function stepReachedBy(
  conversation: Conversation | undefined
): string | null {
  return conversation?.next ?? conversation?.challenge?.reaches ?? null;
}

/** The character who moves the story on if the player talks to them now. */
export function nextBeatNpc(
  story: StoryDefinition,
  progress: GameProgress
): string | null {
  const { id } = story.steps[currentStepIndex(progress, story)];
  return (
    Object.keys(story.npcs).find(npcId =>
      stepReachedBy(story.npcs[npcId].at[id])
    ) ?? null
  );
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
              text: `${quantity} ${ITEMS[itemId].name.toLowerCase()} (you have ${held})`,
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
