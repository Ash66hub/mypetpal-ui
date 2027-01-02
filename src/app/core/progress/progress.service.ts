import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { Observable, firstValueFrom, timeout } from 'rxjs';
import { environment } from '../../../environments/environment';
import { LoginStreamService } from '../login/login-service/login-stream.service';
import type { ItemId } from '../../mypetpal/game/items/item-catalog';
import {
  GameProgress,
  NEW_PROGRESS,
  ProgressCommand,
  applyCommand
} from '../../mypetpal/game/progress/game-progress';
import { STORIES } from '../../mypetpal/game/story/story-registry';

const REQUEST_TIMEOUT_MS = 12_000;
const FIRST_RETRY_MS = 2_000;
const MAX_RETRY_MS = 60_000;
const TRY_AGAIN = "That didn't work. Please try again.";
/** Answers that mean a command can't be done, as opposed to not having got through. */
const REFUSALS = [400, 403, 404, 409];

interface QueuedCommand {
  command: ProgressCommand;
  /** Someone is waiting to hear whether this worked, so it doesn't show until it has. */
  waiter?: { resolve(): void; reject(error: Error): void };
}

/**
 * The signed-in player's story progress and bag, for every world.
 *
 * Changes are commands ("reach this step", "pick this up") that go to the API one at a time, in
 * order, and are retried until they get through. What's shown is the API's last answer with the
 * commands still to be sent applied on top, so changes show straight away.
 */
@Injectable({
  providedIn: 'root'
})
export class ProgressService {
  private readonly http = inject(HttpClient);
  private readonly saved = signal<GameProgress>(NEW_PROGRESS);
  private readonly queue = signal<readonly QueuedCommand[]>([]);
  private readonly ready = signal(false);
  private userId: number | null = null;
  private loading: Promise<void> | null = null;
  private isSending = false;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  /** Logged out, so nothing can be sent. What's waiting is kept in case the player comes back. */
  private isPaused = false;
  private retryMs = FIRST_RETRY_MS;
  /** Counts answers to commands, to tell when a load has been overtaken by one. */
  private answers = 0;

  /** False until the saved progress has arrived; stories shouldn't start before that. */
  readonly isReady = this.ready.asReadonly();

  readonly progress = computed(() =>
    this.queue()
      .filter(({ waiter }) => !waiter)
      .reduce(
        (progress, { command }) => applyCommand(progress, command, STORIES),
        this.saved()
      )
  );

  constructor() {
    inject(LoginStreamService).loggedOut$.subscribe(() => {
      this.isPaused = true;
      this.clearRetry();
    });
  }

  /** Loads a player's progress. Check isReady afterwards, as this doesn't throw if it fails. */
  load(userId: number): Promise<void> {
    this.isPaused = false;
    this.clearRetry();
    if (this.userId !== userId) this.switchTo(userId);
    this.loading ??= this.fetch(userId).finally(() => {
      if (this.userId !== userId) return;
      this.loading = null;
      if (this.ready()) void this.send();
    });
    return this.loading;
  }

  /** Tries again after a failed load. */
  async reload(): Promise<void> {
    if (this.userId !== null) await this.load(this.userId);
  }

  /** Moves a story on to its next step. */
  advance(storyId: string, stepId: string): void {
    this.enqueue({ command: { kind: 'advance', storyId, stepId } });
  }

  /** Puts something found in the world in the bag. */
  collect(itemId: ItemId): void {
    this.enqueue({
      command: { kind: 'collect', itemId, requestId: newRequestId() }
    });
  }

  /**
   * Moves a story on once the API agrees, for steps with requirements only it can check. Rejects
   * with a message for the player if it doesn't.
   */
  advanceConfirmed(storyId: string, stepId: string): Promise<void> {
    return this.confirmed({ kind: 'advance', storyId, stepId });
  }

  /** Starts the player's latest story, which has to be this one, again. Rejects with a message if that didn't work. */
  resetLatestStory(storyId: string): Promise<void> {
    return this.confirmed({ kind: 'reset-latest', storyId });
  }

  /**
   * Developer mode: puts the player at any step of any story, finishing the stories before it.
   * Rejects with a message if that didn't work (the API only allows it in development).
   */
  jumpTo(storyId: string, stepId: string): Promise<void> {
    return this.confirmed({ kind: 'jump', storyId, stepId });
  }

  private confirmed(command: ProgressCommand): Promise<void> {
    if (!this.ready()) return Promise.reject(new Error(TRY_AGAIN));
    return new Promise((resolve, reject) =>
      this.enqueue({ command, waiter: { resolve, reject } })
    );
  }

  private enqueue(queued: QueuedCommand): void {
    if (!this.ready()) return;
    this.queue.update(queue => [...queue, queued]);
    void this.send();
  }

