import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild
} from '@angular/core';
import type { ExitCard } from '../../worlds/world-definition';

/** What the player sees on leaving a world, before going on to the next or back. */
@Component({
  selector: 'app-world-exit-card',
  standalone: true,
  template: `
    <div class="backdrop">
      <div
        class="card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="exit-card-title">
        <span class="icon" aria-hidden="true">{{ card.icon }}</span>
        <h2 id="exit-card-title">{{ card.title }}</h2>
        <p>{{ card.message }}</p>
        <button #action type="button" (click)="closed.emit()">
          {{ card.action }}
        </button>
      </div>
    </div>
  `,
  styleUrls: ['./world-exit-card.component.scss']
})
export class WorldExitCardComponent implements AfterViewInit {
  @Input({ required: true }) card!: ExitCard;
  @Output() closed = new EventEmitter<void>();
  @ViewChild('action') private action?: ElementRef<HTMLButtonElement>;

  ngAfterViewInit(): void {
    this.action?.nativeElement.focus();
  }
}
