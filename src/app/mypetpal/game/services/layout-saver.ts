import { Injectable, Optional } from '@angular/core';
import { Observable, Subscription } from 'rxjs';
import {
  DecorInstance,
  DecorService
} from '../../../core/decor/decor.service';
import { LoginStreamService } from '../../../core/login/login-service/login-stream.service';

export interface PendingLayoutSave {
  userId: number;
  rows: DecorInstance[];
  attempts?: number;
  /** Rises with every edit, so the server can ignore an older save that arrives late. */
  revision?: number;
}

export interface LayoutSaverOptions {
  /** Per-request timeout in ms so a hung cold-start request never blocks the queue forever. */
  timeoutMs?: number;
  /** Automatic retries on timeout/error when no newer edit has superseded this layout. */
  maxRetries?: number;
  /** Delay before an automatic retry, in ms. */
  retryDelayMs?: number;
  /** True if the server refused this save because a newer one was already applied. */
  isSuperseded?: (error: unknown) => boolean;
}

const DEFAULT_TIMEOUT_MS = 12_000;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_RETRY_DELAY_MS = 600;

/**
 * A save replaces the whole room, so two in flight can duplicate or lose it. This sends one at
 * a time, keeps only the newest waiting layout, times out hung requests with retry, and exposes
 * any in-flight/waiting layout so returning to the room or unloading never loses newer edits.
 */
export class LayoutSaver {
  private waiting: PendingLayoutSave | null = null;
  private inFlight: PendingLayoutSave | null = null;
  private unsaved: PendingLayoutSave | null = null;
  private activeSub: Subscription | null = null;
  private timeoutTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private idleResolvers: Array<() => void> = [];
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly isSuperseded: (error: unknown) => boolean;
  private lastRevision = 0;

  constructor(
    private readonly send: (pending: PendingLayoutSave) => Observable<void>,
    private readonly onSaved: (pending: PendingLayoutSave) => void,
    private readonly onFailed: (error: unknown) => void,
    private readonly onIdle: () => void,
    options?: LayoutSaverOptions
  ) {
    this.timeoutMs = options?.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options?.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.retryDelayMs = options?.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.isSuperseded =
      options?.isSuperseded ??
      (error => (error as { status?: number } | null)?.status === 409);
  }

  get isBusy(): boolean {
    return (
      this.inFlight !== null ||
      this.waiting !== null ||
      this.retryTimer !== null
    );
  }

  /** The newest layout that has not yet been confirmed saved by the server, if any. */
  latestPending(userId?: number): DecorInstance[] | null {
    const candidate = this.waiting ?? this.inFlight ?? this.unsaved;
    if (!candidate) return null;
    if (userId !== undefined && candidate.userId !== userId) return null;
    return candidate.rows;
  }

  /** Resolves once the queue finishes all in-flight and queued requests. */
  waitForIdle(): Promise<void> {
    if (!this.isBusy) return Promise.resolve();
    return new Promise(resolve => this.idleResolvers.push(resolve));
  }

  /** Flushes the newest pending layout immediately (e.g. via keepalive fetch on pagehide). */
  flushPending(dispatch: (pending: PendingLayoutSave) => void): boolean {
    const newest = this.waiting ?? this.inFlight ?? this.unsaved;
    if (!newest) return false;
    dispatch(newest);
    return true;
  }

  save(userId: number, rows: DecorInstance[]): void {
    this.clearRetryTimer();
    this.unsaved = null;
    this.lastRevision = Math.max(Date.now(), this.lastRevision + 1);
    this.waiting = { userId, rows, attempts: 0, revision: this.lastRevision };
    if (!this.inFlight) this.next();
  }

