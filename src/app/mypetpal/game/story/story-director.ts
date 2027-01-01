import { computed, signal } from '@angular/core';
import { ProgressService } from '../../../core/progress/progress.service';
import { ITEMS } from '../items/item-catalog';
import { hasReached } from '../progress/game-progress';
import type { StoryView } from '../world/world-feature';
import type { TilePoint } from '../world/world-map';
import type { ExitCard, WorldDefinition } from '../worlds/world-definition';
import { GroundSearch } from './ground-search';
import { AvailableRecipe, nextBeatNpc, talkTo } from './story-engine';
import type { Challenge, Conversation } from './story-types';
import type { MinigameId } from '../minigames/minigame';

/** How the story reaches the rest of the game. */
export interface StoryHost {
  showToast(message: string, icon: string): void;
  /** Shows that the pet has picked something up. */
  showPickup(icon: string): void;
  /** Holds the pet still while a conversation is on. */
  setTalking(talking: boolean): void;
  /** Opens a mini-game. The director hears how it went through finishChallenge. */
  openMinigame(minigame: MinigameId): void;
}

export interface DialogueLine {
  speaker: string;
  line: string;
  isLast: boolean;
}

const TALK_TOAST_ICON = '🎒';
const NOTHING_TO_SHOW: StoryView = {
  beatNpcId: null,
  isBeatMarked: false,
  hasReached: () => false
};

/**
 * Plays the story of whichever world the pet is in: its conversations, finds, recipes and exit. It
 * knows how stories work but not what happens in any of them; that's all in their definitions.
 */
export class StoryDirector {
  /** The line being said, for the dialogue box. */
  readonly dialogue = signal<DialogueLine | null>(null);
  /** What to show the player who has just reached the world's exit. */
  readonly exitCard = signal<ExitCard | null>(null);
  /** The key of the recipe being made. */
  readonly making = signal<string | null>(null);
  /** The challenge being played, while its mini-game is open. */
  readonly challenge = signal<Challenge | null>(null);

  private readonly world = signal<WorldDefinition | null>(null);
  private conversation: Conversation | null = null;
  private cueIndex = 0;
  private speaker = '';
  private ground: GroundSearch | null = null;

  /** Where the current world's story is, for the scene to show. */
  readonly view = computed<StoryView>(() => {
    const story = this.world()?.story;
    if (!story || !this.store.isReady()) return NOTHING_TO_SHOW;
    const progress = this.store.progress();
    const beatNpcId = nextBeatNpc(story, progress);
    return {
      beatNpcId,
      isBeatMarked:
        beatNpcId !== null && !talkTo(story, beatNpcId, progress)?.isUnmarked,
      hasReached: stepId => hasReached(progress, story, stepId)
    };
  });

  constructor(
    private readonly store: ProgressService,
    private readonly host: StoryHost
  ) {}

  /** Starts on a world's story, with nothing left on screen from the last one. */
  enter(world: WorldDefinition | null): void {
    this.conversation = null;
    this.dialogue.set(null);
    this.exitCard.set(null);
    this.challenge.set(null);
    this.world.set(world);
    this.ground = world?.story ? new GroundSearch(world.story) : null;
  }

  talk(npcId: string): void {
    const world = this.world();
    if (!world?.story || this.conversation || this.exitCard()) return;
    if (!this.store.isReady()) {
      this.host.showToast(
        'Your story is still loading. Try again in a moment.',
        '⏳'
      );
      void this.store.reload();
      return;
    }
    const conversation = talkTo(world.story, npcId, this.store.progress());
    if (!conversation) return;
    this.speaker = world.npcs.find(({ id }) => id === npcId)?.name ?? npcId;
    this.startConversation(conversation);
  }

  /** On to the next line, or the end of the conversation. */
  continue(): void {
    if (!this.conversation) return;
    this.cueIndex++;
    this.playCues();
  }

  /** The challenge's mini-game has closed. Does nothing if it wasn't open for a challenge. */
  finishChallenge(isWon: boolean): void {
    const challenge = this.challenge();
    if (!challenge) return;
    this.challenge.set(null);
    // Saved before anything is said, so that leaving early can't lose the win.
    if (isWon) this.advance(challenge.reaches);
    this.startConversation(isWon ? challenge.won : challenge.lost);
  }

  /** Drops the conversation or challenge part-way, e.g. to go home; it starts over next time. */
  cancel(): void {
    this.challenge.set(null);
    if (this.conversation) this.endConversation();
  }

  /** The pet walked onto another tile, whose ground is `ground`. */
  search(tile: TilePoint, ground: number, now = Date.now()): void {
    if (!this.store.isReady()) return;
    const found = this.ground?.search(tile, ground, this.store.progress(), now);
    if (!found) return;
    if ('itemId' in found) {
      this.store.collect(found.itemId);
      this.host.showPickup(ITEMS[found.itemId].icon);
    } else {
      this.advance(found.reaches);
      this.host.showToast(found.toast, found.icon);
    }
  }

  /** Makes something from the bag. It can be for any story, not just this world's. */
  async make({ key, storyId, recipe }: AvailableRecipe): Promise<void> {
    if (this.making()) return;
    this.making.set(key);
    try {
      await this.store.advanceConfirmed(storyId, recipe.reaches);
      this.host.showToast(recipe.toast, recipe.icon);
    } catch (error) {
      this.host.showToast((error as Error).message, '⚠️');
    } finally {
      this.making.set(null);
    }
  }

  /** The pet has reached the world's exit. */
  reachExit(): void {
    const exit = this.world()?.exit;
    if (!exit) return;
    if (exit.reaches) this.advance(exit.reaches);
    this.exitCard.set(exit.card);
  }

  /** The world on the other side of the exit, if there is one. */
  nextWorldId(): string | null {
    return this.world()?.exit?.leadsTo ?? null;
  }

  closeExitCard(): void {
    this.exitCard.set(null);
  }

  private advance(stepId: string): void {
    const story = this.world()?.story;
    if (story) this.store.advance(story.id, stepId);
  }

  /** Shows any toasts up to the next line, then that line; ends the conversation if there's none. */
  private playCues(): void {
    const conversation = this.conversation;
    if (!conversation) return;
    const { cues, next, challenge } = conversation;
    while (this.cueIndex < cues.length) {
      const cue = cues[this.cueIndex];
      if ('say' in cue) {
        this.dialogue.set({
          speaker: this.speaker,
          line: cue.say,
          isLast: !cues.slice(this.cueIndex + 1).some(later => 'say' in later)
        });
        return;
      }
      this.host.showToast(cue.toast, TALK_TOAST_ICON);
      this.cueIndex++;
    }
    if (next) this.advance(next);
    this.endConversation();
    if (challenge) {
      // Opening a mini-game cancels whatever else is going on, so this comes after it.
      this.host.openMinigame(challenge.minigame);
      this.challenge.set(challenge);
    }
  }

  private startConversation(conversation: Conversation): void {
    this.conversation = conversation;
    this.cueIndex = 0;
    this.host.setTalking(true);
    this.playCues();
  }

  private endConversation(): void {
    this.conversation = null;
    this.dialogue.set(null);
    this.host.setTalking(false);
  }
}
