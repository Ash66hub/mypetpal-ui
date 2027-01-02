import { Injectable } from '@angular/core';

/**
 * Plays looping background music through the Web Audio API so mobile browsers
 * treat it as in-game audio rather than showing a lock-screen/notification
 * media player card. Supports switching tracks per location (home, stages),
 * caches decoded buffers per URL, and falls back to HTMLAudioElement if
 * decodeAudioData rejects a format (e.g. .ogg on older iOS Safari).
 */
@Injectable({
  providedIn: 'root'
})
export class BackgroundMusicService {
  private readonly defaultTrackUrl =
    'https://awntqvnovwpwyxiqexfr.supabase.co/storage/v1/object/public/mypetpal-music/lofi-track-1.ogg';
  private context: AudioContext | null = null;
  private gainNode: GainNode | null = null;
  private readonly buffers = new Map<string, AudioBuffer>();
  private readonly loadPromises = new Map<
    string,
    Promise<AudioBuffer | null>
  >();
  private readonly unsupportedUrls = new Set<string>();
  private source: AudioBufferSourceNode | null = null;
  private fallbackAudio: HTMLAudioElement | null = null;
  private fallbackUrl: string | null = null;
  private targetUrl = this.defaultTrackUrl;
  private playingUrl: string | null = null;
  private enabled = true;
  private volume = 0.5;
  private transitionTimer: number | null = null;
  private fadeTimer: number | null = null;
  private fadeToken = 0;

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

  /**
   * Switches the looping background track (or back to the default home track
   * when omitted). Cached buffers replay immediately without re-downloading.
   */
  public setTrack(url?: string | null): void {
    const nextUrl = url || this.defaultTrackUrl;
    if (this.targetUrl === nextUrl) {
      return;
    }

    this.targetUrl = nextUrl;
    this.stopAll();
    if (this.enabled) {
      void this.play();
    }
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
   * Plays a soft, low-volume Pokémon-style blip when a new dialogue line appears.
   * Respects the player's music/mute preferences and volume.
   */
  public playDialogueChime(): void {
    if (!this.enabled || this.volume <= 0) {
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx) {
      return;
    }

    const trigger = () => {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const peak = Math.min(0.1, this.volume * 0.14);

      // Gentle upward pitch chirp reminiscent of classic handheld RPG dialogue boxes
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.045);

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(peak, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.085);
    };

    if (ctx.state === 'suspended') {
      void ctx.resume().then(() => {
        if (ctx.state === 'running') trigger();
      });
      return;
    }

    trigger();
  }

  /**
   * Plays a warm ~3.2s cozy arpeggio chime when travelling between stages.
   * Synthesized via Web Audio API so it works offline on all devices (including iOS Safari).
   */
  public playTransitionJingle(): void {
    this.cancelFade();
    if (!this.enabled || this.volume <= 0) {
      this.stopAll();
      return;
    }

    const fadeMs = 2200;
    const token = ++this.fadeToken;
    const startJingle = () => {
      if (token !== this.fadeToken) {
        return;
      }
      this.stopAll();
      if (!this.enabled || this.volume <= 0) {
        return;
      }
      this.startTransitionChime();
    };

    if (this.source && this.gainNode && this.context) {
      const now = this.context.currentTime;
      this.gainNode.gain.cancelScheduledValues(now);
      this.gainNode.gain.setValueAtTime(
        Math.max(0.0001, this.gainNode.gain.value),
        now
      );
      this.gainNode.gain.exponentialRampToValueAtTime(
        0.0001,
        now + fadeMs / 1000
      );
      this.transitionTimer = window.setTimeout(startJingle, fadeMs);
      return;
    }

    if (this.fallbackAudio && !this.fallbackAudio.paused) {
      const audio = this.fallbackAudio;
      const startVol = audio.volume;
      const steps = 28;
      let step = 0;
      this.fadeTimer = window.setInterval(() => {
        if (token !== this.fadeToken) {
          this.cancelFade();
          return;
        }
        step++;
        audio.volume = Math.max(0, startVol * (1 - step / steps));
        if (step >= steps) {
          this.cancelFade();
          startJingle();
        }
      }, fadeMs / steps);
      return;
    }

    this.startTransitionChime();
  }