  private next(): void {
    this.clearTimeoutTimer();
    const pending = this.waiting;
    if (!pending) {
      this.inFlight = null;
      this.onIdle();
      const resolvers = this.idleResolvers.splice(0);
      resolvers.forEach(resolve => resolve());
      return;
    }

    this.waiting = null;
    this.inFlight = pending;
    let settled = false;

    if (this.timeoutMs > 0) {
      this.timeoutTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.activeSub?.unsubscribe();
        this.activeSub = null;
        this.handleFailure(
          pending,
          new Error(`Decor save timed out after ${this.timeoutMs}ms`)
        );
      }, this.timeoutMs);
    }

    let succeeded = false;
    this.activeSub = this.send(pending).subscribe({
      next: () => {
        if (settled) return;
        succeeded = true;
        this.unsaved = null;
        this.onSaved(pending);
      },
      error: error => {
        if (settled) return;
        settled = true;
        this.activeSub = null;
        this.clearTimeoutTimer();
        this.handleFailure(pending, error);
      },
      complete: () => {
        if (settled) return;
        settled = true;
        this.activeSub = null;
        this.clearTimeoutTimer();
        if (!succeeded) {
          this.unsaved = null;
          this.onSaved(pending);
        }
        this.next();
      }
    });
  }

  private handleFailure(pending: PendingLayoutSave, error: unknown): void {
    // The server already holds something newer than this layout, so there is nothing to retry.
    if (this.isSuperseded(error)) {
      this.inFlight = null;
      this.unsaved = null;
      this.next();
      return;
    }

    // If a newer save arrived while this one was in flight, send the newer one straight away.
    if (this.waiting) {
      this.next();
      return;
    }

    const attempts = (pending.attempts ?? 0) + 1;
    if (attempts <= this.maxRetries) {
      const retryItem: PendingLayoutSave = { ...pending, attempts };
      if (this.retryDelayMs <= 0) {
        this.waiting = retryItem;
        this.next();
      } else {
        this.inFlight = null;
        this.unsaved = retryItem;
        this.retryTimer = setTimeout(() => {
          this.retryTimer = null;
          if (!this.waiting && !this.inFlight) {
            this.waiting = retryItem;
            this.next();
          }
        }, this.retryDelayMs);
      }
      return;
    }

    this.unsaved = { ...pending, attempts: 0 };
    this.onFailed(error);
    this.next();
  }

  private clearTimeoutTimer(): void {
    if (this.timeoutTimer) {
      clearTimeout(this.timeoutTimer);
      this.timeoutTimer = null;
    }
  }

  private clearRetryTimer(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }
}

/**
 * Root-scoped singleton saver so navigating away from GameComponent and returning during a slow
 * cold-start save never shows a stale layout or loses queued edits (B2 & B3).
 */
@Injectable({
  providedIn: 'root'
})
export class RoomLayoutSaverService {
  private readonly savedListeners = new Set<
    (pending: PendingLayoutSave) => void
  >();
  private readonly failedListeners = new Set<(error: unknown) => void>();
  private readonly idleListeners = new Set<() => void>();
  private readonly saver: LayoutSaver;

  constructor(
    private readonly decorService: DecorService,
    @Optional() private readonly loginStreamService?: LoginStreamService
  ) {
    this.saver = new LayoutSaver(
      ({ userId, rows, revision }) =>
        this.decorService.saveDecor(userId, rows, revision),
      pending => this.savedListeners.forEach(fn => fn(pending)),
      error => this.failedListeners.forEach(fn => fn(error)),
      () => this.idleListeners.forEach(fn => fn())
    );

    if (typeof window !== 'undefined') {
      // Flush once, on pagehide. Flushing on beforeunload as well would send it twice.
      window.addEventListener('pagehide', () => this.flushOnUnload());
      window.addEventListener('beforeunload', event => {
        if (this.saver.isBusy) event.preventDefault();
      });
    }
  }

  get isBusy(): boolean {
    return this.saver.isBusy;
  }

  save(userId: number, rows: DecorInstance[]): void {
    this.saver.save(userId, rows);
  }

  latestPending(userId: number): DecorInstance[] | null {
    return this.saver.latestPending(userId);
  }

  waitForIdle(): Promise<void> {
    return this.saver.waitForIdle();
  }

  subscribe(callbacks: {
    onSaved: (pending: PendingLayoutSave) => void;
    onFailed: (error: unknown) => void;
    onIdle: () => void;
  }): () => void {
    this.savedListeners.add(callbacks.onSaved);
    this.failedListeners.add(callbacks.onFailed);
    this.idleListeners.add(callbacks.onIdle);
    return () => {
      this.savedListeners.delete(callbacks.onSaved);
      this.failedListeners.delete(callbacks.onFailed);
      this.idleListeners.delete(callbacks.onIdle);
    };
  }

  flushOnUnload(): void {
    const token = this.loginStreamService?.getToken?.() ?? null;
    this.saver.flushPending(({ userId, rows, revision }) => {
      this.decorService.flushDecorKeepalive(userId, rows, token, revision);
    });
  }
}
