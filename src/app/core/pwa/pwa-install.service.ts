import { computed, Injectable, signal } from '@angular/core';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

@Injectable({
  providedIn: 'root'
})
export class PwaInstallService {
  private deferredPrompt: BeforeInstallPromptEvent | null = null;
  public readonly canPromptInstall = signal(false);
  public readonly isInstalled = signal(false);
  public readonly isIos: boolean;
  public readonly shouldShowInstallOption = computed(
    () => !this.isInstalled() && (this.canPromptInstall() || this.isIos)
  );

  constructor() {
    if (typeof window === 'undefined') {
      this.isIos = false;
      return;
    }

    const ua = navigator.userAgent || '';
    this.isIos =
      /\b(iPad|iPhone|iPod)\b/i.test(ua) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

    const standalone =
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (navigator as any).standalone === true;
    this.isInstalled.set(standalone);

    window.addEventListener('beforeinstallprompt', event => {
      event.preventDefault();
      this.deferredPrompt = event as BeforeInstallPromptEvent;
      this.canPromptInstall.set(true);
    });

    window.addEventListener('appinstalled', () => {
      this.deferredPrompt = null;
      this.canPromptInstall.set(false);
      this.isInstalled.set(true);
    });
  }

  public async promptInstall(): Promise<
    'accepted' | 'dismissed' | 'ios' | 'unavailable'
  > {
    if (this.deferredPrompt) {
      const promptEvent = this.deferredPrompt;
      this.deferredPrompt = null;
      this.canPromptInstall.set(false);
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      return outcome;
    }

    if (this.isIos && !this.isInstalled()) {
      return 'ios';
    }

    return 'unavailable';
  }
}