  private cancelFade(): void {
    this.fadeToken++;
    if (this.transitionTimer !== null) {
      clearTimeout(this.transitionTimer);
      this.transitionTimer = null;
    }
    if (this.fadeTimer !== null) {
      clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
  }

  private startTransitionChime(): void {
    if (!this.enabled || this.volume <= 0) {
      return;
    }

    const ctx = this.ensureContext();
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
      const notes: readonly [
        freq: number,
        start: number,
        dur: number,
        vol: number
      ][] = [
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

  private async loadBuffer(
    ctx: AudioContext,
    url: string
  ): Promise<AudioBuffer | null> {
    const cached = this.buffers.get(url);
    if (cached) {
      return cached;
    }

    let pending = this.loadPromises.get(url);
    if (!pending) {
      pending = (async () => {
        try {
          const response = await fetch(url);
          if (!response.ok) {
            this.loadPromises.delete(url);
            return null;
          }
          const arrayBuffer = await response.arrayBuffer();
          const decoded = await ctx.decodeAudioData(arrayBuffer);
          this.buffers.set(url, decoded);
          return decoded;
        } catch (error) {
          console.warn(
            `Web Audio could not decode ${url}, falling back to <audio>:`,
            error
          );
          this.unsupportedUrls.add(url);
          this.loadPromises.delete(url);
          return null;
        }
      })();
      this.loadPromises.set(url, pending);
    }

    return pending;
  }

  private ensureFallbackAudio(url: string): HTMLAudioElement {
    if (!this.fallbackAudio || this.fallbackUrl !== url) {
      if (this.fallbackAudio) {
        this.fallbackAudio.pause();
      }
      this.preferAmbientAudioSession();
      this.fallbackAudio = new Audio(url);
      this.fallbackAudio.loop = true;
      this.fallbackAudio.preload = 'auto';
      this.fallbackUrl = url;
    }
    this.fallbackAudio.volume = this.volume;
    return this.fallbackAudio;
  }

  private async playFallback(url: string): Promise<void> {
    if (!this.enabled || this.targetUrl !== url) {
      return;
    }

    const audio = this.ensureFallbackAudio(url);
    this.preferAmbientAudioSession();

    try {
      await audio.play();
      if (this.targetUrl === url) {
        this.playingUrl = url;
      }
    } catch (error) {
      const errorName = error instanceof DOMException ? error.name : '';
      if (errorName !== 'NotAllowedError' && errorName !== 'AbortError') {
        console.warn('Background music could not start:', error);
      }
    }
  }

  private stopAll(): void {
    this.cancelFade();
    this.playingUrl = null;

    if (this.gainNode && this.context) {
      const now = this.context.currentTime;
      this.gainNode.gain.cancelScheduledValues(now);
      this.gainNode.gain.setValueAtTime(this.volume, now);
    }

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
      this.fallbackAudio.volume = this.volume;
    }
  }

  private async play(): Promise<void> {
    if (!this.enabled) {
      return;
    }

    const url = this.targetUrl;
    this.preferAmbientAudioSession();

    if (this.unsupportedUrls.has(url)) {
      await this.playFallback(url);
      return;
    }

    const ctx = this.ensureContext();
    if (!ctx || !this.gainNode) {
      await this.playFallback(url);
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

    if (!this.enabled || ctx.state !== 'running' || this.targetUrl !== url) {
      return;
    }

    this.gainNode.gain.value = this.volume;

    if (this.source && this.playingUrl === url) {
      return;
    }

    const buffer = await this.loadBuffer(ctx, url);
    if (this.unsupportedUrls.has(url)) {
      await this.playFallback(url);
      return;
    }

    if (
      !buffer ||
      !this.enabled ||
      ctx.state !== 'running' ||
      this.targetUrl !== url ||
      (this.source && this.playingUrl === url)
    ) {
      return;
    }

    this.stopAll();
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.connect(this.gainNode);
    source.start(0);
    this.source = source;
    this.playingUrl = url;
  }
}
