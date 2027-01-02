import { Injectable, inject } from '@angular/core';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { latestStory } from '../../mypetpal/game/progress/game-progress';
import { STORIES } from '../../mypetpal/game/story/story-registry';
import { ConfirmDialogComponent } from '../../shared/dialogs/confirm-dialog.component';
import { SnackbarService } from '../../shared/snackbar/snackbar.service';
import { ProgressService } from '../progress/progress.service';

/** Lets a developer play the latest stage again, or go straight to any part of any stage. */
@Injectable({
  providedIn: 'root'
})
export class StageResetService {
  private readonly dialog = inject(MatDialog);
  private readonly progress = inject(ProgressService);
  private readonly snackbar = inject(SnackbarService);

  /** Asks whether to reset the latest stage. Returns the id of its story if it was reset. */
  async offer(): Promise<string | null> {
    const userId = Number(localStorage.getItem('userId'));
    if (!userId) return null;
    await this.progress.load(userId);
    const story = latestStory(this.progress.progress(), STORIES);
    if (!story) return null;

    const isConfirmed = await firstValueFrom(
      this.dialog
        .open(ConfirmDialogComponent, {
          width: '380px',
          maxWidth: 'calc(100vw - 32px)',
          panelClass: 'custom-dialog-panel',
          data: {
            title: 'Reset this stage?',
            message: `This starts ${story.title} again and clears its items from your bag. You keep your level and EXP.`,
            confirmText: 'Reset',
            isDestructive: true,
            cancelText: 'Keep playing'
          }
        })
        .afterClosed()
    );
    if (!isConfirmed) return null;

    try {
      await this.progress.resetLatestStory(story.id);
      return story.id;
    } catch (error) {
      this.snackbar.openSnackbarWithAction((error as Error).message);
      return null;
    }
  }

  /** Puts the player at a step of a story. Returns whether that worked. */
  async jump(storyId: string, stepId: string): Promise<boolean> {
    const userId = Number(localStorage.getItem('userId'));
    if (!userId) return false;
    await this.progress.load(userId);
    try {
      await this.progress.jumpTo(storyId, stepId);
      return true;
    } catch (error) {
      this.snackbar.openSnackbarWithAction((error as Error).message);
      return false;
    }
  }
}
