import { Component } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';
import { PwaInstallService } from '../../core/pwa/pwa-install.service';

@Component({
  selector: 'app-install-app-dialog',
  standalone: true,
  template: `
    <div class="about-dialog-container">
      <h2 class="dialog-title">Install MyPetPal</h2>
      <div class="dialog-content">
        @if (pwaInstall.isIos && !pwaInstall.canPromptInstall()) {
          <p>Add MyPetPal to your home screen for fullscreen play:</p>
          <p>1. Tap the <strong>Share</strong> button in Safari.</p>
          <p>2. Select <strong>Add to Home Screen</strong>.</p>
        } @else {
          <p>
            Add MyPetPal to your home screen for faster loading and fullscreen
            play.
          </p>
        }
      </div>
      <div class="dialog-actions">
        @if (pwaInstall.canPromptInstall()) {
          <button type="button" class="btn-close" (click)="install()">
            Install
          </button>
          <button type="button" class="btn-close" (click)="close()">
            Maybe later
          </button>
        } @else {
          <button type="button" class="btn-close" (click)="close()">
            Got it
          </button>
        }
      </div>
    </div>
  `,
  styleUrls: ['./about-dialog.component.scss']
})
export class InstallAppDialogComponent {
  constructor(
    private dialogRef: MatDialogRef<InstallAppDialogComponent>,
    public pwaInstall: PwaInstallService
  ) {}

  async install(): Promise<void> {
    await this.pwaInstall.promptInstall();
    this.dialogRef.close();
  }

  close(): void {
    this.dialogRef.close();
  }
}
