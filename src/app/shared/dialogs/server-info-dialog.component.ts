import { Component } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';

@Component({
  selector: 'app-server-info-dialog',
  standalone: false,
  template: `
    <div class="about-dialog-container">
      <h2 class="dialog-title">Why the wait?</h2>
      <div class="dialog-content">
        <p>
          MyPetPal's server is hosted on a free tier, so it goes to sleep after
          a few hours of inactivity.
        </p>
        <p>
          It's waking up now and should be ready within 30 seconds. This banner
          will disappear on its own when it's ready.
        </p>
      </div>
      <div class="dialog-actions">
        <button type="button" class="btn-close" (click)="close()">
          Got it
        </button>
      </div>
    </div>
  `,
  styleUrls: ['./about-dialog.component.scss']
})
export class ServerInfoDialogComponent {
  constructor(private dialogRef: MatDialogRef<ServerInfoDialogComponent>) {}

  close(): void {
    this.dialogRef.close();
  }
}
