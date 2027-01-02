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

  /**
   * Plays a warm ~3.2s cozy arpeggio chime when travelling between stages.
   * Synthesized via Web Audio API so it works offline on all devices (including iOS Safari).
   */
  public playTransitionJingle(): void {
    if (!this.enabled || this.volume <= 0) {
      return;
    }

    const ctx = this.ensureContext(true);
    if (!ctx) {
      return;
    }

    const trigger = () => {
      const now = ctx.currentTime;
      const master = ctx.createGain();
      const targetGain = Math.min(0.32, this.volume * 0.45);
      master.gain.setValueAtTime(targetGain, now);
      master.connect(ctx.destination);

      // Gentle sailing chord progression: Cmaj9 arpeggio -> warm resolving high C
      const notes: readonly [freq: number, start: number, dur: number, vol: number][] = [
        [261.63, 0.0, 0.9, 0.35],   // C4
        [329.63, 0.14, 0.9, 0.32],  // E4
        [392.0, 0.28, 0.9, 0.32],   // G4
        [493.88, 0.42, 0.9, 0.28],  // B4
        [587.33, 0.56, 1.0, 0.26],  // D5
        [349.23, 0.9, 1.1, 0.28],   // F4 (warm lift)
        [440.0, 1.04, 1.0, 0.26],   // A4
        [523.25, 1.18, 1.1, 0.3],   // C5
        [659.25, 1.32, 1.1, 0.26],  // E5
        [392.0, 1.65, 0.9, 0.26],   // G4
        [523.25, 1.85, 1.4, 0.38],  // C5
        [783.99, 2.0, 1.3, 0.25],   // G5
        [1046.5, 2.15, 1.25, 0.22]  // C6 sparkle
      ];

      for (const [freq, start, dur, vol] of notes) {
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const gain = ctx.createGain();
        const overtoneGain = ctx.createGain();

        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + start);
        overtone.type = 'sine';
        overtone.frequency.setValueAtTime(freq * 2, now + start);
        overtoneGain.gain.setValueAtTime(0.18, now + start);

        gain.gain.setValueAtTime(0.0001, now + start);
        gain.gain.exponentialRampToValueAtTime(vol, now + start + 0.035);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);

        osc.connect(gain);
        overtone.connect(overtoneGain);
        overtoneGain.connect(gain);
        gain.connect(master);

        osc.start(now + start);
        overtone.start(now + start);
        osc.stop(now + start + dur + 0.05);
        overtone.stop(now + start + dur + 0.05);
      }

      // Soft sparkle shimmer tail
      window.setTimeout(() => master.disconnect(), 3600);
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        if (ctx.state === 'running') trigger();
      });
      return;
    }

    trigger();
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

  private ensureContext(forSynthesis = false): AudioContext | null {
    if (!forSynthesis && this.webAudioUnsupported) {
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
