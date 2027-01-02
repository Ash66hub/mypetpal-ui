import { BEACH_STORY } from '../worlds/beach/beach-story';
import { MEADOW_STORY } from '../worlds/meadow/meadow-story';
import type { StoryDefinition } from './story-types';

/**
 * Every story in the game, in the order they're played. Add new ones at the end. Kept apart from the worlds so that saving progress
 * and showing the bag don't depend on maps, art or Phaser.
 */
export const STORIES: readonly StoryDefinition[] = [MEADOW_STORY, BEACH_STORY];