  /** Sends everything in the queue, or as far as the first command that doesn't get through. */
  private async send(): Promise<void> {
    if (this.isSending || this.isPaused) return;
    this.isSending = true;
    this.clearRetry();
    try {
      while (this.queue().length > 0) {
        if (!(await this.sendNext())) break;
      }
    } finally {
      this.isSending = false;
    }
  }

  /** Returns whether to carry on with the next command. */
  private async sendNext(): Promise<boolean> {
    const userId = this.userId;
    const queued = this.queue()[0];
    try {
      const saved = await this.request(
        this.requestFor(this.urlFor(userId), queued.command)
      );
      if (this.userId !== userId) return true;
      this.answers++;
      this.saved.set(saved);
      this.remove(queued);
      this.retryMs = FIRST_RETRY_MS;
      queued.waiter?.resolve();
      return true;
    } catch (error) {
      if (this.userId !== userId) return true;
      if (isRefusal(error)) {
        this.remove(queued);
        await this.onRefused(queued, error);
        return true;
      }
      console.warn('Saving progress failed, will retry:', error);
      this.giveUpWaiting();
      if (this.queue().length > 0) this.retryLater(() => this.send());
      return false;
    }
  }

  private async onRefused(
    { command, waiter }: QueuedCommand,
    error: HttpErrorResponse
  ): Promise<void> {
    if (waiter) {
      waiter.reject(
        new Error(
          error.status === 409 && typeof error.error === 'string'
            ? error.error
            : TRY_AGAIN
        )
      );
      return;
    }
    // It was shown as done but can't be, e.g. because another tab used the items up
    console.warn('Progress was refused:', command, error);
    await this.reload();
  }

  /** Tells anyone waiting that it didn't work, rather than leave them hanging until a retry does. */
  private giveUpWaiting(): void {
    const waiting = this.queue().filter(({ waiter }) => waiter);
    this.queue.update(queue => queue.filter(({ waiter }) => !waiter));
    for (const { waiter } of waiting) waiter?.reject(new Error(TRY_AGAIN));
  }

  private remove(queued: QueuedCommand): void {
    this.queue.update(queue => queue.filter(other => other !== queued));
  }

  private switchTo(userId: number): void {
    this.giveUpWaiting();
    this.clearRetry();
    this.userId = userId;
    this.loading = null;
    this.retryMs = FIRST_RETRY_MS;
    this.queue.set([]);
    this.saved.set(NEW_PROGRESS);
    this.ready.set(false);
  }

  private async fetch(userId: number): Promise<void> {
    const answers = this.answers;
    try {
      const saved = await this.request(
        this.http.get<GameProgress>(this.urlFor(userId))
      );
      if (this.userId !== userId) return;
      if (this.answers === answers) this.saved.set(saved);
      this.ready.set(true);
      this.retryMs = FIRST_RETRY_MS;
    } catch (error) {
      if (this.userId !== userId) return;
      console.warn('Loading progress failed, will retry:', error);
      if (!this.ready()) this.retryLater(() => this.reload());
    }
  }

  private requestFor(
    url: string,
    command: ProgressCommand
  ): Observable<GameProgress> {
    switch (command.kind) {
      case 'advance':
        return this.http.post<GameProgress>(
          `${url}/stories/${command.storyId}`,
          { stepId: command.stepId }
        );
      case 'collect':
        return this.http.post<GameProgress>(`${url}/bag/${command.itemId}`, {
          requestId: command.requestId
        });
      case 'reset-latest':
        return this.http.delete<GameProgress>(`${url}/stories/latest`, {
          params: { expected: command.storyId }
        });
      case 'jump':
        return this.http.post<GameProgress>(`${url}/debug/jump`, {
          storyId: command.storyId,
          stepId: command.stepId
        });
    }
  }

  private urlFor(userId: number | null): string {
    return `${environment.apiUrl}api/Progress/${userId}`;
  }

  private request<T>(source: Observable<T>): Promise<T> {
    return firstValueFrom(source.pipe(timeout(REQUEST_TIMEOUT_MS)));
  }

  private retryLater(action: () => Promise<void>): void {
    if (this.isPaused) return;
    this.clearRetry();
    this.retryTimer = setTimeout(() => void action(), this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, MAX_RETRY_MS);
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }
}

/** Lets the API tell a find that's sent again from a new one. */
function newRequestId(): string {
  // Not randomUUID, which browsers leave out when testing over plain http on a phone
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte =>
    byte.toString(16).padStart(2, '0')
  ).join('');
}

function isRefusal(error: unknown): error is HttpErrorResponse {
  return error instanceof HttpErrorResponse && REFUSALS.includes(error.status);
}
