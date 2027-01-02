import {
  AfterViewInit,
  Directive,
  EventEmitter,
  Input,
  NgZone,
  OnDestroy,
  OnInit,
  Output,
  inject
} from '@angular/core';
import Phaser from 'phaser';
import { firstValueFrom } from 'rxjs';
import { MiniGameScoreService } from '../../../core/services/mini-game-score.service';
import { MinigameId, MinigameResult } from './minigame';

/** A mini-game's Phaser scene: it says when a round has finished, and when to close. */
export interface MinigameScene extends Phaser.Scene {
  toggleMute(muted: boolean): void;
}

/** What a mini-game component plays. */
export interface PhaserMinigameSetup {
  /** Its id, which the API's EXP route knows it by (MiniGameScoresController.Games). */
  id: MinigameId;
  sceneKey: string;
  scene: new () => MinigameScene;
  /** The id of the element in the component's template the game goes in. */
  containerId: string;
  background: string;
}

/**
 * What the newer mini-games' components share: a little Phaser game over the world, that plays one
 * scene and hears from it through 'round-finished' (EXP for the score) and 'game-exit' (close, and
 * whether the target was reached). Dodge the Junk does the same in its own way.
 */
@Directive()
export abstract class PhaserMinigame
  implements OnInit, AfterViewInit, OnDestroy
{
  @Input() musicEnabled = true;
  @Input() musicVolume = 0.5;
  /** Closes the game as a win at this score; null to play for fun. */
  @Input() targetScore: number | null = null;
  @Output() gameClosed = new EventEmitter<MinigameResult>();

  public isMuted = false;
  protected abstract readonly setup: PhaserMinigameSetup;

  private readonly ngZone = inject(NgZone);
  private readonly scores = inject(MiniGameScoreService);
  private phaserGame: Phaser.Game | null = null;
  /** The EXP for each round played since the game was opened. */
  private readonly awards: Promise<number>[] = [];

  ngOnInit(): void {
    this.isMuted = !this.musicEnabled;
  }

  ngAfterViewInit(): void {
    const userId = Number(localStorage.getItem('userId')) || 0;
    const { sceneKey, scene: sceneClass, containerId, background } = this.setup;
    this.ngZone.runOutsideAngular(() => {
      const isMobile = window.innerWidth <= 820;
      this.phaserGame = new Phaser.Game({
        type: Phaser.AUTO,
        parent: containerId,
        width: isMobile ? 450 : 800,
        height: isMobile ? 750 : 600,
        backgroundColor: background,
        scale: {
          mode: Phaser.Scale.FIT,
          autoCenter: Phaser.Scale.CENTER_BOTH
        }
      });
      this.phaserGame.events.once('ready', () => {
        const game = this.phaserGame;
        if (!game) return;
        game.scene.add(sceneKey, sceneClass, false);
        const scene = game.scene.getScene(sceneKey);
        if (!scene) return;
        scene.events.on(
          'game-exit',
          ({ reachedTarget }: { reachedTarget: boolean }) =>
            this.ngZone.run(() => this.close(reachedTarget))
        );
        scene.events.on('round-finished', ({ score }: { score: number }) => {
          if (userId) this.awardExperience(userId, score);
        });
        game.scene.start(sceneKey, {
          musicVolume: this.musicVolume,
          isMuted: this.isMuted,
          targetScore: this.targetScore
        });
      });
    });
  }

  public close(reachedTarget = false): void {
    this.gameClosed.emit({
      exp: Promise.all(this.awards).then(awards =>
        awards.reduce((sum, exp) => sum + exp, 0)
      ),
      reachedTarget
    });
  }

  public toggleMute(): void {
    this.isMuted = !this.isMuted;
    const scene = this.phaserGame?.scene.getScene(this.setup.sceneKey) as
      | MinigameScene
      | undefined;
    scene?.toggleMute(this.isMuted);
  }

  private awardExperience(userId: number, score: number): void {
    const award = firstValueFrom(
      this.scores.awardExperience(userId, this.setup.id, score)
    ).then(({ experience }) => experience);
    // Whoever closes the game hears about a failure; until then nobody is listening for one.
    award.catch(() => {});
    this.awards.push(award);
  }

  ngOnDestroy(): void {
    this.phaserGame?.destroy(true);
    this.phaserGame = null;
  }
}
