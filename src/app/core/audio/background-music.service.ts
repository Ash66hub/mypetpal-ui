import { Injectable } from '@angular/core';

/**
 * Plays looping background music through the Web Audio API so mobile browsers
 * treat it as in-game audio rather than showing a lock-screen/notification
 * media player card. Falls back to HTMLAudioElement if decodeAudioData rejects
 * the .ogg format (e.g. older iOS Safari).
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
  private fallbackAudio: HTMLAudioElement | null = null;
  private webAudioUnsupported = false;
  private enabled = true;
  private volume = 0.5;

  public applyPreferences(enabled: boolean, volume: number): void {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume));

    if (this.gainNode) {
      this.gainNode.gain.value = this.volume;
    }
    if (this.fallbackAudio) {
      this.fallbackAudio.volume = this.volume;
    }

    if (!this.enabled) {
      this.stopAll();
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
    this.stopAll();
  }

  private preferAmbientAudioSession(): void {
    const nav = navigator as Navigator & {
      audioSession?: { type: string };
      mediaSession?: MediaSession;
    };
    try {
      if (nav.audioSession) {
        nav.audioSession.type = 'ambient';
      }
      if (nav.mediaSession) {
        nav.mediaSession.metadata = null;
      }
    } catch {
      // Optional browser APIs; ignore if unsupported.
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.webAudioUnsupported) {
      return null;
    }

    if (this.context) {
      return this.context;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;
    if (!AudioCtx) {
      this.webAudioUnsupported = true;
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
          console.warn(
            'Web Audio could not decode background music, falling back to <audio>:',
            error
          );
          this.webAudioUnsupported = true;
          return null;
        }
      })();
    }

    return this.loadPromise;
  }

  private ensureFallbackAudio(): HTMLAudioElement {
    if (!this.fallbackAudio) {
      this.preferAmbientAudioSession();
      this.fallbackAudio = new Audio(this.trackUrl);
      this.fallbackAudio.loop = true;
      this.fallbackAudio.preload = 'auto';
    }
    this.fallbackAudio.volume = this.volume;
    return this.fallbackAudio;
  }

  private async playFallback(): Promise<void> {
    if (!this.enabled) {
      return;
    }

    const audio = this.ensureFallbackAudio();
    this.preferAmbientAudioSession();

    try {
      await audio.play();
    } catch (error) {
      const errorName = error instanceof DOMException ? error.name : '';
      if (errorName !== 'NotAllowedError' && errorName !== 'AbortError') {
        console.warn('Background music could not start:', error);
      }
    }
  }

  private stopAll(): void {
    if (this.source) {
      try {
        this.source.stop();
      } catch {
        // Ignore if already stopped.
      }
      this.source.disconnect();
      this.source = null;
    }

    if (this.fallbackAudio) {
      this.fallbackAudio.pause();
      this.fallbackAudio.currentTime = 0;
    }
  }

  private async play(): Promise<void> {
    if (!this.enabled) {
      return;
    }

    this.preferAmbientAudioSession();

    const ctx = this.ensureContext();
    if (!ctx || !this.gainNode) {
      await this.playFallback();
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
    if (this.webAudioUnsupported) {
      await this.playFallback();
      return;
    }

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
