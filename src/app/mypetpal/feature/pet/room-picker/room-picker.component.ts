import { Component, EventEmitter, Input, Output } from '@angular/core';
import { RoomKey } from '../pet';
import { roomImagePath } from '../room-options';

interface RoomPreviewOption {
  key: RoomKey;
  label: string;
  description: string;
  previewPath: string;
}

@Component({
  selector: 'app-room-picker',
  templateUrl: './room-picker.component.html',
  styleUrls: ['./room-picker.component.scss'],
  standalone: true
})
export class RoomPickerComponent {
  @Input() selected: RoomKey | null = null;
  @Output() selectedChange = new EventEmitter<RoomKey>();

  public readonly roomOptions: RoomPreviewOption[] = [
    {
      key: 'room1',
      label: 'Room 1',
      description: 'Serene Sage Sanctuary.',
      previewPath: roomImagePath('room1')
    },
    {
      key: 'room2',
      label: 'Room 2',
      description: 'Toasted Clay Studio.',
      previewPath: roomImagePath('room2')
    },
    {
      key: 'room3',
      label: 'Room 3',
      description: "Night Owl's Den.",
      previewPath: roomImagePath('room3')
    }
  ];

  public select(roomKey: RoomKey): void {
    this.selected = roomKey;
    this.selectedChange.emit(roomKey);
  }
}
