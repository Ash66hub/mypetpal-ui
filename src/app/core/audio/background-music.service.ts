import { Injectable } from '@angular/core';

/**
 * Plays looping background music through the Web Audio API so mobile browsers
 * treat it as in-game audio rather than showing a lock-screen/notification
 * media player card.
 */
@Injectable({
  providedIn: 'root'
})
export class BackgroundMusicService {
  private readonly trackUrl =
    'https://awntqvnovwpwyxiqexfr.supabase.co/storage/v1/object/public/mypetpal-music/lofi-track-1.ogg';
  private context: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private buffer: AudioBuffer | null = null;
  private source: AudioBufferSourceNode | null = null;
  private loadPromise: Promise<AudioBuffer | null> | null = null;
  private enabled = true;
  private volume = 0.5;

  public applyPreferences(enabled: boolean, volume: number): void {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume));

    if (this.gainNode) {
      this.gainNode.gain.value = this.volume;
    }

    if (!this.enabled) {
      this.stopSource();
      return;
    }

    void this.play();
  }

  public unlockPlayback(): void {
    if (!this.enabled) {
      return;
    }

    void this.play();
  }

  public pause(): void {
    this.stopSource();
  }

  private ensureContext(): AudioContext | null {
    if (this.context) {
      return this.context;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }

    this.context = new AudioCtx();
    this.gainNode = this.context.createGain();
    this.gainNode.gain.value = this.volume;
    this.gainNode.connect(this.context.destination);
    return this.context;
  }

  private async loadBuffer(ctx: AudioContext): Promise<AudioBuffer | null> {
    if (this.buffer) {
      return this.buffer;
    }

    if (!this.loadPromise) {
      this.loadPromise = (async () => {
        try {
          const response = await fetch(this.trackUrl);
          if (!response.ok) {
            return null;
          }
          const arrayBuffer = await response.arrayBuffer();
          this.buffer = await ctx.decodeAudioData(arrayBuffer);
          return this.buffer;
        } catch (error) {
          console.warn('Background music could not load:', error);
          this.loadPromise = null;
          return null;
        }
      })();
    }

    return this.loadPromise;
  }

  private stopSource(): void {
    if (!this.source) {
      return;
    }

    try {
      this.source.stop();
    } catch {
      // Ignore if already stopped.
    }
    this.source.disconnect();
    this.source = null;
  }

  private async play(): Promise<void> {
    if (!this.enabled) {
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.gainNode) {
      return;
    }

    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Still locked until the next user gesture.
        return;
      }
    }

    if (!this.enabled || ctx.state !== 'running') {
      return;
    }

    this.gainNode.gain.value = this.volume;

    if (this.source) {
      return;
    }

    const buffer = await this.loadBuffer(ctx);
    if (!buffer || !this.enabled || this.source || ctx.state !== 'running') {
      return;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(this.gainNode);
    source.start(0);
    this.source = source;
  }
}
