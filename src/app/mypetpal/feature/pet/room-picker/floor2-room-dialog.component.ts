import { Component } from '@angular/core';
import { MatDialogRef } from '@angular/material/dialog';
import { RoomKey } from '../pet';
import { RoomPickerComponent } from './room-picker.component';

@Component({
  selector: 'app-floor2-room-dialog',
  standalone: true,
  imports: [RoomPickerComponent],
  template: `
    <div class="floor2-dialog">
      <h2 class="dialog-title">Build Floor 2</h2>
      <p class="dialog-copy">
        Pick the room for your second floor. Your pet gets there by walking to
        the stairs.
      </p>
      <app-room-picker
        [selected]="selected"
        (selectedChange)="selected = $event"></app-room-picker>
      <div class="dialog-actions">
        <button type="button" class="btn-cancel" (click)="dialogRef.close()">
          Cancel
        </button>
        <button
          type="button"
          class="btn-confirm"
          (click)="dialogRef.close(selected)">
          Build
        </button>
      </div>
    </div>
  `,
  styles: [
    `
      .floor2-dialog {
        background: linear-gradient(180deg, #242b61 0%, #191f48 100%);
        color: #f8f3dc;
        padding: 24px;
        border-radius: 12px;
        border: 3px solid #4f57a8;
        box-shadow: 0 6px 0 rgba(9, 11, 33, 0.9);
        font-family: var(--retro-font-body);
        max-height: 85vh;
        overflow-y: auto;
      }

      .dialog-title {
        margin: 0 0 8px;
        font-size: 12px;
        font-weight: 700;
        color: #ffe9b4;
        font-family: var(--retro-font-display);
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }

      .dialog-copy {
        margin: 0 0 16px;
        color: #d8d2b8;
        font-size: 14px;
        line-height: 1.5;
      }

      .dialog-actions {
        display: flex;
        justify-content: flex-end;
        gap: 12px;
        margin-top: 20px;

        button {
          padding: 10px 20px;
          border-radius: 8px;
          font-weight: 600;
          cursor: pointer;
          border: 2px solid #0c102d;
          font-size: 10px;
          font-family: var(--retro-font-display);
          text-transform: uppercase;
          letter-spacing: 0.04em;
          box-shadow: 0 3px 0 rgba(9, 11, 33, 0.9);
        }

        .btn-cancel {
          background: #1a214d;
          color: #f8f3dc;
        }

        .btn-confirm {
          background: linear-gradient(180deg, #65ecda 0%, #36cdb8 100%);
          color: #0b1b31;
        }
      }
    `
  ]
})
export class Floor2RoomDialogComponent {
  public selected: RoomKey = 'room1';

  constructor(public dialogRef: MatDialogRef<Floor2RoomDialogComponent>) {}
}
